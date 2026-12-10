import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

/** 服务端读页面：浏览器直接抓 URL 会被 CORS / 反爬挡住，这里由 dev server 代抓 */
function spinReader() {
  return {
    name: 'spin-reader',
    configureServer(server: {
      middlewares: {
        use: (
          path: string,
          fn: (req: { url?: string }, res: any) => void,
        ) => void
      }
    }) {
      /* 搜索：走百度 + 真实 Chromium。
         - 纯 fetch 搜必应/百度都会被反爬降级（返回"看似正常但完全无关"的结果，实测过）
         - 所以用和 /shot 同一个 Chromium，拿真实 DOM；百度给的是跳转链接，
           再把前几条跳转在浏览器里打开一次，取出真实地址
         - 浏览器实例全局复用，避免每次搜索都冷启动 */

      let searchBrowser: Promise<import('playwright-core').Browser> | null = null
      const getSearchBrowser = async () => {
        if (!searchBrowser) {
          const { homedir } = await import('node:os')
          const { join } = await import('node:path')
          const fs = await import('node:fs')
          let exe = ''
          try {
            const base = join(homedir(), 'Library/Caches/ms-playwright')
            for (const d of fs.readdirSync(base)) {
              if (!d.startsWith('chromium-')) continue
              for (const sub of [
                'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
                'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
              ]) {
                const p2 = join(base, d, sub)
                if (fs.existsSync(p2)) exe = p2
              }
            }
          } catch {
            /* ignore */
          }
          if (!exe) throw new Error('本机找不到 Chromium')
          const { chromium } = await import('playwright-core')
          searchBrowser = chromium.launch({ executablePath: exe, headless: true })
        }
        return searchBrowser
      }

      server.middlewares.use('/search', async (req, res) => {
        const send = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('content-type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(body))
        }
        let q = ''
        try {
          q = new URL(req.url ?? '', 'http://x').searchParams.get('q') ?? ''
        } catch {
          /* ignore */
        }
        if (!q.trim()) return send(400, { error: '需要 q 参数' })

        try {
          const browser = await getSearchBrowser()
          const page = await browser.newPage({
            userAgent:
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
            locale: 'zh-CN',
          })
          const raw: { title: string; url: string; snippet: string }[] = []
          try {
            await page.goto(
              'https://www.baidu.com/s?wd=' + encodeURIComponent(q.trim()),
              { waitUntil: 'domcontentloaded', timeout: 25000 },
            )
            /* 百度是 JS 渲染：等"至少 3 条结果"出现，别用固定 sleep
               （否则会拿到 title=loading 的空页，表现为"搜不到东西"） */
            await page
              .waitForFunction(
                () => document.querySelectorAll('h3 a').length >= 3,
                { timeout: 12000 },
              )
              .catch(() => {})
            await page.waitForTimeout(300)
            const items = await page.evaluate(() => {
              const out: { title: string; url: string; snippet: string }[] = []
              for (const h of Array.from(document.querySelectorAll('h3'))) {
                const a = h.querySelector('a') as HTMLAnchorElement | null
                if (!a || !a.href) continue
                const box = h.closest('.result, .c-container') as HTMLElement | null
                const sn = box?.querySelector('.c-abstract, .content-right_1THTn, p')
                out.push({
                  title: (a.textContent ?? '').trim().slice(0, 120),
                  url: a.href,
                  snippet: (sn?.textContent ?? '').trim().slice(0, 200),
                })
                if (out.length >= 8) break
              }
              return out
            })
            raw.push(...items)
          } finally {
            await page.close().catch(() => {})
          }

          /* 百度给的是跳转链接：把前 5 条在浏览器里打开，取真实地址 */
          const results = await Promise.all(
            raw.slice(0, 5).map(async (r) => {
              if (!/baidu\.com\/baidu\.php|baidu\.com\/link/.test(r.url)) return r
              const t = await browser.newPage().catch(() => null)
              if (!t) return r
              try {
                await t.goto(r.url, { waitUntil: 'domcontentloaded', timeout: 12000 })
                await t.waitForTimeout(400)
                const real = t.url()
                return /baidu\.com/.test(real) ? r : { ...r, url: real }
              } catch {
                return r
              } finally {
                await t.close().catch(() => {})
              }
            }),
          )

          let final = results.concat(raw.slice(5))
          if (final.length < 2) {
            /* 百度没给结果 → 换搜狗再试一次（实测对技术类长查询更稳） */
            const t = await browser.newPage({
              userAgent:
                'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
              locale: 'zh-CN',
            })
            try {
              await t.goto(
                'https://www.sogou.com/web?query=' +
                  encodeURIComponent(q.trim()),
                { waitUntil: 'domcontentloaded', timeout: 20000 },
              )
              await t
                .waitForFunction(
                  () => document.querySelectorAll('h3 a').length >= 3,
                  { timeout: 10000 },
                )
                .catch(() => {})
              const alt = await t.evaluate(() => {
                const out: { title: string; url: string; snippet: string }[] = []
                for (const h of Array.from(document.querySelectorAll('h3'))) {
                  const a = h.querySelector('a') as HTMLAnchorElement | null
                  if (!a) continue
                  const href = a.getAttribute('href') ?? ''
                  out.push({
                    title: (a.textContent ?? '').trim().slice(0, 120),
                    /* 搜狗的相对跳转补全成绝对地址 */
                    url: href.startsWith('/link')
                      ? 'https://www.sogou.com' + href
                      : href,
                    snippet: (h.parentElement?.textContent ?? '')
                      .replace((a.textContent ?? '').trim(), '')
                      .trim()
                      .slice(0, 200),
                  })
                  if (out.length >= 8) break
                }
                return out
              })
              if (alt.length) final = alt
            } catch {
              /* ignore */
            } finally {
              await t.close().catch(() => {})
            }
          }
          send(200, { query: q.trim(), results: final })
        } catch (err) {
          send(502, { error: (err as Error).message })
        }
      })

      /* 正文提取：Mozilla Readability 抽一遍，返回干净的 HTML。
         这是卡片默认的"阅读模式"——没有 cookie 横幅、没有广告、可被 AI 读。 */
      server.middlewares.use('/article', async (req, res) => {
        const send = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('content-type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(body))
        }
        let target = ''
        try {
          target = new URL(req.url ?? '', 'http://x').searchParams.get('url') ?? ''
        } catch {
          /* ignore */
        }
        if (!/^https?:\/\//.test(target)) return send(400, { error: '需要 http(s) 的 url' })
        try {
          const r = await fetch(target, {
            headers: {
              'user-agent':
                'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
              'accept-language': 'zh-CN,zh;q=0.9',
            },
          })
          const html = await r.text()
          const { parseHTML } = await import('linkedom')
          const { Readability } = await import('@mozilla/readability')
          const { document } = parseHTML(html)
          const art = new Readability(document as unknown as Document).parse()
          if (!art || !art.content || (art.textContent ?? '').trim().length < 300) {
            return send(200, { ok: false, reason: '这篇抽不出正文（可能需要登录或靠 JS 渲染）' })
          }
          send(200, {
            ok: true,
            title: art.title ?? '',
            byline: art.byline ?? '',
            excerpt: art.excerpt ?? '',
            siteName: art.siteName ?? '',
            length: (art.textContent ?? '').length,
            html: art.content,
            text: (art.textContent ?? '').slice(0, 40000),
          })
        } catch (err) {
          send(200, { ok: false, reason: (err as Error).message })
        }
      })

      /* 整页长截图：用本地缓存的 Chromium 截一张 fullPage PNG。
         比"把文字剥出来重排"保真得多 —— 用户看到的就是那一页的样子。 */
      server.middlewares.use('/shot', async (req, res) => {
        const fail = (code: number, msg: string) => {
          res.statusCode = code
          res.setHeader('content-type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ error: msg }))
        }
        let target = ''
        try {
          target = new URL(req.url ?? '', 'http://x').searchParams.get('url') ?? ''
        } catch {
          /* ignore */
        }
        if (!/^https?:\/\//.test(target)) return fail(400, '需要 http(s) 的 url')

        const { homedir } = await import('node:os')
        const { join } = await import('node:path')
        const fs = await import('node:fs')
        let exe = ''
        try {
          const base = join(homedir(), 'Library/Caches/ms-playwright')
          for (const d of fs.readdirSync(base)) {
            if (!d.startsWith('chromium-')) continue
            for (const sub of [
              'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
              'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
            ]) {
              const p2 = join(base, d, sub)
              if (fs.existsSync(p2)) exe = p2
            }
          }
        } catch {
          /* ignore */
        }
        if (!exe) return fail(500, '本机找不到 Chromium（需要 ms-playwright 缓存）')

        try {
          const { chromium } = await import('playwright-core')
          const browser = await chromium.launch({ executablePath: exe, headless: true })
          try {
            const page = await browser.newPage({
              viewport: { width: 1280, height: 900 },
              deviceScaleFactor: 2,
            })
            await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 25000 })
            await page.waitForTimeout(1200)

            /* 点掉常见的 cookie 同意框，再把 fixed 的横幅藏起来 ——
               否则截出来整页都是遮罩，什么都看不见 */
            await page
              .evaluate(() => {
                const texts = ['同意', '接受', '允许全部', '接受全部', 'Accept all', 'Accept', 'I agree', 'Agree']
                const cands = Array.from(
                  document.querySelectorAll('button, a, [role="button"]'),
                ) as HTMLElement[]
                for (const el of cands) {
                  const t = (el.textContent ?? '').trim()
                  if (t.length <= 12 && texts.some((x) => t.toLowerCase() === x.toLowerCase())) {
                    el.click()
                  }
                }
                const kill = [
                  '#onetrust-banner-sdk',
                  '#CybotCookiebotDialog',
                  '.cookie-banner',
                  '#cookie-banner',
                  '[id*="cookie"][class*="banner"]',
                  '[class*="cookie-consent"]',
                  '[id*="consent"]',
                ]
                for (const sel of kill) {
                  for (const el of Array.from(document.querySelectorAll(sel))) {
                    ;(el as HTMLElement).style.display = 'none'
                  }
                }
                /* 固定定位的头部/浮层会把每屏都盖住，截图时先取消固定 */
                for (const el of Array.from(document.querySelectorAll('*'))) {
                  const cs = getComputedStyle(el as Element)
                  if (cs.position === 'fixed' || cs.position === 'sticky') {
                    ;(el as HTMLElement).style.position = 'static'
                  }
                }
              })
              .catch(() => {})

            /* 滚到底触发懒加载，再回顶部 */
            await page
              .evaluate(async () => {
                const step = window.innerHeight * 0.9
                for (let y = 0; y < document.body.scrollHeight; y += step) {
                  window.scrollTo(0, y)
                  await new Promise((r) => setTimeout(r, 120))
                }
                window.scrollTo(0, 0)
              })
              .catch(() => {})
            await page.waitForTimeout(800)

            /* 真·长截图：整页一张；超过 20000px 才裁 */
            const h = await page.evaluate(() => document.body.scrollHeight)
            const png = await page.screenshot({
              fullPage: true,
              type: 'png',
              ...(h > 20000
                ? { clip: { x: 0, y: 0, width: 1280, height: 20000 } }
                : {}),
            })
            const title = await page.title().catch(() => '')
            res.statusCode = 200
            res.setHeader('content-type', 'image/png')
            res.setHeader('x-page-title', encodeURIComponent(title))
            res.end(png)
          } finally {
            await browser.close()
          }
        } catch (err) {
          fail(502, (err as Error).message)
        }
      })

      server.middlewares.use('/search', async (req, res) => {
        const send = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('content-type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(body))
        }
        let q = ''
        try {
          q = new URL(req.url ?? '', 'http://x').searchParams.get('q') ?? ''
        } catch {
          /* ignore */
        }
        if (!q.trim()) {
          send(400, { error: '需要 q 参数' })
          return
        }
        try {
          const url =
            'https://www.bing.com/search?q=' +
            encodeURIComponent(q).replace(/%20/g, '+') +
            '&mkt=zh-CN'
          const r = await fetch(url, {
            headers: {
              'user-agent':
                'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
              'accept-language': 'zh-CN,zh;q=0.9',
            },
          })
          const html = await r.text()
          const out: { title: string; url: string; snippet: string }[] = []
          const re =
            /<li class="b_algo"[\s\S]*?<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<p[^>]*>([\s\S]*?)<\/p>)?/g
          let m: RegExpExecArray | null
          while ((m = re.exec(html)) && out.length < 10) {
            const clean = (t: string) =>
              t.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim()
            if (!/^https?:/.test(m[1])) continue
            out.push({
              url: m[1],
              title: clean(m[2] ?? '').slice(0, 120),
              snippet: clean(m[3] ?? '').slice(0, 220),
            })
          }
          send(200, { query: q, results: out })
        } catch (err) {
          send(502, { error: (err as Error).message })
        }
      })

      server.middlewares.use('/read', async (req, res) => {
        const send = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('content-type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(body))
        }
        let target = ''
        try {
          target = new URL(req.url ?? '', 'http://x').searchParams.get('url') ?? ''
        } catch {
          /* ignore */
        }
        if (!/^https?:\/\//.test(target)) {
          send(400, { error: '需要 http(s) 的 url 参数' })
          return
        }
        try {
          const ctrl = new AbortController()
          const timer = setTimeout(() => ctrl.abort(), 20000)
          const r = await fetch(target, {
            signal: ctrl.signal,
            headers: {
              'user-agent':
                'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36',
              accept: 'text/html,application/xhtml+xml',
              'accept-language': 'zh-CN,zh;q=0.9',
            },
          })
          clearTimeout(timer)
          const html = await r.text()
          const title =
            /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? ''
          /* 先砍掉导航 / 页脚 / 侧栏 / 表单这些"非正文" */
          let core = html
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
            .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
            .replace(/<header[\s\S]*?<\/header>/gi, ' ')
            .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
            .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
            .replace(/<form[\s\S]*?<\/form>/gi, ' ')
            .replace(/<iframe[\s\S]*?<\/iframe>/gi, ' ')
          /* 有 article / main 就用它，正文命中率高很多 */
          const art =
            /<article[^>]*>([\s\S]*?)<\/article>/i.exec(core)?.[1] ??
            /<main[^>]*>([\s\S]*?)<\/main>/i.exec(core)?.[1] ??
            /<div[^>]+(id|class)="[^"]*(article|content|post|entry|main)[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(
              core,
            )?.[3]
          if (art && art.replace(/<[^>]+>/g, '').trim().length > 400) core = art

          /* 去脚本样式，再把标签剥掉 */
          const body = core
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
            .replace(/<[^>]+>/g, '\n')
            .replace(/&nbsp;/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
          const text = body
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l.length > 1)
            /* 一行只有几个字的多半是导航/按钮/广告，扔掉；
               但保留以句读结尾的短句，别把正文切碎 */
            .filter((l) => l.length >= 12 || /[。！？；：]$/.test(l))
            .join('\n')
            .replace(/\n{3,}/g, '\n\n')
            .slice(0, 80000)
          /* 被反爬拦下来的页面长得都差不多，别当成正文存进去 */
          const blocked =
            /access denied|captcha|verify you are (a )?human|请开启\s*javascript|需要开启.?javascript|403 forbidden|人机验证/i.test(
              title + '\n' + text.slice(0, 600),
            )
          if (blocked || r.status === 403 || r.status === 401) {
            send(200, {
              status: r.status,
              title,
              text: '',
              blocked: true,
              error: '站点拒绝了抓取（反爬 / 需要登录 / 人机验证）',
            })
            return
          }
          if (text.trim().length < 200) {
            send(200, {
              status: r.status,
              title,
              text: '',
              blocked: true,
              error: '只抓到很少的字 —— 多半是 JS 渲染的页面',
            })
            return
          }
          send(200, { status: r.status, title, text, bytes: html.length })
        } catch (err) {
          send(502, { error: (err as Error).message })
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), spinReader()],
  resolve: {
    alias: {
      '~': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5183,
    strictPort: true,
    /*
     * 中转：很多大模型端点不回 Access-Control-Allow-Origin，
     * 浏览器直连会被 CORS 拦掉（curl 却是好的，很容易误判成 prompt 有问题）。
     * 这里把 /ai-proxy 转发到真实端点，页面就成了同源请求。
     */
    proxy: {
      '/ai-proxy': {
        target: 'https://opencode.ai',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/ai-proxy/, ''),
      },
    },
  },
})
