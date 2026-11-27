#!/usr/bin/env bash
# 停止后端
set -uo pipefail
cd "$(dirname "$0")"

if [ -f .server.pid ]; then
  kill "$(cat .server.pid)" 2>/dev/null || true
  rm -f .server.pid
fi

PIDS="$(lsof -ti:3000 2>/dev/null || true)"
if [ -n "$PIDS" ]; then
  echo "$PIDS" | xargs kill 2>/dev/null || true
fi

echo "已停止（如果本来就没运行，忽略即可）"
