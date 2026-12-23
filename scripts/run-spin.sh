#!/bin/bash
# Spin 的实际启动逻辑（可单独在终端里跑：./scripts/run-spin.sh）
# 2026-12-23：从桌面图标（Terminal）启动时，PATH 里没有 node——
# DSH 用的 node 装在 ~/.local/node24，没写进 shell 配置。
# 所以这里自己把 node 找出来，找不到就明确报错，不再假报"运行中"。
DIR="/Users/zames/Desktop/Project/Spin"
PORT=5183
LOG="/tmp/spin-launch.log"
cd "$DIR" || { echo "进不去目录：$DIR"; exit 1; }

exec > >(tee "$LOG") 2>&1
echo "===== Spin 启动 $(date '+%Y-%m-%d %H:%M:%S') ====="
echo "PATH=$PATH"

# 1) 找 node
NODE="$(command -v node 2>/dev/null)"
for cand in "$HOME/.local/node24/bin/node" "/usr/local/bin/node" "/opt/homebrew/bin/node"; do
  [ -z "$NODE" ] && [ -x "$cand" ] && NODE="$cand"
done
if [ -z "$NODE" ]; then
  echo "❌ 找不到 node，无法启动。"
  echo "   请安装 Node 18+，或检查 ~/.local/node24/bin/node 是否存在。"
  exit 1
fi
echo "node → $NODE ($("$NODE" -v))"
# 让 pnpm / corepack 也用同一个 node
export PATH="$(dirname "$NODE"):$PATH"

# 2) 已经在跑就直接开浏览器
if curl -s -o /dev/null --max-time 2 "http://localhost:$PORT/"; then
  echo "Spin 已在运行 → http://localhost:$PORT"
  open "http://localhost:$PORT"
  exit 0
fi

# 3) 依赖
if [ ! -d node_modules ]; then
  echo "第一次运行，安装依赖…"
  if [ -x "$(dirname "$NODE")/pnpm" ]; then
    "$(dirname "$NODE")/pnpm" install || { echo "依赖安装失败"; exit 1; }
  else
    echo "❌ 找不到 pnpm，无法安装依赖"
    exit 1
  fi
fi

echo "启动 Spin…"
"$NODE" ./node_modules/vite/bin/vite.js --port "$PORT" &
VITE_PID=$!

# 4) 等真正就绪（最多 30 秒）
READY=0
for _ in $(seq 1 60); do
  if ! kill -0 "$VITE_PID" 2>/dev/null; then
    echo "❌ vite 进程已退出，启动失败（看上面的报错）"
    exit 1
  fi
  if curl -s -o /dev/null --max-time 1 "http://localhost:$PORT/"; then
    READY=1
    break
  fi
  sleep 0.5
done

if [ "$READY" != "1" ]; then
  echo "❌ 30 秒内没起来，启动失败（看上面的报错）"
  kill "$VITE_PID" 2>/dev/null
  exit 1
fi

echo "就绪 → http://localhost:$PORT"
open "http://localhost:$PORT" || echo "（自动开浏览器失败，请手动打开上面的地址）"
echo ""
echo "=========================================="
echo " Spin 运行中。关掉这个窗口 = 停止。"
echo "=========================================="
wait $VITE_PID
