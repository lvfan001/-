#!/usr/bin/env bash
# 启动后端（关掉终端也不会停）
set -euo pipefail
cd "$(dirname "$0")"

if curl -sf -m 2 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
  echo "✅ 服务已经在运行：http://127.0.0.1:3000"
  exit 0
fi

nohup npm run serve > server.log 2>&1 &
echo $! > .server.pid
sleep 3

if curl -sf -m 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
  echo "✅ 已启动，PID $(cat .server.pid)"
  echo "   日志：$(pwd)/server.log"
  echo "   现在可以关闭终端"
else
  echo "❌ 启动失败，看日志：$(pwd)/server.log"
  tail -20 server.log
  exit 1
fi
