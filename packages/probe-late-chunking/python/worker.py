"""stdio NDJSON JSON-RPC 2.0 worker wrapping the late_chunking library.

Wire contract: ../src/types.ts (protocol 1, snake_case fields). Exactly one
JSON response line per request goes to the real stdout; everything else
(library chatter, warnings, stray prints) goes to stderr because sys.stdout
is redirected before torch/transformers are imported.

Error codes: -32000..-32004 are app errors carrying data.reason in
{MODEL_UNAVAILABLE, NOT_FAST_TOKENIZER, OFFSET_OUT_OF_RANGE, INFERENCE_FAILED,
PROTOCOL_MISMATCH}; -32700/-32600/-32601/-32602 are the standard JSON-RPC
protocol errors. A daemon watchdog exits hard once the parent process dies so
crashed hosts never leave zombie workers behind.
"""

from __future__ import annotations

import json
import os
import sys
import threading
import time

rpc_out = sys.stdout
sys.stdout = sys.stderr

os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
os.environ.setdefault("TRANSFORMERS_VERBOSITY", "error")
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

from late_chunking import (  # noqa: E402 -- heavy imports must follow the stdout redirect
    InferenceFailedError,
    ModelUnavailableError,
    NotFastTokenizerError,
    OffsetOutOfRangeError,
    encode_late_chunks,
    load_encoder,
    tokenize_windows,
)

SUPPORTED_PROTOCOL = 1

PARSE_ERROR = -32700
INVALID_REQUEST = -32600
METHOD_NOT_FOUND = -32601
INVALID_PARAMS = -32602
MODEL_UNAVAILABLE = -32000
NOT_FAST_TOKENIZER = -32001
OFFSET_OUT_OF_RANGE = -32002
INFERENCE_FAILED = -32003
PROTOCOL_MISMATCH = -32004

state = {"encoder": None, "max_window_tokens": 2048, "window_stride_tokens": 256}


class RpcError(Exception):
    """JSON-RPC error carrying a typed data.reason."""

    def __init__(self, code: int, message: str, reason: str | None = None) -> None:
        self.code = code
        self.message = message
        self.reason = reason
        super().__init__(message)


def start_parent_watchdog(poll_seconds: float = 2.0) -> None:
    def watch() -> None:
        while True:
            if os.getppid() == 1:
                os._exit(0)
            time.sleep(poll_seconds)

    threading.Thread(target=watch, name="parent-watchdog", daemon=True).start()


def handle_init(params: dict) -> dict:
    if params.get("protocol") != SUPPORTED_PROTOCOL:
        raise RpcError(
            PROTOCOL_MISMATCH,
            f"unsupported protocol {params.get('protocol')!r}; worker speaks protocol {SUPPORTED_PROTOCOL}",
            "PROTOCOL_MISMATCH",
        )
    model = params.get("model")
    if not isinstance(model, str) or not model:
        raise RpcError(MODEL_UNAVAILABLE, "init: missing model id", "MODEL_UNAVAILABLE")
    max_window_tokens = int(params.get("max_window_tokens", 2048))
    window_stride_tokens = int(params.get("window_stride_tokens", 256))
    if max_window_tokens < 3 or not 0 <= window_stride_tokens < max_window_tokens:
        raise RpcError(
            INVALID_PARAMS,
            f"invalid windowing: max_window_tokens={max_window_tokens}, "
            f"window_stride_tokens={window_stride_tokens}",
        )
    try:
        encoder = load_encoder(
            model,
            device=params.get("device", "auto"),
            local_files_only=bool(params.get("local_files_only", True)),
        )
    except ModelUnavailableError as exc:
        raise RpcError(MODEL_UNAVAILABLE, str(exc), "MODEL_UNAVAILABLE") from exc
    except NotFastTokenizerError as exc:
        raise RpcError(NOT_FAST_TOKENIZER, str(exc), "NOT_FAST_TOKENIZER") from exc
    state["encoder"] = encoder
    state["max_window_tokens"] = max_window_tokens
    state["window_stride_tokens"] = window_stride_tokens
    return {
        "protocol": SUPPORTED_PROTOCOL,
        "model": model,
        "resolved_device": encoder.device,
        "dims": encoder.dim,
        "max_position_embeddings": int(encoder.model.config.max_position_embeddings),
        "effective_window": max_window_tokens - 2,
    }


