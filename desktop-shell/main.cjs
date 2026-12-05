const { app, BrowserWindow, protocol, shell, ipcMain } = require('electron')
const path = require('node:path')
const { makeServe } = require('./serve.cjs')

/**
 * 独立程序外壳。
 *
 * 页面用自定义协议 app://spin 提供，而不是 file:// —— 这样：
 * ├─ 是一个稳定的「标准源」，IndexedDB / crypto.subtle 都能正常用
 * └─ 换版本、换机器，数据仍然落在同一个源里
 */
const DIST = path.join(__dirname, 'dist')
const SCHEME = 'app'

protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
])

/**
 * 抓网页，两条路：
 *   1. 直接 fetch —— 快，适合静态站
 *   2. 隐藏窗口真实加载 —— 慢约 2 秒，但过得了「拒绝爬虫」和「前端渲染」
 * 先试 1，正文不够再走 2。
 */
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function plainText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function titleOf(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  return (m ? m[1] : '').replace(/\s+/g, ' ').trim().slice(0, 200)
}

async function fetchRaw(url) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 15000)
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        'user-agent': UA,
        accept: 'text/html,application/xhtml+xml',
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    })
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` }
    return { ok: true, html: await res.text(), url: res.url || url }
  } catch (err) {
    return { ok: false, error: err?.message || '请求失败' }
  } finally {
    clearTimeout(timer)
  }
}

/** 用隐藏窗口真加载一次，拿渲染后的 DOM */
async function renderWithBrowser(url) {
  let w
  try {
    w = new BrowserWindow({
      show: false,
      width: 1440,
      height: 960,
      webPreferences: {
        offscreen: false,
        javascript: true,
        images: false,
        contextIsolation: true,
        nodeIntegration: false,
        userAgent: UA,
      },
    })
    await w.loadURL(url)
    /* 等一会儿让前端把内容渲染出来 */
    await new Promise((r) => setTimeout(r, 1800))
    const html = await w.webContents.executeJavaScript(
      'document.documentElement.outerHTML',
    )
    const title = w.webContents.getTitle()
    const finalUrl = w.webContents.getURL()
    return { ok: true, html, title, url: finalUrl, rendered: true }
  } catch (err) {
    return { ok: false, error: err?.message || '渲染失败' }
  } finally {
    if (w && !w.isDestroyed()) w.destroy()
  }
}

async function grabPage(url) {
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: '只支持 http / https' }

  let page = await fetchRaw(url)
  let why = page.ok ? '' : page.error
  if (page.ok && page.html && plainText(page.html).length >= 240) {
    return {
      ok: true,
      html: page.html,
      title: titleOf(page.html),
      url: page.url,
      mode: 'fetch',
    }
  }

  /* 第二路：真浏览器 */
  const rendered = await renderWithBrowser(url)
  if (rendered.ok && rendered.html) {
    const chars = plainText(rendered.html).length
    if (chars >= 100) {
      return {
        ok: true,
        html: rendered.html,
        title: rendered.title || titleOf(rendered.html),
        url: rendered.url,
        mode: 'browser',
      }
    }
    why = `页面渲染后仍几乎没有正文（${chars} 字），可能是登录墙`
  } else if (rendered.error) {
    why = `${why || '直连失败'} / 浏览器加载也失败：${rendered.error}`
  }

  const slim = plainText(page.html || '').length
  return {
    ok: false,
    error: why || `只抓到空壳（${slim} 字），可能是登录墙或反爬`,
  }
}

ipcMain.handle('spin:fetchPage', (_e, url) => grabPage(url))

let win = null

function createWindow() {
  win = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#0f1512',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 18 },
    title: 'Spin',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  })

  win.loadURL(`${SCHEME}://spin/index.html`)

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  win.webContents.on('did-finish-load', () => {
    console.log('[spin] loaded', app.getVersion())
  })
  win.webContents.on('did-fail-load', (_e, code, desc) => {
    console.error('[spin] load failed', code, desc)
  })
}

app.setName('Spin')

/* 测试/多实例用：把数据目录和调试端口都做成环境变量 */
if (process.env.SPIN_USER_DATA) app.setPath('userData', process.env.SPIN_USER_DATA)
if (process.env.SPIN_DEBUG_PORT) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.SPIN_DEBUG_PORT)
}

app.whenReady().then(() => {
  protocol.handle(SCHEME, makeServe(path.join(__dirname, 'dist')))
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
