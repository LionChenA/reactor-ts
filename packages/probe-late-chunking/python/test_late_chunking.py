"""TDD suite for packages/probe-late-chunking/python (late_chunking.py + worker.py).

Wire contract: packages/probe-late-chunking/src/types.ts (NDJSON JSON-RPC 2.0,
protocol 1, snake_case fields, error.data.reason union). Everything runs fully
offline (local_files_only=True) against the locally cached fast encoder; one
smoke test drives the cached Alibaba-NLP/gte-multilingual-base through the
real worker subprocess on bilingual ZH+EN text.
"""

from __future__ import annotations

import json
import math
import subprocess
import sys
import unittest
from pathlib import Path
from unittest import mock

import torch

from late_chunking import (
    ModelUnavailableError,
    OffsetOutOfRangeError,
    _forward_window,
    _resolve_device,
    Encoder,
    encode_late_chunks,
    encode_naive_chunks,
    load_encoder,
    tokenize_windows,
)

PY = sys.executable
WORKER = Path(__file__).resolve().parent / "worker.py"
FAST_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
GTE_MODEL = "Alibaba-NLP/gte-multilingual-base"
MISSING_MODEL = "nonexistent/missing-model"
PROTOCOL = 1
SUBPROCESS_TIMEOUT_S = 300

_ENCODER = None


def fast_encoder():
    """Load the small cached encoder once; every fast test shares it."""
    global _ENCODER
    if _ENCODER is None:
        _ENCODER = load_encoder(FAST_MODEL, device="cpu", local_files_only=True)
    return _ENCODER


def gt_content_offsets(encoder, text):
    """Ground-truth content-token code-point offsets straight from the tokenizer."""
    enc = encoder.tok(text, return_offsets_mapping=True, return_tensors=None)
    return [(cs, ce) for cs, ce in enc["offset_mapping"] if ce > cs]


def cos(a, b):
    return float(torch.nn.functional.cosine_similarity(a, b, dim=0))


def assert_finite_normalized(testcase, embedding, dims):
    testcase.assertIsNotNone(embedding)
    testcase.assertEqual(embedding.shape[0], dims)
    testcase.assertTrue(bool(torch.isfinite(embedding).all()))
    testcase.assertAlmostEqual(float(torch.linalg.vector_norm(embedding)), 1.0, places=5)


