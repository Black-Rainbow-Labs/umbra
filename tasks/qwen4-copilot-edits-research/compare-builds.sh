#!/usr/bin/env bash
# task-3295: for each Qwen4 .ninfer build named on the command line, serve it on gpu:0 port 8181 (the gateway on
# 8089 already forwards there), run the Co-Pilot edit test with thinking off and at low effort, 3 reps each,
# then stop that server. Results go to results/<label>-off.json and results/<label>-low.json.
# usage: compare-builds.sh qwen4-ui-agent-v4 qwen4-ui-agent-v1   (Git Bash on Windows)
export MSYS_NO_PATHCONV=1
D="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || dirname "$0")"
WD="$(wsl -d Ubuntu wslpath -a "$D")"
for L in "$@"; do
  echo "[$(date -u +%H:%M:%S)] $L serve"
  wsl -d Ubuntu bash $WD/serve-gpu0.sh $L > $D/serve-$L.log 2>&1 &
  for i in $(seq 1 120); do
    grep -q "listening on" $D/serve-$L.log && break
    grep -qiE "error|terminate|abort" $D/serve-$L.log && { echo "SERVE FAILED $L"; tail -5 $D/serve-$L.log; exit 1; }
    sleep 5
  done
  node $D/edit-test.cjs --url http://localhost:8089 --label $L-off --think off --reps 3 2>&1 | tail -1
  node $D/edit-test.cjs --url http://localhost:8089 --label $L-low --think on --reps 3 2>&1 | tail -1
  pid=$(wsl -d Ubuntu pgrep -f "ninfer-models/qwen4/$L.ninfer .*--port 8181")
  echo "[$(date -u +%H:%M:%S)] $L stop pid $pid"
  [ -n "$pid" ] && wsl -d Ubuntu kill $pid
  sleep 8
done
echo DONE
