# 桌面壳（暂停）

这里是从 v0.10–v0.19 做过的 Electron 外壳源码，**当前不参与构建**。

将来要在 web 版打磨好之后做 1:1 移植时，直接从这里搬回去。

## 文件

| 文件 | 作用 |
|---|---|
| `main.cjs` | 主进程：自定义协议 `app://spin`、窗口创建、网页抓取 IPC |
| `preload.cjs` | 暴露 `window.spinHost`（`fetchPage`） |
| `serve.cjs` | 静态文件服务（已单测，含路径穿越防护） |
| `package-app.mjs` | 打包脚本：构建 → 组装 → electron-packager |
| `icon.icns` | 应用图标 |

## 恢复步骤

```bash
pnpm add -D electron @electron/packager
printf 'allowBuilds:\n  esbuild: true\n  electron: true\n' > pnpm-workspace.yaml
electron_config_cache="$PWD/.cache/electron" node node_modules/electron/install.js
mkdir -p electron && cp desktop-shell/*.cjs desktop-shell/icon.icns electron/
node desktop-shell/package-app.mjs
```

## 已知未解问题

**拖卡片时黑板一起动**（仅打包版，web 版正常）。

已试过并失败的方案：
1. 把 `stopPropagation()` 提到 `onPinDown` 最前面
2. 拖拽期间禁用滚轮
3. `document` 捕获阶段上锁
4. `flush` 里拒绝写 `.world` 的 transform

推断：触摸板手势在 Electron 渲染进程里产生了浏览器没有的事件序列
（可能涉及 `pointercancel` 与系统手势接管）。下次重做时建议**先用事件日志确认实际序列**，
不要再猜。

另一条思路：如果将来加了本地服务，渲染进程的交互路径会变，这个 bug 可能自然消失。
