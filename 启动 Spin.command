#!/bin/bash
# 双击我就能启动 Spin（自动开浏览器）
# 关掉这个终端窗口 = 关掉 Spin
cd "$(dirname "$0")" || exit 1

PORT=5183

# 已经在跑了就直接打开
if curl -s -o /dev/null --max-time 2 "http://localhost:$PORT/"; then
  echo "Spin 已经在运行 → http://localhost:$PORT"
  open "http://localhost:$PORT"
  exit 0
fi

if [ ! -d node_modules ]; then
  echo "第一次运行，正在安装依赖（可能要几分钟）…"
  pnpm install || { echo "安装失败"; read -r; exit 1; }
fi

echo "正在启动 Spin…"
./node_modules/.bin/vite --port $PORT &
VITE_PID=$!

# 等它起来再开浏览器
for i in $(seq 1 30); do
  if curl -s -o /dev/null --max-time 1 "http://localhost:$PORT/"; then
    echo "就绪 → http://localhost:$PORT"
    open "http://localhost:$PORT"
    break
  fi
  sleep 0.5
done

echo ""
echo "=========================================="
echo " Spin 正在运行。关掉这个窗口就会停止。"
echo " 如果浏览器没自动打开，手动访问："
echo "   http://localhost:$PORT"
echo "=========================================="

# 等 vite 退出
wait $VITE_PID
