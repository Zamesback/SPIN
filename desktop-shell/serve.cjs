const path = require('node:path')
const fs = require('node:fs')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
}

/** app://spin/... → dist 里的文件。找不到就回 index.html（前端路由） */
function makeServe(distDir) {
  const DIST = path.resolve(distDir)
  return function serve(request) {
    let p
    try {
      p = decodeURIComponent(new URL(request.url).pathname)
    } catch {
      return new Response('bad request', { status: 400 })
    }
    if (p === '/' || p === '') p = '/index.html'
    const file = path.resolve(path.join(DIST, p))
    if (!file.startsWith(DIST + path.sep) && file !== DIST) {
      return new Response('forbidden', { status: 403 })
    }
    try {
      const buf = fs.readFileSync(file)
      return new Response(buf, {
        headers: {
          'content-type': MIME[path.extname(file)] || 'application/octet-stream',
        },
      })
    } catch {
      try {
        const html = fs.readFileSync(path.join(DIST, 'index.html'))
        return new Response(html, { headers: { 'content-type': MIME['.html'] } })
      } catch {
        return new Response('not found', { status: 404 })
      }
    }
  }
}

module.exports = { makeServe }
