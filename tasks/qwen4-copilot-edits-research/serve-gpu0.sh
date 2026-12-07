#!/bin/bash
# task-3295: serve ~/ninfer-models/qwen4/<label>.ninfer on gpu:0, port 8181, with the production flags
# (bf16 KV, DFlash2, 7 draft tokens, full proposal head, vision) but a 65,536 token window so it fits
# next to the Windows desktop on gpu:0. The Co-Pilot test requests are about 20k tokens.
# usage: serve-gpu0.sh <label> [extra ninfer-serve flags]
LABEL="$1"; shift
export PATH=/usr/local/cuda-13.1/bin:/usr/local/bin:/usr/bin:/bin
cd ~/ninfer-qwen4
CUDA_VISIBLE_DEVICES=0 exec ./build/rtx5090-release/apps/ninfer-serve ~/ninfer-models/qwen4/$LABEL.ninfer \
  --model-id qwen4-35b-a3b-$LABEL --host 0.0.0.0 --port 8181 --device 0 --max-concurrency 1 \
  --max-context 65536 --context-capacity auto --memory-headroom 1GiB --kv-dtype bf16 \
  --spec dflash2 --draft-tokens 7 --proposal-head full --vision --stats-interval 0ms "$@"