def handle_probe(params: dict) -> dict:
    encoder = state["encoder"]
    if encoder is None:
        raise RpcError(MODEL_UNAVAILABLE, "probe.lateChunk before init", "MODEL_UNAVAILABLE")
    if params.get("offset_unit", "unicode_cp") != "unicode_cp":
        raise RpcError(
            PROTOCOL_MISMATCH,
            f"unsupported offset_unit {params.get('offset_unit')!r}; only 'unicode_cp' is supported",
            "PROTOCOL_MISMATCH",
        )
    span_ids = [str(span.get("span_id", "")) for span in params.get("spans", [])]
    span_bounds = [
        (int(span.get("cp_start", 0)), int(span.get("cp_end", 0)))
        for span in params.get("spans", [])
    ]
    try:
        windows = tokenize_windows(
            encoder, params.get("text", ""), state["max_window_tokens"], state["window_stride_tokens"]
        )
        results = encode_late_chunks(
            encoder,
            params.get("text", ""),
            span_bounds,
            max_window_tokens=state["max_window_tokens"],
            window_stride_tokens=state["window_stride_tokens"],
            normalize=bool(params.get("normalize", True)),
        )
    except OffsetOutOfRangeError as exc:
        raise RpcError(OFFSET_OUT_OF_RANGE, str(exc), "OFFSET_OUT_OF_RANGE") from exc
    except (InferenceFailedError, RuntimeError, NotImplementedError) as exc:
        raise RpcError(INFERENCE_FAILED, f"inference failed: {exc}", "INFERENCE_FAILED") from exc
    spans_out = [
        {
            "span_id": span_id,
            "window": result.window,
            "token_range": list(result.token_range) if result.token_range is not None else None,
            "token_count": result.token_count,
            "embedding": result.embedding.tolist() if result.embedding is not None else None,
        }
        for span_id, result in zip(span_ids, results)
    ]
    return {
        "uri": params.get("uri", ""),
        "dims": encoder.dim,
        "windows": len(windows),
        "total_tokens": sum(len(window.content) for window in windows),
        "spans": spans_out,
    }


def dispatch(method: str, params: dict) -> dict:
    if method in ("init", "initialize"):
        return handle_init(params)
    if method == "probe.lateChunk":
        return handle_probe(params)
    if method == "shutdown":
        return {"ok": True}
    raise RpcError(METHOD_NOT_FOUND, f"unknown method {method!r}")


def error_response(req_id, code: int, message: str, reason: str | None = None) -> dict:
    error: dict = {"code": code, "message": message}
    if reason is not None:
        error["data"] = {"reason": reason}
    return {"jsonrpc": "2.0", "id": req_id, "error": error}


def handle_request(request) -> dict:
    req_id = request.get("id") if isinstance(request, dict) else None
    if (
        not isinstance(request, dict)
        or request.get("jsonrpc") != "2.0"
        or not isinstance(request.get("method"), str)
    ):
        return error_response(
            req_id, INVALID_REQUEST, "request must be a JSON-RPC 2.0 object with a string method"
        )
    params = request.get("params") or {}
    if not isinstance(params, dict):
        return error_response(req_id, INVALID_PARAMS, "params must be an object")
    try:
        result = dispatch(request["method"], params)
    except RpcError as exc:
        return error_response(req_id, exc.code, exc.message, exc.reason)
    except (KeyError, TypeError, ValueError) as exc:
        return error_response(req_id, INVALID_PARAMS, f"invalid params: {exc}")
    return {"jsonrpc": "2.0", "id": req_id, "result": result}


def write(response: dict) -> None:
    rpc_out.write(json.dumps(response) + "\n")
    rpc_out.flush()


def main() -> int:
    start_parent_watchdog()
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except json.JSONDecodeError as exc:
            write(error_response(None, PARSE_ERROR, f"parse error: {exc}"))
            continue
        write(handle_request(request))
        if isinstance(request, dict) and request.get("method") == "shutdown":
            return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
