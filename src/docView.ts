import { marked } from 'marked'

/**
 * markdown / docx 都转成一页自包含 HTML，塞进 sandbox iframe 渲染。
 * 和抓来的网页走同一条路：缩小时是卡片预览，打开时是 1:1 的阅读窗口。
 */

const DOC_CSS = `
:root{color-scheme:light}
*{box-sizing:border-box}
html,body{margin:0}
body{
  background:#fdfcf8;color:#241d16;
  font-family:"Songti SC","Noto Serif SC","PingFang SC",Georgia,serif;
  font-size:17px;line-height:1.95;
  padding:56px 64px 96px;
  -webkit-font-smoothing:antialiased;
}
.wrap{max-width:720px;margin:0 auto}
h1,h2,h3,h4{line-height:1.4;margin:1.9em 0 .7em;font-weight:700}
h1{font-size:32px;margin-top:0}
h2{font-size:24px;border-bottom:1px solid rgba(0,0,0,.09);padding-bottom:.35em}
h3{font-size:19px}
p{margin:0 0 1.05em}
ul,ol{margin:0 0 1.05em;padding-left:1.5em}
li{margin:.25em 0}
blockquote{
  margin:0 0 1.2em;padding:.75em 1.1em;
  border-left:3px solid #c0392b;background:rgba(192,57,43,.05);
  color:#4a3a2c;
}
code{
  font-family:ui-monospace,"SF Mono",Menlo,monospace;font-size:.86em;
  background:rgba(0,0,0,.055);padding:.12em .4em;border-radius:3px;
}
pre{
  background:#f4efe4;border:1px solid rgba(0,0,0,.07);
  padding:14px 16px;border-radius:5px;overflow-x:auto;
}
pre code{background:none;padding:0;font-size:.85em;line-height:1.7}
hr{border:0;border-top:1px solid rgba(0,0,0,.1);margin:2em 0}
a{color:#8c3a2a;text-decoration:none;border-bottom:1px solid rgba(140,58,42,.3)}
table{border-collapse:collapse;width:100%;margin:0 0 1.2em;font-size:.94em}
th,td{border:1px solid rgba(0,0,0,.13);padding:7px 10px;text-align:left}
th{background:rgba(0,0,0,.035);font-weight:600}
img{max-width:100%;height:auto;border-radius:3px}
.doc-meta{
  font-size:12px;letter-spacing:.12em;color:#a09580;
  margin:0 0 26px;text-transform:uppercase;
}
`

/**
 * 我们自己的文档会开 allow-scripts（否则在 iframe 里拖动会卡死渲染进程），
 * 所以要先把脚本清干净 —— 决定开 allow-scripts 的前提就是「内容里没有脚本」。
 */
export function sanitizeHtml(html: string): string {
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  tpl.content
    .querySelectorAll('script,iframe,object,embed,link,base,form,meta')
    .forEach((n) => n.remove())
  tpl.content.querySelectorAll('*').forEach((el) => {
    for (const a of [...el.attributes]) {
      const name = a.name.toLowerCase()
      const val = a.value.trim().toLowerCase().replace(/\s+/g, '')
      if (name.startsWith('on')) el.removeAttribute(a.name)
      else if (
        (name === 'href' || name === 'src' || name === 'xlink:href') &&
        val.startsWith('javascript:')
      )
        el.removeAttribute(a.name)
    }
  })
  return tpl.innerHTML
}

function wrap(title: string, meta: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(
    /[<&]/g,
    (c) => (c === '<' ? '&lt;' : '&amp;'),
  )}</title><style>${DOC_CSS}</style></head><body><div class="wrap"><div class="doc-meta">${meta}</div>${body}</div></body></html>`
}

export function markdownDocument(md: string, title: string, meta: string): string {
  const html = marked.parse(md, { async: false }) as string
  return wrap(title, meta, sanitizeHtml(html))
}

export async function docxDocument(
  blob: Blob,
  title: string,
  meta: string,
): Promise<string> {
  /* mammoth 只再打开 docx 时才需要，别拖慢首屏 */
  const mammoth = (await import('mammoth')).default
  const arrayBuffer = await blob.arrayBuffer()
  const { value } = await mammoth.convertToHtml({ arrayBuffer })
  return wrap(
    title,
    meta,
    sanitizeHtml(value) || '<p>（这份文档里没有可提取的正文）</p>',
  )
}

export function plainTextDocument(
  text: string,
  title: string,
  meta: string,
): string {
  const esc = text.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))
  return wrap(title, meta, `<pre style="white-space:pre-wrap">${esc}</pre>`)
}
