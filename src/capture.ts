import type { Evidence } from './types'
import { idbRef, putAsset, sha256Hex } from './assets'

export interface CapturePayload {
  html?: string
  url?: string
  title?: string
  capturedAt?: string
}

/** 单个页面的 HTML 上限：超过就只留正文摘录，避免把 localStorage 撑爆 */
export const MAX_HTML = 620_000

export function hashOf(s: string): string {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

/** 从 HTML 里抓一段可读的正文，用于「只存摘录」的降级情形 */
export function textOf(html: string): string {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    doc.querySelectorAll('script,style,noscript').forEach((n) => n.remove())
    return (doc.body?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 4000)
  } catch {
    return ''
  }
}

/** 让抓到的那份 HTML 能加载原始站点的样式与图片 */
export function withBase(html: string, url?: string): string {
  if (!url) return html
  const base = `<base href="${url.replace(/"/g, '&quot;')}">`
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head([^>]*)>/i, `<head$1>${base}`)
  }
  return base + html
}

/** 生成书签小工具：在任意页面点一下，把当前页送到 Spin */
export function buildBookmarklet(origin: string): string {
  const code = `(function(){
var w=window.open(${JSON.stringify(origin)},'spin');
if(!w){alert('请允许弹出窗口，再点一次');return}
function pack(){
  var d=document.documentElement.cloneNode(true);
  var kill=d.querySelectorAll('script,noscript,iframe');
  for(var i=0;i<kill.length;i++){kill[i].parentNode.removeChild(kill[i])}
  return '<!doctype html>'+d.outerHTML;
}
var iv=setInterval(function(){try{w.postMessage({type:'spin:hello'},'*')}catch(e){}},250);
addEventListener('message',function(e){
  if(e.data&&e.data.type==='spin:ready'){
    clearInterval(iv);
    try{
      w.postMessage({type:'spin:capture',payload:{html:pack(),url:location.href,title:document.title,capturedAt:new Date().toISOString()}},'*');
      w.focus();
    }catch(err){alert('抓取失败：'+err.message)}
  }
});
})();`
  return 'javascript:' + encodeURIComponent(code)
}

/** 把抓取结果变成一条证据 */
export async function evidenceFromCapture(
  p: CapturePayload,
  id: string,
): Promise<Evidence | null> {
  const url = (p.url ?? '').trim()
  if (!url) return null
  const raw = p.html ?? ''
  const keep = raw.length > 0 && raw.length <= MAX_HTML
  const title = (p.title ?? '').trim() || domainOf(url) || url
  const capturedAt = p.capturedAt ?? new Date().toISOString()
  const ev: Evidence = {
    id,
    kind: 'web',
    asset: {
      ref: `capture/${id}`,
      mime: 'text/html',
      bytes: raw.length,
      hash: hashOf(url + raw.length),
    },
    source: {
      title,
      url,
      domain: domainOf(url),
      origin: domainOf(url) || '网页',
      publishedAt: capturedAt.slice(0, 10),
      capturedAt: capturedAt.slice(0, 19).replace('T', ' '),
      capturedBy: 'bookmarklet',
      fidelity: keep ? 'L2' : 'L1',
    },
    extracted: {
      text: keep ? textOf(raw).slice(0, 600) : textOf(raw),
    },
    createdAt: capturedAt,
    /* 以前只存 12000 字，长文的后半截直接丢了，
       追问时模型看不到就说「材料没写」。存全，截断交给检索层。 */
    captured: { text: textOf(raw).slice(0, 60000) },
  }
  if (keep) {
    /* HTML 进 IndexedDB，快照里只留一个指针 */
    const hash = await sha256Hex(raw)
    await putAsset(hash, new Blob([raw], { type: 'text/html' }))
    ev.captured = { ref: idbRef(hash), text: ev.captured?.text }
  }
  return ev
}

/** 老数据迁移：把快照里内联的 captured.html 挪进 IndexedDB */
export async function migrateInlineCaptures(
  list: Evidence[],
): Promise<{ list: Evidence[]; changed: number }> {
  const targets = list.filter((e) => e.captured?.html)
  if (!targets.length) return { list, changed: 0 }
  const next = [...list]
  for (const e of targets) {
    const html = e.captured?.html ?? ''
    const hash = await sha256Hex(html)
    await putAsset(hash, new Blob([html], { type: 'text/html' }))
    const i = next.findIndex((x) => x.id === e.id)
    if (i >= 0) {
      next[i] = { ...e, captured: { ref: idbRef(hash), text: e.captured?.text } }
    }
  }
  return { list: next, changed: targets.length }
}
