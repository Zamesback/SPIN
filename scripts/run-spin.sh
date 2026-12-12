#!/bin/bash
# Spin 的实际启动逻辑（可单独在终端里跑：./scripts/run-spin.sh）
DIR="/Users/zames/Desktop/Project/Spin"
PORT=5183
cd "$DIR" || exit 1

if curl -s -o /dev/null --max-time 2 "http://localhost:$PORT/"; then
  echo "Spin 已在运行 → http://localhost:$PORT"
  open "http://localhost:$PORT"
  exit 0
fi

if [ ! -d node_modules ]; then
  echo "第一次运行，安装依赖…"
  pnpm install || { echo "依赖安装失败"; exit 1; }
fi

echo "启动 Spin…"
node ./node_modules/vite/bin/vite.js --port "$PORT" &
VITE_PID=$!

for _ in $(seq 1 40); do
  if curl -s -o /dev/null --max-time 1 "http://localhost:$PORT/"; then
    echo "就绪 → http://localhost:$PORT"
    open "http://localhost:$PORT"
    break
  fi
  sleep 0.5
done

echo ""
echo "=========================================="
echo " Spin 运行中。关掉这个窗口 = 停止。"
echo "=========================================="
wait $VITE_PID
