"""True late chunking: encode once, pool token embeddings at chunk spans.

Pure reusable library with zero IPC and zero globals, directly importable from
external Python benchmarks. Implements Late Chunking (arXiv:2409.04701): the
encoder runs over the document windows once, then token-level hidden states
are mean-pooled at code-point span boundaries and L2-normalized.

Offsets are Python code-point indices; HF fast tokenizers report offsets in
code points of the original string, so spans map 1:1. Text longer than
``max_window_tokens`` is encoded as overlapping windows (``stride=`` +
``return_overflowing_tokens=True`` with ``return_tensors=None``), each window
forwarded as an unpadded ``[1, L_w]`` batch. MPS falls back to CPU on any
runtime error or non-finite hidden state; CUDA (``cuda``/``cuda:N``) resolves
and degrades the same way.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Final, Sequence

import torch
from transformers import AutoModel, AutoTokenizer
from transformers.modeling_utils import PreTrainedModel
from transformers.tokenization_utils_base import PreTrainedTokenizerBase

EPS: Final[float] = 1e-12
DEFAULT_MAX_WINDOW_TOKENS: Final[int] = 2048
DEFAULT_WINDOW_STRIDE_TOKENS: Final[int] = 256


class ModelUnavailableError(Exception):
    """The requested model is not in the local HF cache (offline mode)."""


class NotFastTokenizerError(Exception):
    """The cached tokenizer is not a fast (Rust) tokenizer; offsets unavailable."""


class OffsetOutOfRangeError(Exception):
    """A span is not a valid code-point range inside the text."""

    def __init__(self, start: int, end: int, length: int) -> None:
        self.start = start
        self.end = end
        self.length = length
        super().__init__(f"span ({start}, {end}) out of range for text of {length} code points")


class InferenceFailedError(Exception):
    """The forward pass failed or produced non-finite hidden states."""


@dataclass(frozen=True, slots=True)
class Window:
    """One tokenization window: token ids, content char offsets, and ids indices."""

    ids: list[int]
    content: list[tuple[int, int]]
    content_indices: list[int] = field(default_factory=list)


@dataclass(frozen=True, slots=True)
class SpanEmbedding:
    """Pooled embedding for one span; the 0-token result has embedding=None."""

    embedding: torch.Tensor | None
    token_count: int
    window: int | None = None
    token_range: tuple[int, int] | None = None


class Encoder:
    """Loaded tokenizer + model on one device.

    device is mutable by design: the CUDA/MPS->CPU fallback inside the forward
    helper rewrites it so subsequent windows skip the broken backend.
    """

    def __init__(self, tok: PreTrainedTokenizerBase, model: PreTrainedModel, device: str) -> None:
        self.tok = tok
        self.model = model
        self.device = device
        self.dim = int(model.config.hidden_size)


def load_encoder(model_id: str, device: str = "auto", local_files_only: bool = True) -> Encoder:
    """Load a fast tokenizer and a float32 encoder, resolving the device."""
    try:
        tok = AutoTokenizer.from_pretrained(
            model_id, use_fast=True, local_files_only=local_files_only
        )
    except OSError as exc:
        raise ModelUnavailableError(f"{model_id}: tokenizer unavailable: {exc}") from exc
    if not tok.is_fast:
        raise NotFastTokenizerError(f"{model_id}: tokenizer is not fast")
    try:
        if "jina-embeddings-v3" in model_id:
            model = _load_jina_v3_native(model_id, local_files_only=local_files_only)
        else:
            model = AutoModel.from_pretrained(
                model_id,
                trust_remote_code=False,
                dtype=torch.float32,
                local_files_only=local_files_only,
            )
    except OSError as exc:
        raise ModelUnavailableError(f"{model_id}: weights unavailable: {exc}") from exc
    model.eval()
    return Encoder(tok=tok, model=model, device=_resolve_device(model, device))


def _remap_jina_v3_state_dict(raw_sd: dict[str, torch.Tensor]) -> dict[str, torch.Tensor]:
    mapped: dict[str, torch.Tensor] = {}
    for raw_key, tensor in raw_sd.items():
        if ".lora_A" in raw_key or ".lora_B" in raw_key:
            continue
        key = raw_key[len("roberta.") :] if raw_key.startswith("roberta.") else raw_key
        key = (
            key.replace(".parametrizations.weight.original", ".weight")
            .replace("encoder.layers.", "layers.")
            .replace(".mixer.out_proj.", ".self_attn.o_proj.")
            .replace("emb_ln.", "embeddings.LayerNorm.")
            .replace(".norm1.", ".post_attention_layernorm.")
            .replace(".norm2.", ".post_mlp_layernorm.")
        )
        if ".mixer.Wqkv." in key:
            q, k, v = tensor.chunk(3, dim=0)
            mapped[key.replace(".mixer.Wqkv.", ".self_attn.q_proj.")] = q
            mapped[key.replace(".mixer.Wqkv.", ".self_attn.k_proj.")] = k
            mapped[key.replace(".mixer.Wqkv.", ".self_attn.v_proj.")] = v
            continue
        mapped[key] = tensor
    return mapped


def _load_jina_v3_native(model_id: str, *, local_files_only: bool) -> PreTrainedModel:
    from huggingface_hub import hf_hub_download
    from safetensors.torch import load_file
    from transformers import JinaEmbeddingsV3Config, JinaEmbeddingsV3Model

    cfg = JinaEmbeddingsV3Config.from_pretrained(
        model_id,
        local_files_only=local_files_only,
    )
    model = JinaEmbeddingsV3Model(cfg)
    model_dir = Path(model_id)
    weights_path = (
        str(model_dir / "model.safetensors")
        if model_dir.is_dir()
        else hf_hub_download(model_id, "model.safetensors", local_files_only=local_files_only)
    )
    mapped = _remap_jina_v3_state_dict(load_file(weights_path))
    model.load_state_dict(mapped, strict=True)
    model.to(dtype=torch.float32)
    return model


CUDA_DEVICE_PATTERN: Final[re.Pattern[str]] = re.compile(r"cuda(?::[0-9]+)?")
FORWARD_FALLBACK_ERRORS = (RuntimeError, NotImplementedError, AssertionError)


def _resolve_device(model: PreTrainedModel, device: str) -> str:
    if device in ("auto", "cuda", "mps", "cpu") or CUDA_DEVICE_PATTERN.fullmatch(device):
        is_cuda = device.startswith("cuda")
    else:
        raise ValueError(
            f"unknown device {device!r}; expected 'auto', 'cuda', 'cuda:N', 'mps', or 'cpu'"
        )
    if device == "cpu":
        return "cpu"
    if device == "auto" and torch.cuda.is_available():
        try:
            model.to("cuda")
            return "cuda"
        except (RuntimeError, NotImplementedError, AssertionError):
            model.to("cpu")
            return "cpu"
    if is_cuda:
        if torch.cuda.is_available():
            try:
                model.to(device)
                return device
            except (RuntimeError, NotImplementedError, AssertionError):
                model.to("cpu")
                return "cpu"
        return "cpu"
    if device == "mps" or (device == "auto" and torch.backends.mps.is_available()):
        try:
            model.to("mps")
            return "mps"
        except (RuntimeError, NotImplementedError):
            model.to("cpu")
            return "cpu"
    return "cpu"


def tokenize_windows(
    encoder: Encoder,
    text: str,
    max_window_tokens: int = DEFAULT_MAX_WINDOW_TOKENS,
    window_stride_tokens: int = DEFAULT_WINDOW_STRIDE_TOKENS,
) -> list[Window]:
    """Tokenize into overlapping windows; special tokens have offset (0, 0)."""
    enc = encoder.tok(
        text,
        truncation=True,
        max_length=max_window_tokens,
        stride=window_stride_tokens,
        return_overflowing_tokens=True,
        return_offsets_mapping=True,
        return_tensors=None,
    )
    windows: list[Window] = []
    for ids, offsets in zip(enc["input_ids"], enc["offset_mapping"]):
        content: list[tuple[int, int]] = []
        content_indices: list[int] = []
        for tok_idx, (cs, ce) in enumerate(offsets):
            if int(ce) > int(cs):
                content.append((int(cs), int(ce)))
                content_indices.append(tok_idx)
        windows.append(Window(ids=list(ids), content=content, content_indices=content_indices))
    return windows


@dataclass(frozen=True, slots=True)
class _Selection:
    picks: list[tuple[int, int]]
    window: int | None
    token_range: tuple[int, int] | None


def _select_tokens(windows: list[Window], start: int, end: int) -> _Selection:
    """Pick pooling tokens for [start, end).

    Single window when one window covers every span token, chosen to maximize
    (covered_token_count, boundary_margin). Otherwise concatenate deduplicated
    token slices across windows: fast-tokenizer overflow windows slice one full
    encoding, so tokens duplicated by the stride overlap share offsets and the
    first occurrence wins.
    """
    overlap: list[list[int]] = []
    unique: set[tuple[int, int]] = set()
    for window in windows:
        idxs = [i for i, (cs, ce) in enumerate(window.content) if cs < end and ce > start]
        overlap.append(idxs)
        unique.update(window.content[i] for i in idxs)
    total = len(unique)
    best: tuple[tuple[int, int], int] | None = None
    for w_idx, idxs in enumerate(overlap):
        if not idxs or len(idxs) != total:
            continue
        margin = min(idxs[0], len(windows[w_idx].content) - 1 - idxs[-1])
        key = (len(idxs), margin)
        if best is None or key > best[0]:
            best = (key, w_idx)
    if best is not None:
        w_idx = best[1]
        c_idxs = overlap[w_idx]
        tok_idxs = [windows[w_idx].content_indices[c_idx] for c_idx in c_idxs]
        return _Selection(
            [(w_idx, tok_idx) for tok_idx in tok_idxs],
            w_idx,
            (tok_idxs[0], tok_idxs[-1] + 1),
        )
    picks: list[tuple[int, int]] = []
    seen: set[tuple[int, int]] = set()
    for w_idx, window in enumerate(windows):
        for c_idx, (cs, ce) in enumerate(window.content):
            if cs < end and ce > start and (cs, ce) not in seen:
                seen.add((cs, ce))
                picks.append((w_idx, window.content_indices[c_idx]))
    return _Selection(picks, None, None)


def _forward_window(encoder: Encoder, ids: list[int]) -> torch.Tensor:
    """Unpadded [1, L_w] forward; returns float32 cpu hidden states [L_w, dim]."""
    input_ids = torch.tensor([ids], dtype=torch.long)

    def run() -> torch.Tensor:
        with torch.inference_mode():
            out = encoder.model(
                input_ids=input_ids.to(encoder.device),
                attention_mask=torch.ones_like(input_ids).to(encoder.device),
            )
        return out.last_hidden_state[0]

    try:
        hidden = run()
        finite = bool(torch.isfinite(hidden).all())
    except FORWARD_FALLBACK_ERRORS:
        hidden, finite = None, False
    if (hidden is None or not finite) and encoder.device != "cpu":
        if encoder.device.startswith("cuda"):
            try:
                torch.cuda.empty_cache()
            except FORWARD_FALLBACK_ERRORS:
                pass  # ponytail: wedged CUDA driver must not block the CPU fallback
        encoder.model.to("cpu")
        encoder.device = "cpu"
        try:
            hidden = run()
            finite = bool(torch.isfinite(hidden).all())
        except FORWARD_FALLBACK_ERRORS as exc:
            raise InferenceFailedError(f"cpu fallback forward failed: {exc}") from exc
    if hidden is None or not finite:
        raise InferenceFailedError("forward pass failed or produced non-finite hidden states")
    return hidden.to(torch.float32).cpu()


def _pool(
    encoder: Encoder,
    windows: list[Window],
    selection: _Selection,
    normalize: bool,
    window_cache: dict[int, torch.Tensor] | None = None,
) -> SpanEmbedding:
    if not selection.picks:
        return SpanEmbedding(
            embedding=None, token_count=0, window=selection.window, token_range=selection.token_range
        )
    by_window: dict[int, list[int]] = {}
    for w_idx, i in selection.picks:
        by_window.setdefault(w_idx, []).append(i)
    vectors: list[torch.Tensor] = []
    for w_idx in sorted(by_window):
        hidden = window_cache.get(w_idx) if window_cache is not None else None
        if hidden is None:
            hidden = _forward_window(encoder, windows[w_idx].ids)
            if window_cache is not None:
                window_cache[w_idx] = hidden
        vectors.extend(hidden[i] for i in by_window[w_idx])
    emb = torch.stack(vectors).mean(dim=0)
    if normalize:
        emb = emb / torch.clamp(torch.linalg.vector_norm(emb), min=EPS)
    return SpanEmbedding(
        embedding=emb,
        token_count=len(selection.picks),
        window=selection.window,
        token_range=selection.token_range,
    )


def _validate_spans(text: str, spans: Sequence[tuple[int, int]]) -> None:
    for start, end in spans:
        if not (0 <= start <= end <= len(text)):
            raise OffsetOutOfRangeError(start, end, len(text))


def encode_late_chunks(
    encoder: Encoder,
    text: str,
    spans: Sequence[tuple[int, int]],
    max_window_tokens: int = DEFAULT_MAX_WINDOW_TOKENS,
    window_stride_tokens: int = DEFAULT_WINDOW_STRIDE_TOKENS,
    normalize: bool = True,
) -> list[SpanEmbedding]:
    """Encode one text, then pool token embeddings at each span (late chunking).

    Returns one SpanEmbedding per span, aligned with ``spans``. 0-token spans
    (empty or whitespace-only ranges) yield embedding=None, token_count=0.
    """
    _validate_spans(text, spans)
    windows = tokenize_windows(encoder, text, max_window_tokens, window_stride_tokens)
    window_cache: dict[int, torch.Tensor] = {}
    return [
        _pool(encoder, windows, _select_tokens(windows, start, end), normalize, window_cache)
        for start, end in spans
    ]


def encode_naive_chunks(
    encoder: Encoder,
    text: str,
    spans: Sequence[tuple[int, int]],
    max_window_tokens: int = DEFAULT_MAX_WINDOW_TOKENS,
    normalize: bool = True,
) -> list[SpanEmbedding]:
    """Encode each span substring independently (naive-chunking ablation).

    Same encoder, pooling and normalization as encode_late_chunks so the
    Naive-vs-Late comparison isolates the contextual-attention effect.
    """
    _validate_spans(text, spans)
    results: list[SpanEmbedding] = []
    for start, end in spans:
        enc = encoder.tok(
            text[start:end],
            truncation=True,
            max_length=max_window_tokens,
            return_offsets_mapping=True,
            return_tensors=None,
        )
        content = [i for i, (cs, ce) in enumerate(enc["offset_mapping"]) if ce > cs]
        if not content:
            results.append(SpanEmbedding(embedding=None, token_count=0))
            continue
        emb = _forward_window(encoder, list(enc["input_ids"]))[content].mean(dim=0)
        if normalize:
            emb = emb / torch.clamp(torch.linalg.vector_norm(emb), min=EPS)
        results.append(SpanEmbedding(embedding=emb, token_count=len(content)))
    return results
