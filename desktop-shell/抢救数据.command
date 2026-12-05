#!/bin/bash
# 临时把桌面壳装回来，只为了导出 .spinwork 备份。
# 导出完把 .app 删掉即可，web 版继续用。
set -e
cd "$(dirname "$0")/.."
echo "1/4 装回 Electron（约 30 秒）…"
pnpm add -D electron @electron/packager >/dev/null 2>&1
printf 'allowBuilds:\n  esbuild: true\n  electron: true\n' > pnpm-workspace.yaml
echo "2/4 下载 Electron 运行时…"
mkdir -p .cache/electron
electron_config_cache="$PWD/.cache/electron" node node_modules/electron/install.js
echo "3/4 打包…"
rm -rf electron && mkdir -p electron
cp desktop-shell/main.cjs desktop-shell/preload.cjs desktop-shell/serve.cjs desktop-shell/icon.icns electron/
cp desktop-shell/package-app.mjs scripts/package-app.mjs
node scripts/package-app.mjs >/dev/null
echo "4/4 打开应用 —— 在「文件 ▾ → 备份整个工作区」导出 .spinwork"
open release/Spin-darwin-arm64/Spin.app
echo
echo "导出完成后，回来运行： desh 不需要；直接删掉 release/ 即可"
read -n 1 -s -r -p "按任意键关闭…"
