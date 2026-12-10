import { useEffect, useRef, useState } from 'react'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { useAssetBlob } from './useAsset'
import { useAnno } from './AnnoContext'
import { useAnnotateDrag } from './useAnnotateDrag'
import HighlightOverlay from './HighlightOverlay'
import type { PDFDocumentProxy } from 'pdfjs-dist'

type Props = { assetRef: string; deep?: boolean; pinId: string }

/** 单页渲染宽度（背板像素），CSS 再拉伸到格子宽度 */
const RENDER_W = { thumb: 460, deep: 900 }

/**
 * pdf.js 的 render() 不能并发跑在同一批画布上：多个页面同时渲染会互相串页。
 * 串行排队，代价可以忽略（本来也只有进视口的页才画）。
 */
let renderChain: Promise<unknown> = Promise.resolve()
function enqueueRender<T>(fn: () => Promise<T>): Promise<T> {
  const run = renderChain.then(fn, fn)
  renderChain = run.catch(() => undefined)
  return run
}

/** 一页：进视口才真正画，之前只占位，保证滚动条高度是对的 */
function PdfPage({
  doc,
  n,
  aspect,
  width,
  pinId,
}: {
  doc: PDFDocumentProxy
  n: number
  aspect: number
  width: number
  pinId: string
}) {
  const slotRef = useRef<HTMLDivElement | null>(null)
  const [visible, setVisible] = useState(false)
  const [done, setDone] = useState(false)
  const anno = useAnno()

  const mine = anno ? anno.list.filter((a) => a.pinId === pinId && a.page === n) : []

  useAnnotateDrag(slotRef, !!anno?.enabled, (rects) => {
    if (anno) anno.add(pinId, { page: n, rects, color: anno.color })
  })

  useEffect(() => {
    const el = slotRef.current
    if (!el) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true)
          io.disconnect()
        }
      },
      { rootMargin: '900px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    const host = slotRef.current
    if (!host) return
    let cancelled = false
    void (async () => {
      try {
        const page = await doc.getPage(n)
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const vp = page.getViewport({ scale: (width / base.width) * dpr })
        let canvas = host.querySelector('canvas')
        if (!canvas) {
          canvas = document.createElement('canvas')
          canvas.className = 'pdf-page'
          host.appendChild(canvas)
        }
        canvas.width = Math.round(vp.width)
        canvas.height = Math.round(vp.height)
        const ctx = canvas.getContext('2d')
        if (ctx) {
          await enqueueRender(() =>
            page.render({ canvasContext: ctx, viewport: vp } as never).promise,
          )
        }
        if (!cancelled) setDone(true)
      } catch {
        /* 单页失败不拖垮整份文档 */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [visible, doc, n, width])

  /* 文本层单独一个 effect：和 canvas 分开，免得互相清空造成"有时能选有时不能" */
  useEffect(() => {
    if (!visible) return
    const host = slotRef.current
    if (!host) return
    let cancelled = false
    void (async () => {
      try {
        const page = await doc.getPage(n)
        if (cancelled) return
        const base = page.getViewport({ scale: 1 })
        const cssVp = page.getViewport({ scale: width / base.width })
        const pdfjs = await import('pdfjs-dist')
        const TextLayer = (
          pdfjs as unknown as {
            TextLayer?: new (o: {
              textContentSource: unknown
              container: HTMLElement
              viewport: unknown
            }) => { render: () => Promise<void> }
          }
        ).TextLayer
        if (!TextLayer) return
        let layer = host.querySelector('.textLayer') as HTMLElement | null
        if (!layer) {
          layer = document.createElement('div')
          layer.className = 'textLayer'
          host.appendChild(layer)
        }
        layer.innerHTML = ''
        layer.style.setProperty('--scale-factor', String(cssVp.scale))
        layer.style.setProperty('--total-scale-factor', String(cssVp.scale))
        layer.style.width = Math.round(cssVp.width) + 'px'
        layer.style.height = Math.round(cssVp.height) + 'px'
        const tl = new TextLayer({
          textContentSource: page.streamTextContent(),
          container: layer,
          viewport: cssVp,
        })
        await tl.render()
      } catch {
        /* 没有文本层不影响看图 */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [visible, doc, n, width])

  return (
    <div
      ref={slotRef}
      className={'pdf-slot' + (done ? ' is-done' : '')}
      style={{ aspectRatio: String(aspect) }}
    >
      <span className="pdf-slot-no">{n}</span>
      <HighlightOverlay list={mine} onPick={anno?.remove} />
    </div>
  )
}

export default function PdfView({ assetRef, deep, pinId }: Props) {
  const blob = useAssetBlob(assetRef)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [numPages, setNumPages] = useState(0)
  const [aspect, setAspect] = useState(0.7071)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const thumbRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!blob) return
    let cancelled = false
    setBusy(true)
    setError(null)
    setDoc(null)
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist')
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
        const data = await blob.arrayBuffer()
        const d = await pdfjs.getDocument({ data }).promise
        if (cancelled) return
        const first = await d.getPage(1)
        const vp = first.getViewport({ scale: 1 })
        setAspect(vp.width / vp.height)
        setNumPages(d.numPages)
        setDoc(d)
        setBusy(false)
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err))
          setBusy(false)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [blob])

  /* 缩略卡：只画第一页 */
  useEffect(() => {
    if (deep || !doc || !thumbRef.current) return
    const host = thumbRef.current
    let cancelled = false
    void (async () => {
      const page = await doc.getPage(1)
      if (cancelled) return
      const base = page.getViewport({ scale: 1 })
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const vp = page.getViewport({ scale: (RENDER_W.thumb / base.width) * dpr })
      host.innerHTML = ''
      const canvas = document.createElement('canvas')
      canvas.className = 'pdf-page'
      canvas.width = Math.round(vp.width)
      canvas.height = Math.round(vp.height)
      host.appendChild(canvas)
      const ctx = canvas.getContext('2d')
      if (ctx)
        await enqueueRender(() =>
          page.render({ canvasContext: ctx, viewport: vp } as never).promise,
        )
    })()
    return () => {
      cancelled = true
    }
  }, [deep, doc])

  if (error) return <div className="pdf-note is-error">PDF 渲染失败：{error}</div>
  if (busy || !doc) return <div className="pdf-note">正在渲染 PDF…</div>

  if (!deep) {
    return (
      <div className="pdf-live" key="thumb">
        <div ref={thumbRef} className="pdf-pages" />
      </div>
    )
  }

  const landscape = aspect >= 1
  return (
    <div className={'pdf-live is-deep' + (landscape ? ' is-1up' : ' is-2up')}>
      {/* key 必须和缩略态不同：否则 React 复用同一个 div，
          缩略态追加的 canvas 会残留下来，占掉网格第一格 */}
      <div className="pdf-pages" key="deep">
        {Array.from({ length: numPages }, (_, i) => (
          <PdfPage
            key={i}
            doc={doc}
            n={i + 1}
            aspect={aspect}
            pinId={pinId}
            width={landscape ? RENDER_W.deep * 1.2 : RENDER_W.deep}
          />
        ))}
      </div>
      <div className="pdf-note">共 {numPages} 页 · 滚到哪渲染到哪</div>
    </div>
  )
}