def run_worker(requests, timeout=SUBPROCESS_TIMEOUT_S):
    """Pipe NDJSON requests through a real worker.py subprocess.

    json.loads on every stdout line: any stray non-NDJSON output fails the test.
    """
    stdin = "".join(json.dumps(r) + "\n" for r in requests)
    proc = subprocess.run(
        [PY, str(WORKER)],
        input=stdin,
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    lines = [line for line in proc.stdout.splitlines() if line.strip()]
    parsed = [json.loads(line) for line in lines]
    return proc, parsed


def rpc(req_id, method, **params):
    return {"jsonrpc": "2.0", "id": req_id, "method": method, "params": params}


def init_params(model=FAST_MODEL, protocol=PROTOCOL, device="cpu", local_files_only=True,
                max_window_tokens=2048, window_stride_tokens=256):
    return {
        "protocol": protocol,
        "model": model,
        "device": device,
        "local_files_only": local_files_only,
        "max_window_tokens": max_window_tokens,
        "window_stride_tokens": window_stride_tokens,
    }


class TestLoadEncoder(unittest.TestCase):
    def test_loads_cached_fast_model_on_cpu(self):
        encoder = load_encoder(FAST_MODEL, device="cpu", local_files_only=True)
        self.assertTrue(encoder.tok.is_fast)
        self.assertEqual(encoder.device, "cpu")
        self.assertGreater(encoder.dim, 0)
        self.assertEqual(next(encoder.model.parameters()).dtype, torch.float32)

    def test_missing_model_raises_model_unavailable(self):
        with self.assertRaises(ModelUnavailableError):
            load_encoder(MISSING_MODEL, device="cpu", local_files_only=True)


class TestContextualSensitivity(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enc = fast_encoder()
        cls.doc_river = "He sat on the river bank and watched the boats pass by all afternoon."
        cls.doc_money = "She went to the bank to deposit her paycheck and apply for a loan."

    def test_late_chunking_is_context_sensitive(self):
        start_r = self.doc_river.index("bank")
        start_m = self.doc_money.index("bank")
        emb_r = encode_late_chunks(self.enc, self.doc_river, [(start_r, start_r + 4)])[0].embedding
        emb_m = encode_late_chunks(self.enc, self.doc_money, [(start_m, start_m + 4)])[0].embedding
        similarity = cos(emb_r, emb_m)
        # Same span text, contrasting contexts: contextual embeddings must diverge.
        self.assertLess(similarity, 0.98, msg=f"late-chunking cosine = {similarity}")

    def test_naive_chunking_is_context_free(self):
        start_r = self.doc_river.index("bank")
        start_m = self.doc_money.index("bank")
        emb_r = encode_naive_chunks(self.enc, self.doc_river, [(start_r, start_r + 4)])[0].embedding
        emb_m = encode_naive_chunks(self.enc, self.doc_money, [(start_m, start_m + 4)])[0].embedding
        self.assertIsNotNone(emb_r)
        self.assertIsNotNone(emb_m)
        self.assertEqual(emb_r.shape[0], self.enc.dim)
        similarity = cos(emb_r, emb_m)
        # Identical isolated span text: naive encoding is deterministic and identical.
        self.assertAlmostEqual(similarity, 1.0, places=6, msg=f"naive cosine = {similarity}")


class TestTokenizeWindows(unittest.TestCase):
    def test_overflow_windows_have_short_final_window(self):
        encoder = fast_encoder()
        text = " ".join(f"item{i:03d}" for i in range(100))
        windows = tokenize_windows(encoder, text, max_window_tokens=32, window_stride_tokens=8)
        self.assertGreater(len(windows), 3)
        for window in windows[:-1]:
            self.assertLessEqual(len(window.ids), 32)
        # Short final window: the unpadded [1, L_w] path must not assume full width.
        self.assertLess(len(windows[-1].ids), 32)
        self.assertTrue(windows[-1].ids)
        for window in windows:
            for cs, ce in window.content:
                self.assertTrue(0 <= cs < ce <= len(text))


class TestUnicodeOffsets(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enc = fast_encoder()
        cls.text = "A😀中B..."

    def test_python_codepoint_semantics(self):
        self.assertEqual(len(self.text), 7)
        self.assertEqual(self.text[1], "\U0001F600")
        self.assertEqual(self.text[2], "中")

    def test_unicode_spans_align_with_tokenizer_offsets(self):
        gt_all = gt_content_offsets(self.enc, self.text)
        # This tokenizer merges the emoji with 'A' into one [UNK] spanning (0, 2);
        # the emoji is still exactly one code point, so spans must select tokens
        # by code-point overlap. A UTF-8-byte implementation would count 1 token
        # for span (1, 3) (only the merged emoji token) and 1 for (3, 7), whereas
        # code-point overlap yields 2 and 4.
        emoji_tokens = [off for off in gt_all if "😀" in self.text[off[0]:off[1]]]
        self.assertEqual(emoji_tokens, [(0, 2)])
        for start, end in [(0, 4), (1, 3), (1, 2), (2, 3), (3, 7)]:
            with self.subTest(span=(start, end)):
                gt = [off for off in gt_all if off[0] < end and off[1] > start]
                self.assertGreater(len(gt), 0)
                result = encode_late_chunks(self.enc, self.text, [(start, end)])[0]
                self.assertEqual(result.token_count, len(gt))
                assert_finite_normalized(self, result.embedding, self.enc.dim)


class TestWindowOverflow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enc = fast_encoder()
        cls.text = " ".join(f"item{i:03d}" for i in range(100))
        cls.gt = gt_content_offsets(cls.enc, cls.text)

    def test_whole_document_span_concatenates_all_windows(self):
        result = encode_late_chunks(self.enc, self.text, [(0, len(self.text))],
                                    max_window_tokens=32, window_stride_tokens=8)[0]
        self.assertIsNone(result.window)
        self.assertIsNone(result.token_range)
        self.assertEqual(result.token_count, len(self.gt))
        assert_finite_normalized(self, result.embedding, self.enc.dim)

    def test_span_crossing_window_boundary_concatenates_dedup(self):
        self.assertGreater(len(self.gt), 46)
        start = self.gt[10][0]
        end = self.gt[45][1]
        self.assertGreater(45 - 10 + 1, 30)  # exceeds one 32-token window's content capacity
        result = encode_late_chunks(self.enc, self.text, [(start, end)],
                                    max_window_tokens=32, window_stride_tokens=8)[0]
        self.assertIsNone(result.window)  # no single window covers the span
        self.assertEqual(result.token_count, 36)
        assert_finite_normalized(self, result.embedding, self.enc.dim)

    def test_short_span_pools_within_single_window(self):
        start = self.gt[5][0]
        end = self.gt[14][1]
        result = encode_late_chunks(self.enc, self.text, [(start, end)],
                                    max_window_tokens=32, window_stride_tokens=8)[0]
        self.assertEqual(result.window, 0)
        # Window.ids includes leading [CLS] at index 0, so content tokens 5..14 sit at ids[6..15].
        self.assertEqual(result.token_range, (6, 16))
        self.assertEqual(result.token_count, 10)
        assert_finite_normalized(self, result.embedding, self.enc.dim)


class TestSpanValidation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.enc = fast_encoder()

    def test_special_tokens_excluded_from_pooling(self):
        text = "hello world"
        gt = gt_content_offsets(self.enc, text)
        result = encode_late_chunks(self.enc, text, [(0, len(text))])[0]
        self.assertEqual(result.token_count, len(gt))
        assert_finite_normalized(self, result.embedding, self.enc.dim)

    def test_single_span_late_matches_naive_parity(self):
        text = "Hello world"
        late = encode_late_chunks(self.enc, text, [(0, len(text))])[0]
        naive = encode_naive_chunks(self.enc, text, [(0, len(text))])[0]
        self.assertEqual(late.token_count, naive.token_count)
        similarity = cos(late.embedding, naive.embedding)
        self.assertGreater(similarity, 0.99999, msg=f"late-vs-naive cosine = {similarity}")

    def test_empty_and_whitespace_spans_return_none_zero(self):
        late_empty = encode_late_chunks(self.enc, "hello world", [(5, 5)])[0]
        self.assertIsNone(late_empty.embedding)
        self.assertEqual(late_empty.token_count, 0)
        self.assertIsNone(late_empty.window)
        ws = "abc   def"
        late_ws = encode_late_chunks(self.enc, ws, [(3, 6)])[0]
        self.assertIsNone(late_ws.embedding)
        self.assertEqual(late_ws.token_count, 0)
        naive_empty = encode_naive_chunks(self.enc, "hello world", [(5, 5)])[0]
        self.assertIsNone(naive_empty.embedding)
        self.assertEqual(naive_empty.token_count, 0)
        naive_ws = encode_naive_chunks(self.enc, ws, [(3, 6)])[0]
        self.assertIsNone(naive_ws.embedding)
        self.assertEqual(naive_ws.token_count, 0)

    def test_out_of_range_spans_raise_typed_error(self):
        text = "hello world"
        for start, end in [(-1, 2), (0, len(text) + 1), (4, 2)]:
            with self.subTest(span=(start, end)):
                with self.assertRaises(OffsetOutOfRangeError) as ctx:
                    encode_late_chunks(self.enc, text, [(start, end)])
                self.assertEqual(ctx.exception.start, start)
                self.assertEqual(ctx.exception.end, end)
                self.assertEqual(ctx.exception.length, len(text))
        with self.assertRaises(OffsetOutOfRangeError):
            encode_naive_chunks(self.enc, text, [(-1, 2)])


class TestWorkerSession(unittest.TestCase):
    def test_init_initialize_probe_shutdown_roundtrip(self):
        text = "Hello world from the late chunking probe."
        s2_start = text.index("chunking")
        proc, replies = run_worker([
            rpc(1, "init", **init_params()),
            rpc(2, "initialize", **init_params()),
            rpc(3, "probe.lateChunk", uri="doc.md", offset_unit="unicode_cp", text=text,
                spans=[{"span_id": "s1", "cp_start": 0, "cp_end": 11},
                       {"span_id": "s2", "cp_start": s2_start, "cp_end": s2_start + 8}],
                normalize=True),
            rpc(4, "shutdown"),
        ])
        self.assertEqual(proc.returncode, 0, proc.stderr[-2000:])
        self.assertEqual([r["id"] for r in replies], [1, 2, 3, 4])
        init = replies[0]["result"]
        self.assertEqual(init["protocol"], PROTOCOL)
        self.assertEqual(init["model"], FAST_MODEL)
        self.assertEqual(init["resolved_device"], "cpu")
        self.assertEqual(init["effective_window"], 2046)
        self.assertGreater(init["max_position_embeddings"], 0)
        dims = init["dims"]
        self.assertGreater(dims, 0)
        self.assertEqual(replies[1]["result"], init)  # initialize alias, same result shape
        probe = replies[2]["result"]
        self.assertEqual(probe["uri"], "doc.md")
        self.assertEqual(probe["dims"], dims)
        self.assertGreaterEqual(probe["windows"], 1)
        self.assertGreater(probe["total_tokens"], 0)
        self.assertEqual(len(probe["spans"]), 2)
        first = probe["spans"][0]
        self.assertEqual(first["span_id"], "s1")
        self.assertIsInstance(first["window"], int)
        self.assertEqual(first["token_count"], first["token_range"][1] - first["token_range"][0])
        embedding = first["embedding"]
        self.assertEqual(len(embedding), dims)
        self.assertTrue(all(math.isfinite(x) for x in embedding))
        self.assertAlmostEqual(math.sqrt(sum(x * x for x in embedding)), 1.0, places=4)
        second = probe["spans"][1]
        self.assertEqual(second["span_id"], "s2")
        self.assertIsNotNone(second["embedding"])
        self.assertEqual(len(second["embedding"]), dims)
        self.assertGreater(second["token_count"], 0)


class TestWorkerErrors(unittest.TestCase):
    def test_model_unavailable_on_missing_model_then_clean_shutdown(self):
        proc, replies = run_worker([
            rpc(1, "init", **init_params(model=MISSING_MODEL)),
            rpc(2, "shutdown"),
        ])
        self.assertEqual(proc.returncode, 0, proc.stderr[-2000:])
        self.assertEqual(len(replies), 2)
        error = replies[0].get("error")
        self.assertIsNotNone(error)
        self.assertEqual(error["data"]["reason"], "MODEL_UNAVAILABLE")
        self.assertIsInstance(error["code"], int)
        self.assertIsInstance(error["message"], str)
        self.assertNotIn("result", replies[0])
        self.assertIn("result", replies[1])

    def test_offset_out_of_range_on_bad_span_then_clean_shutdown(self):
        proc, replies = run_worker([
            rpc(1, "init", **init_params()),
            rpc(2, "probe.lateChunk", uri="doc.md", offset_unit="unicode_cp",
                text="hello world",
                spans=[{"span_id": "bad", "cp_start": 99, "cp_end": 2}],
                normalize=True),
            rpc(3, "shutdown"),
        ])
        self.assertEqual(proc.returncode, 0, proc.stderr[-2000:])
        self.assertIsNone(replies[0].get("error"))
        self.assertEqual(replies[1]["error"]["data"]["reason"], "OFFSET_OUT_OF_RANGE")
        self.assertIn("result", replies[2])

    def test_protocol_mismatch_on_unsupported_version_then_clean_shutdown(self):
        proc, replies = run_worker([
            rpc(1, "init", **init_params(protocol=99)),
            rpc(2, "shutdown"),
        ])
        self.assertEqual(proc.returncode, 0, proc.stderr[-2000:])
        self.assertEqual(replies[0]["error"]["data"]["reason"], "PROTOCOL_MISMATCH")
        self.assertIn("result", replies[1])  # worker stays healthy after the error

    def test_probe_before_init_is_model_unavailable(self):
        proc, replies = run_worker([
            rpc(1, "probe.lateChunk", uri="doc.md", offset_unit="unicode_cp",
                text="hello",
                spans=[{"span_id": "s", "cp_start": 0, "cp_end": 5}],
                normalize=True),
            rpc(2, "shutdown"),
        ])
        self.assertEqual(proc.returncode, 0, proc.stderr[-2000:])
        self.assertEqual(replies[0]["error"]["data"]["reason"], "MODEL_UNAVAILABLE")
        self.assertIn("result", replies[1])


class TestGteMultilingualSmoke(unittest.TestCase):
    def test_bilingual_zh_en_smoke_dims_768_normalized(self):
        text = ("人工智能正在重塑软件开发流程。"
                "Late chunking pools token embeddings after the encoder pass, "
                "preserving cross-sentence context.")
        chunk_start = text.index("Late chunking")
        proc, replies = run_worker([
            rpc(1, "init", **init_params(model=GTE_MODEL)),
            rpc(2, "probe.lateChunk", uri="bilingual.md", offset_unit="unicode_cp",
                text=text,
                spans=[{"span_id": "doc", "cp_start": 0, "cp_end": len(text)},
                       {"span_id": "en", "cp_start": chunk_start,
                        "cp_end": chunk_start + len("Late chunking")}],
                normalize=True),
            rpc(3, "shutdown"),
        ])
        self.assertEqual(proc.returncode, 0, proc.stderr[-2000:])
        init = replies[0]["result"]
        self.assertEqual(init["dims"], 768)
        self.assertEqual(init["resolved_device"], "cpu")
        probe = replies[1]["result"]
        self.assertEqual(probe["dims"], 768)
        doc_span = probe["spans"][0]
        self.assertIsNotNone(doc_span["embedding"])
        self.assertEqual(len(doc_span["embedding"]), 768)
        self.assertTrue(all(math.isfinite(x) for x in doc_span["embedding"]))
        norm = math.sqrt(sum(x * x for x in doc_span["embedding"]))
        self.assertAlmostEqual(norm, 1.0, places=4)
        en_span = probe["spans"][1]
        self.assertIsNotNone(en_span["embedding"])
        self.assertEqual(len(en_span["embedding"]), 768)
        self.assertGreater(en_span["token_count"], 0)
        self.assertIn("result", replies[2])


class TestCudaDeviceSupport(unittest.TestCase):
    """Pure-mock CUDA resolution + fallback tests; zero model weights loaded."""

    def _dummy_model(self):
        m = mock.MagicMock()
        m.config.hidden_size = 32
        return m

    def test_auto_prefers_cuda_when_available(self):
        model = self._dummy_model()
        with mock.patch("torch.cuda.is_available", return_value=True), \
                mock.patch("torch.backends.mps.is_available", return_value=True):
            self.assertEqual(_resolve_device(model, "auto"), "cuda")
        model.to.assert_called_once_with("cuda")

    def test_auto_picks_mps_when_no_cuda(self):
        model = self._dummy_model()
        with mock.patch("torch.cuda.is_available", return_value=False), \
                mock.patch("torch.backends.mps.is_available", return_value=True):
            self.assertEqual(_resolve_device(model, "auto"), "mps")
        model.to.assert_called_once_with("mps")

    def test_auto_picks_cpu_when_no_accelerator(self):
        model = self._dummy_model()
        with mock.patch("torch.cuda.is_available", return_value=False), \
                mock.patch("torch.backends.mps.is_available", return_value=False):
            self.assertEqual(_resolve_device(model, "auto"), "cpu")
        model.to.assert_not_called()

    def test_explicit_cuda_index_tolerated(self):
        model = self._dummy_model()
        with mock.patch("torch.cuda.is_available", return_value=True):
            self.assertEqual(_resolve_device(model, "cuda:0"), "cuda:0")
        model.to.assert_called_once_with("cuda:0")

    def test_explicit_cuda_falls_back_to_cpu_when_unavailable(self):
        model = self._dummy_model()
        with mock.patch("torch.cuda.is_available", return_value=False):
            self.assertEqual(_resolve_device(model, "cuda"), "cpu")
        model.to.assert_not_called()

    def test_explicit_cuda_falls_back_to_cpu_on_runtime_error(self):
        model = self._dummy_model()

        def to_fail_on_cuda(dev):
            if str(dev).startswith("cuda"):
                raise RuntimeError("no CUDA device")

        model.to.side_effect = to_fail_on_cuda
        with mock.patch("torch.cuda.is_available", return_value=True):
            self.assertEqual(_resolve_device(model, "cuda"), "cpu")

    def test_unknown_device_raises_value_error(self):
        for bad in ["tpu", "", "CUDA", "cuda:foo", "cuda:-1", "cuda:"]:
            with self.subTest(device=bad):
                model = self._dummy_model()
                with mock.patch("torch.cuda.is_available", return_value=True):
                    with self.assertRaises(ValueError):
                        _resolve_device(model, bad)
                model.to.assert_not_called()

    def test_cuda_empty_cache_failure_does_not_block_cpu_fallback(self):
        hidden = torch.eye(3)
        calls = []

        def model_call(**_):
            calls.append(1)
            if encoder.device != "cpu":
                raise RuntimeError("CUDA out of memory")
            return mock.MagicMock(last_hidden_state=hidden.unsqueeze(0))

        encoder = self._cuda_encoder(model_call)
        wedged = mock.MagicMock(side_effect=RuntimeError("driver wedged"))
        with mock.patch("torch.cuda.empty_cache", wedged):
            out = _forward_window(encoder, [1, 2, 3])
        self.assertEqual(encoder.device, "cpu")
        encoder.model.to.assert_called_once_with("cpu")
        wedged.assert_called_once()
        self.assertTrue(bool(torch.isfinite(out).all()))

    def test_explicit_mps_still_works(self):
        model = self._dummy_model()
        with mock.patch("torch.cuda.is_available", return_value=False), \
                mock.patch("torch.backends.mps.is_available", return_value=True):
            self.assertEqual(_resolve_device(model, "mps"), "mps")

    def _cuda_encoder(self, side_effect):
        model = mock.MagicMock()
        model.config.hidden_size = 4
        model.return_value = mock.MagicMock()
        model.side_effect = side_effect
        return Encoder(tok=mock.MagicMock(), model=model, device="cuda")

    def test_forward_window_falls_back_from_cuda_on_runtime_error(self):
        hidden = torch.eye(3)
        calls = []

        def model_call(**_):
            calls.append(1)
            if encoder.device != "cpu":
                raise RuntimeError("CUDA out of memory")
            return mock.MagicMock(last_hidden_state=hidden.unsqueeze(0))

        encoder = self._cuda_encoder(model_call)
        with mock.patch("torch.cuda.empty_cache") as empty_cache:
            out = _forward_window(encoder, [1, 2, 3])
        self.assertEqual(encoder.device, "cpu")
        encoder.model.to.assert_called_once_with("cpu")
        empty_cache.assert_called_once()
        self.assertTrue(torch.equal(out, hidden.to(torch.float32)))

    def test_forward_window_falls_back_from_cuda_on_nan_hidden(self):
        calls = []

        def model_call(**_):
            calls.append(1)
            vec = (torch.tensor([float("nan"), 1.0, 1.0])
                   if encoder.device != "cpu" else torch.ones(3))
            return mock.MagicMock(last_hidden_state=vec.unsqueeze(0))

        encoder = self._cuda_encoder(model_call)
        real_to = torch.Tensor.to

        def cuda_identity_to(tensor, *args, **kwargs):
            if args and "cuda" in str(args[0]):
                return tensor
            return real_to(tensor, *args, **kwargs)

        with mock.patch("torch.cuda.empty_cache"), \
                mock.patch.object(torch.Tensor, "to", cuda_identity_to):
            out = _forward_window(encoder, [1, 2, 3])
        self.assertEqual(encoder.device, "cpu")
        self.assertEqual(len(calls), 2)
        self.assertTrue(bool(torch.isfinite(out).all()))


class TestJinaV3NativeLoader(unittest.TestCase):
    def test_remap_jina_v3_state_dict_maps_keys_and_splits_wqkv(self):
        from late_chunking import _remap_jina_v3_state_dict

        wqkv_w = torch.arange(12, dtype=torch.float32).reshape(6, 2)
        wqkv_b = torch.arange(6, dtype=torch.float32)
        raw_sd = {
            "roberta.emb_ln.weight": torch.ones(2),
            "roberta.encoder.layers.0.mixer.Wqkv.weight": wqkv_w,
            "roberta.encoder.layers.0.mixer.Wqkv.bias": wqkv_b,
            "roberta.encoder.layers.0.mixer.out_proj.weight": torch.ones(2, 2),
            "roberta.encoder.layers.0.norm1.weight": torch.ones(2),
            "roberta.encoder.layers.0.norm2.weight": torch.ones(2),
            "roberta.encoder.layers.0.mlp.fc1.parametrizations.weight.original": torch.ones(4, 2),
            "roberta.encoder.layers.0.mlp.fc1.parametrizations.weight.0.lora_A": torch.ones(2, 2),
            "roberta.encoder.layers.0.mlp.fc1.parametrizations.weight.0.lora_B": torch.ones(4, 2),
        }

        mapped = _remap_jina_v3_state_dict(raw_sd)

        self.assertFalse(any("lora_A" in k or "lora_B" in k for k in mapped))
        self.assertFalse(any(k.startswith("roberta.") for k in mapped))
        self.assertIn("embeddings.LayerNorm.weight", mapped)
        self.assertIn("layers.0.self_attn.o_proj.weight", mapped)
        self.assertIn("layers.0.post_attention_layernorm.weight", mapped)
        self.assertIn("layers.0.post_mlp_layernorm.weight", mapped)
        self.assertIn("layers.0.mlp.fc1.weight", mapped)
        self.assertTrue(torch.equal(mapped["layers.0.self_attn.q_proj.weight"], wqkv_w[0:2]))
        self.assertTrue(torch.equal(mapped["layers.0.self_attn.k_proj.weight"], wqkv_w[2:4]))
        self.assertTrue(torch.equal(mapped["layers.0.self_attn.v_proj.weight"], wqkv_w[4:6]))
        self.assertTrue(torch.equal(mapped["layers.0.self_attn.q_proj.bias"], wqkv_b[0:2]))
        self.assertTrue(torch.equal(mapped["layers.0.self_attn.k_proj.bias"], wqkv_b[2:4]))
        self.assertTrue(torch.equal(mapped["layers.0.self_attn.v_proj.bias"], wqkv_b[4:6]))

    def test_load_encoder_routes_jina_v3_to_native_loader_without_trust_remote_code(self):
        fake_tok = mock.MagicMock()
        fake_tok.is_fast = True
        fake_model = mock.MagicMock()
        fake_model.config.hidden_size = 1024

        with mock.patch("late_chunking.AutoTokenizer.from_pretrained", return_value=fake_tok), \
                mock.patch("late_chunking._load_jina_v3_native", return_value=fake_model) as native_load, \
                mock.patch("late_chunking.AutoModel.from_pretrained") as auto_load:
            enc = load_encoder("jinaai/jina-embeddings-v3", device="cpu", local_files_only=True)

        native_load.assert_called_once_with("jinaai/jina-embeddings-v3", local_files_only=True)
        auto_load.assert_not_called()
        fake_model.eval.assert_called_once_with()
        self.assertEqual(enc.dim, 1024)
        self.assertEqual(enc.device, "cpu")

    def test_load_encoder_keeps_standard_models_on_automodel_with_trust_remote_code_false(self):
        fake_tok = mock.MagicMock()
        fake_tok.is_fast = True
        fake_model = mock.MagicMock()
        fake_model.config.hidden_size = 768

        with mock.patch("late_chunking.AutoTokenizer.from_pretrained", return_value=fake_tok), \
                mock.patch("late_chunking.AutoModel.from_pretrained", return_value=fake_model) as auto_load, \
                mock.patch("late_chunking._load_jina_v3_native") as native_load:
            enc = load_encoder("Alibaba-NLP/gte-multilingual-base", device="cpu", local_files_only=True)

        auto_load.assert_called_once_with(
            "Alibaba-NLP/gte-multilingual-base",
            trust_remote_code=False,
            dtype=torch.float32,
            local_files_only=True,
        )
        native_load.assert_not_called()
        self.assertEqual(enc.dim, 768)


class TestLateChunkingIndexAndCache(unittest.TestCase):
    """Pure-mock tests for special-token index alignment and per-window forward caching."""

    def _make_single_window_encoder(self):
        tok = mock.MagicMock()

        def tok_call(text, return_overflowing_tokens=False, **_kwargs):
            del text
            ids = [0, 10, 20, 2]
            offsets = [(0, 0), (0, 5), (6, 11), (0, 0)]
            if return_overflowing_tokens:
                return {"input_ids": [ids], "offset_mapping": [offsets]}
            return {"input_ids": ids, "offset_mapping": offsets}

        tok.side_effect = tok_call
        hidden = torch.eye(4, dtype=torch.float32)
        calls: list[list[int]] = []

        model = mock.MagicMock()
        model.config.hidden_size = 4

        def model_call(input_ids, **_kwargs):
            calls.append(input_ids[0].tolist())
            return mock.MagicMock(last_hidden_state=hidden.unsqueeze(0))

        model.side_effect = model_call
        return Encoder(tok=tok, model=model, device="cpu"), hidden, calls

    def test_token_index_alignment_excludes_cls_and_sep(self):
        enc, hidden, _calls = self._make_single_window_encoder()
        results = encode_late_chunks(enc, "Hello world", [(0, 5), (6, 11)])

        self.assertEqual(len(results), 2)
        self.assertEqual(results[0].window, 0)
        self.assertEqual(results[0].token_range, (1, 2))
        self.assertAlmostEqual(cos(results[0].embedding, hidden[1]), 1.0, places=6)
        self.assertAlmostEqual(cos(results[0].embedding, hidden[0]), 0.0, places=6)

        self.assertEqual(results[1].window, 0)
        self.assertEqual(results[1].token_range, (2, 3))
        self.assertAlmostEqual(cos(results[1].embedding, hidden[2]), 1.0, places=6)
        self.assertAlmostEqual(cos(results[1].embedding, hidden[1]), 0.0, places=6)

    def test_single_span_late_matches_naive_exactly(self):
        enc, _hidden, _calls = self._make_single_window_encoder()
        late = encode_late_chunks(enc, "Hello world", [(0, 11)])[0]
        naive = encode_naive_chunks(enc, "Hello world", [(0, 11)])[0]

        self.assertEqual(late.token_count, 2)
        self.assertEqual(late.token_range, (1, 3))
        self.assertGreater(cos(late.embedding, naive.embedding), 0.99999)

    def test_multi_window_overlap_dedup_uses_true_ids_indices(self):
        tok = mock.MagicMock()
        tok.return_value = {
            "input_ids": [[0, 10, 20, 2], [0, 20, 30, 2]],
            "offset_mapping": [
                [(0, 0), (0, 4), (5, 9), (0, 0)],
                [(0, 0), (5, 9), (10, 14), (0, 0)],
            ],
        }
        basis = torch.eye(6, dtype=torch.float32)
        w0_hidden = torch.stack([basis[0], basis[1], basis[2], basis[3]])
        w1_hidden = torch.stack([basis[0], basis[4], basis[5], basis[3]])

        model = mock.MagicMock()
        model.config.hidden_size = 6

        def model_call(input_ids, **_kwargs):
            seq = input_ids[0].tolist()
            if seq == [0, 10, 20, 2]:
                return mock.MagicMock(last_hidden_state=w0_hidden.unsqueeze(0))
            if seq == [0, 20, 30, 2]:
                return mock.MagicMock(last_hidden_state=w1_hidden.unsqueeze(0))
            raise AssertionError(f"unexpected input_ids: {seq}")

        model.side_effect = model_call
        enc = Encoder(tok=tok, model=model, device="cpu")

        result = encode_late_chunks(enc, "tok0 tok1 tok2", [(0, 14)])[0]
        expected = (basis[1] + basis[2] + basis[5]) / math.sqrt(3.0)

        self.assertIsNone(result.window)
        self.assertIsNone(result.token_range)
        self.assertEqual(result.token_count, 3)
        self.assertAlmostEqual(cos(result.embedding, basis[0]), 0.0, places=6)
        self.assertTrue(torch.allclose(result.embedding, expected, atol=1e-6))

    def test_per_window_forward_cache_single_and_multi_window_and_empty(self):
        # 1-window doc with 10 spans -> forward called once.
        enc_1w, _hidden, calls_1w = self._make_single_window_encoder()
        spans_10 = [(0, 5) if i % 2 == 0 else (6, 11) for i in range(10)]
        res_1w = encode_late_chunks(enc_1w, "Hello world", spans_10)
        self.assertEqual(len(res_1w), 10)
        self.assertEqual(len(calls_1w), 1)

        # 2-window doc: 6 spans in window 0, 4 spans in window 1 -> forward called twice.
        tok_2w = mock.MagicMock()
        tok_2w.return_value = {
            "input_ids": [[0, 10, 20, 2], [0, 30, 40, 2]],
            "offset_mapping": [
                [(0, 0), (0, 4), (5, 9), (0, 0)],
                [(0, 0), (10, 14), (15, 19), (0, 0)],
            ],
        }
        calls_2w: list[list[int]] = []
        hidden_2w = torch.eye(4, dtype=torch.float32)
        model_2w = mock.MagicMock()
        model_2w.config.hidden_size = 4

        def model_2w_call(input_ids, **_kwargs):
            calls_2w.append(input_ids[0].tolist())
            return mock.MagicMock(last_hidden_state=hidden_2w.unsqueeze(0))

        model_2w.side_effect = model_2w_call
        enc_2w = Encoder(tok=tok_2w, model=model_2w, device="cpu")
        spans_2w = [(0, 4)] * 6 + [(10, 14)] * 4
        res_2w = encode_late_chunks(enc_2w, "aaaa bbbb cccc dddd", spans_2w)
        self.assertEqual(len(res_2w), 10)
        self.assertEqual(len(calls_2w), 2)

        # Empty spans list and whitespace-only spans -> forward called 0 times.
        enc_empty, _h, calls_empty = self._make_single_window_encoder()
        self.assertEqual(encode_late_chunks(enc_empty, "Hello world", []), [])
        self.assertEqual(len(calls_empty), 0)
        ws_res = encode_late_chunks(enc_empty, "Hello world", [(5, 5), (5, 6)])
        self.assertEqual([r.token_count for r in ws_res], [0, 0])
        self.assertEqual(len(calls_empty), 0)


if __name__ == "__main__":
    unittest.main()
