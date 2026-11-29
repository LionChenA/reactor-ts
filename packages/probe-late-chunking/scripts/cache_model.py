#!/usr/bin/env python3
"""Cache and verify the late-chunking embedding model for the probe worker."""

import argparse
import os
import sys


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", default="Alibaba-NLP/gte-multilingual-base")
    parser.add_argument("--verify-only", action="store_true",
                        help="only verify cached files; no network download")
    args = parser.parse_args()

    if not args.verify_only and "HF_ENDPOINT" not in os.environ:
        os.environ["HF_ENDPOINT"] = "https://hf-mirror.com"
    os.environ.setdefault("HF_HUB_DISABLE_XET", "1")

    try:
        import torch
        from transformers import AutoModel, AutoTokenizer

        tok = AutoTokenizer.from_pretrained(
            args.model, use_fast=True, local_files_only=args.verify_only)
        mod = AutoModel.from_pretrained(
            args.model, trust_remote_code=False, dtype=torch.float32,
            local_files_only=args.verify_only)
    except Exception as exc:
        print(f"MODEL_UNAVAILABLE: {exc}", file=sys.stderr)
        return 1

    if not tok.is_fast:
        print(f"MODEL_UNAVAILABLE: tokenizer for {args.model} is not fast",
              file=sys.stderr)
        return 1

    try:
        AutoTokenizer.from_pretrained(args.model, local_files_only=True)
        AutoModel.from_pretrained(args.model, local_files_only=True,
                                  trust_remote_code=False, dtype=torch.float32)
    except Exception as exc:
        print(f"MODEL_UNAVAILABLE: offline post-check failed: {exc}",
              file=sys.stderr)
        return 1

    cfg = mod.config
    dtype = str(next(mod.parameters()).dtype)
    print(f"OK {type(mod).__name__} {cfg.hidden_size} "
          f"{cfg.max_position_embeddings} {dtype}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
