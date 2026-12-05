const { contextBridge, ipcRenderer } = require('electron')

/**
 * 只暴露最小面。渲染层拿不到 Node，只能调这几个明确的能力。
 */
contextBridge.exposeInMainWorld('spinHost', {
  platform: process.platform,
  version: process.versions.electron,
  /** 抓网页（主进程发请求，没有 CORS） */
  fetchPage: (url) => ipcRenderer.invoke('spin:fetchPage', url),
})
