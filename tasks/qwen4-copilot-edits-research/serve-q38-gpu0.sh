#!/bin/bash
# task-3295: serve the previous daily driver, Qwen 3.8 27B with ui-agent-v9 merged, on gpu:0 port 8181 with the
# flags its Service Manager service uses (int8 KV, MTP, 3 draft tokens, vision) and a 65,536 token window.
cd ~/ninfer
CUDA_VISIBLE_DEVICES=0 exec ~/ninfer-task-2766-build/apps/ninfer-serve ~/ninfer-models/ninfer-qwen3.8-27b-coletti-v9.ninfer \
  --model-id ninfer-qwen3.8-27b-coletti-v9-gpu0 --host 0.0.0.0 --port 8181 --device 0 --max-context 65536 \
  --kv-capacity auto --max-concurrency 1 --kv-dtype int8 --spec mtp --draft-tokens 3 --lm-head-draft --vision --log-stats-interval-ms 0
