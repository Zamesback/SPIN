import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as RPointerEvent,
} from 'react'
import type { Evidence, Pinned } from './types'
import { KIND_COLOR } from './kindMeta'
import { readerRect } from './data'
import { hashOfRef } from './assets'
import { useAssetText, useObjectUrl } from './useAsset'
import { marked } from 'marked'
import { safeName, saveBlob } from './exportDoc'
import { addHeadingAnchors, markdownDocument, sanitizeHtml } from './docView'
import LiveFrame from './LiveFrame'
import PdfView from './PdfView'
import DocxView from './DocxView'
import { useAnno } from './AnnoContext'
import { useAnnotateDrag } from './useAnnotateDrag'
import HighlightOverlay from './HighlightOverlay'
import SummaryPane from './SummaryPane'
import type { AiSummaryData } from './ai'

function seedNum(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/**
 * 假文排：按「段落」排若干行条块，而不是均匀的条形码。
 * 成本极低，但一眼就读成「一份有段落的文件」。
 */
function Paras({
  seed,
  groups,
  minLines = 2,
}: {
  seed: string
  groups: number
  minLines?: number
}) {
  const base = seedNum(seed)
  return (
    <div className="paras">
      {Array.from({ length: groups }, (_, g) => {
        const lines = minLines + ((base >> (g * 2)) % 2)
        return (
          <div className="para" key={g}>
            {Array.from({ length: lines }, (_, i) => (
              <i
                key={i}
                style={{ width: `${56 + ((base >> (g * 3 + i)) % 44)}%` }}
              />
            ))}
          </div>
        )
      })}
    </div>
  )
}

/* ------------------------------- 各类型卡片 ------------------------------- */

function WebCard({
  e,
  deep,
  pinId,
}: {
  e: Evidence
  deep?: boolean
  pinId: string
  onReadLink?: (id: string) => void
  readingId?: string | null
  onSetView?: (id: string, mode: 'reader' | 'raw') => void
}) {
  void pinId
  const [zoom, setZoom] = useState(1)
  const isHtmlFile =
    e.file?.label === 'HTML' ||
    e.asset.mime === 'text/html' ||
    e.source.origin === '本地网页'
  /* 老记录（修复前导入）没有 captured.html，但原件还在 IndexedDB 里 —— 现读 */
  const assetText = useAssetText(isHtmlFile ? e.asset.ref : undefined)
  const localHtml = (
    (e.captured?.html ?? '').trim() ||
    (isHtmlFile ? (assetText ?? '').trim() : '')
  )
  const summary =
    e.aiSummary?.summary?.trim() ||
    e.aiCard?.trim() ||
    e.extracted?.quote?.trim() ||
    ''
  /* 导入进来的本地 HTML：直接渲染原页面（保留它自己的样式） */
  if (localHtml.length > 80) {
    return (
      <div className={'sheet sheet--web sheet--live' + (deep ? ' is-focus' : '')}>
        {/* 本地 HTML **不做脚本消毒**：很多"网页另存为"的文件靠 JS 才显示内容，
            消毒掉就只剩白纸。iframe 是 sandbox="allow-scripts"（不透明源），
            它拿不到我们页面的任何东西，安全边界还在。 */}
        <LiveFrame
          doc={localHtml}
          title={e.source.title}
          pinId={pinId}
          zoom={zoom}
        />
        <div className="sheet-foot">
          <span>{e.source.publishedAt}</span>
          <span className="fid">HTML · 本地文件</span>
          {deep && (
            <span className="doc-zoom">
              <button
                onPointerDown={(ev) => ev.stopPropagation()}
                onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)))}
              >
                −
              </button>
              <b>{Math.round(zoom * 100)}%</b>
              <button
                onPointerDown={(ev) => ev.stopPropagation()}
                onClick={() => setZoom((z) => Math.min(2.4, +(z + 0.1).toFixed(2)))}
              >
                ＋
              </button>
            </span>
          )}
        </div>
      </div>
    )
  }
  const points = e.aiSummary?.points ?? []

  /* 网页就一张"摘要卡"：标题 + 一页摘要 + 原网址。
     核心内容靠文件（PDF/Word/Markdown），网页只做线索。 */
  return (
    <div className={'sheet sheet--web sheet--link' + (deep ? ' is-focus' : '')}>
      <div className="chrome">
        <span className="cdot" />
        <span className="cdot" />
        <span className="cdot" />
        <span className="curl">{e.source.domain}</span>
      </div>
      <div className="link-body">
        <div className="link-glyph">🔗</div>
        <div className="link-url">{e.source.url}</div>
        {summary ? (
          <p className="link-summary">{summary}</p>
        ) : !e.source.url ? (
          /* 既没有网址、也没抓到内容：数据本身是空的，重导一次就好 */
          <p className="link-tip">
            这一条**没有存到内容**（导入时可能还不支持这种格式）。
            <br />
            把这个文件重新拖进来一次即可。
          </p>
        ) : (
          <p className="link-tip">
            还没有摘要。点「AI 概述」给它写一句，
            <br />
            或者直接去原文看。
          </p>
        )}
        {points.length > 0 && (
          <ul className="link-points">
            {points.slice(0, 4).map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        )}
        <div className="link-acts">
          {e.source.url && (
            <a
              className="link-open"
              href={e.source.url}
              target="_blank"
              rel="noreferrer"
              onPointerDown={(ev) => ev.stopPropagation()}
            >
              在浏览器里打开
            </a>
          )}
        </div>
      </div>
    </div>
  )
}

function PdfCard({ e, deep, pinId }: { e: Evidence; deep?: boolean; pinId: string }) {
  const pages = e.extracted?.pages ?? 1
  if (hashOfRef(e.asset.ref)) {
    return (
      <div className={'sheet sheet--pdf sheet--live' + (deep ? ' is-focus' : '')}>
        <div className="pdf-band" />
        <PdfView assetRef={e.asset.ref} deep={deep} pinId={pinId} />
        <div className="sheet-foot">
          <span>{e.source.publishedAt}</span>
          <span className="fid">
            PDF · {Math.round((e.file?.size ?? e.asset.bytes) / 1024)} KB
          </span>
        </div>
      </div>
    )
  }
  return (
    <div className={'sheet sheet--pdf' + (deep ? ' is-focus' : '')}>
      <div className="pdf-band" />
      <div className="pdf-body">
        <div className="pdf-kicker">{e.source.origin ?? 'PDF'}</div>
        <h3 className="dtitle">{e.source.title}</h3>
        <CardAiLine e={e} deep={deep} />
        <Paras seed={e.id} groups={deep ? 6 : 3} />
        <div className="pdf-anchor">
          <Paras seed={e.id + 'a'} groups={deep ? 3 : 2} minLines={1} />
        </div>
        <CardAiLine e={e} deep={deep} />
        <Paras seed={e.id + 'b'} groups={deep ? 8 : 3} minLines={3} />
      </div>
      <div className="sheet-foot">
        {deep ? (
          <span className="page-nav">
            <b>‹</b> p.1 / {pages} <b>›</b>
          </span>
        ) : (
          <span>p.1 / {pages}</span>
        )}
        <span className="fid">PDF</span>
      </div>
      {deep && <div className="scroll-tip">⇕ 可在页内滚动 / 翻页</div>}
    </div>
  )
}

function DocCard({
  e,
  deep,
  pinId,
  onSaveDoc,
  onSaveDocHtml,
}: {
  e: Evidence
  deep?: boolean
  pinId: string
  onSaveDoc?: (id: string, text: string) => void
  onSaveDocHtml?: (id: string, html: string) => void
}) {
  const isMail = e.kind === 'office'
  const local = hashOfRef(e.asset.ref)

  /* markdown：有正文就渲染。**不要**要求 local ——
     Obsidian 导入的笔记没有文件引用（正文直接存在数据里），
     以前这条判断把它们挡在门外，卡片就是空的。 */
  if (e.kind === 'markdown') {
    return (
      <MarkdownCard
        e={e}
        deep={deep}
        pinId={pinId}
        onSave={onSaveDoc}
      />
    )
  }
  /* 真的 docx / pptx —— 封面式排版，不要一上来就糊一屏密密麻麻的字 */
  if (local && e.kind === 'office') {
    const text = (e.extracted?.text ?? '').trim()
    const label = e.file?.label ?? 'DOCX'
    const pages = (text.match(/【第 \d+ 页】/g) ?? []).length
    const kb = Math.max(1, Math.round((e.file?.size ?? e.asset.bytes) / 1024))
    const blurb =
      e.aiCard?.trim() ||
      e.extracted?.quote?.trim() ||
      (text ? text.replace(/【第 \d+ 页】/g, '').trim().slice(0, 90) : '')
    return (
      <div className={'sheet sheet--md sheet--live' + (deep ? ' is-focus' : '')}>
        <div className={'fc' + (deep ? ' is-deep' : '')}>
          <div className="fc-kind">{label}</div>
          <h3 className="fc-title">{e.source.title}</h3>
          {blurb && <p className="fc-blurb">{blurb}</p>}
          <div className="fc-meta">
            <span>{e.source.publishedAt}</span>
            <span>·</span>
            <span>{kb} KB</span>
            {pages > 0 && (
              <>
                <span>·</span>
                <span>{pages} 页</span>
              </>
            )}
            {text && (
              <>
                <span>·</span>
                <span>{text.length.toLocaleString()} 字</span>
              </>
            )}
          </div>
        </div>

        {/* 打开后才排正文：docx 用原始版式渲染；pptx/其它退回纯文本 */}
        {deep && (
          <div className="office-live">
            {label === 'PPTX' ? (
              <div className="doc-body doc-body--live">
                <pre className="office-text">{text}</pre>
              </div>
            ) : (
              <DocxView e={e} deep={deep} onSaveHtml={onSaveDocHtml} />
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      className={
        'sheet ' +
        (isMail ? 'sheet--mail' : 'sheet--md') +
        (deep ? ' is-focus' : '')
      }
    >
      <div className="doc-body">
        <div className="doc-kicker">{isMail ? 'MSG · 邮件导出' : 'MD · 笔记'}</div>
        <h3 className="dtitle">{e.source.title}</h3>
        {isMail ? (
          <div className="mail-head">
            <div>
              <b>发件人</b> 财务部 王某
            </div>
            <div>
              <b>主题</b> 关于苏州采购合同的价格口径
            </div>
          </div>
        ) : null}
        {e.extracted?.quote && (
          <blockquote className="q">{e.extracted.quote}</blockquote>
        )}
        <Paras seed={e.id} groups={isMail ? (deep ? 10 : 4) : deep ? 12 : 5} minLines={3} />
      </div>
      <div className="sheet-foot">
        <span>{e.source.publishedAt}</span>
        <span className="fid">{isMail ? 'DOCX' : 'MD'}</span>
      </div>
      {deep && <div className="scroll-tip">⇕ 可在框内滚动</div>}
    </div>
  )
}


/** 点锚点：在当前卡片里滚过去（不要跳顶层窗口） */
function handleAnchorClick(ev: React.MouseEvent<HTMLElement>): boolean {
  const a = (ev.target as HTMLElement).closest('a')
  const href = a?.getAttribute('href') ?? ''
  if (!href.startsWith('#')) return false
  ev.preventDefault()
  ev.stopPropagation()
  const id = href.slice(1)
  if (!id) return true
  const host = ev.currentTarget
  const target =
    host.querySelector(`[id="${CSS.escape(id)}"]`) ??
    host.querySelector(`[name="${CSS.escape(id)}"]`)
  target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  return true
}

function MarkdownCard({
  e,
  deep,
  pinId,
  onSave,
}: {
  e: Evidence
  deep?: boolean
  pinId: string
  onSave?: (id: string, text: string) => void
}) {
  const [zoom, setZoom] = useState(1)
  /** 当前正在就地编辑的段落序号（null = 全都在渲染状态） */
  const [editIdx, setEditIdx] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const blockRef = useRef<HTMLTextAreaElement | null>(null)
  const source = e.extracted?.text ?? ''

  /* 按空行切段：每段单独渲染，点哪段就地把那一段变成输入框。
     合并回去时用同一组分隔符，保证不破坏原文。 */
  const chunks = useMemo(() => source.split(/(\n[ \t]*\n+)/), [source])
  /** 末尾正在新写的一段（与 chunks 无关，避免下标不同步） */
  const [appending, setAppending] = useState(false)
  /* 没有本地文件引用（Obsidian 导入 / 纯文本证据）：直接排 HTML。
     LiveFrame 是给"有文件"的场合用的，喂它空引用只会得到一张白纸。 */
  const inline = !hashOfRef(e.asset.ref)
  const doc = useMemo(
    () =>
      markdownDocument(
        e.extracted?.text ?? '',
        e.source.title,
        e.source.origin === 'Obsidian' ? 'OBSIDIAN' : 'MARKDOWN · 本地文件',
      ),
    [e.extracted?.text, e.source.title],
  )
  const commitChunk = (i: number, text: string) => {
    const next = chunks.slice()
    next[i] = text
    onSave?.(e.id, next.join(''))
    setEditIdx(null)
  }

  /* 点卡片外面时要先提交再失焦：否则卡片被卸载，blur 根本不触发，改的内容会丢 */
  useEffect(() => {
    if (editIdx === null) return
    const el = blockRef.current
    const onDown = (ev: PointerEvent) => {
      const t = ev.target as Node | null
      if (el && t && el.contains(t)) return
      const next = chunks.slice()
      next[editIdx] = el?.value ?? draft
      onSave?.(e.id, next.join(''))
      setEditIdx(null)
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [editIdx, draft, chunks, onSave, e.id])

  useEffect(() => {
    if (editIdx === null) return
    const el = blockRef.current
    if (!el) return
    /* 等一帧再量：刚挂载时 scrollHeight 还是 0 */
    const fit = () => {
      el.style.height = 'auto'
      el.style.height = Math.max(el.scrollHeight, 34) + 'px'
    }
    fit()
    requestAnimationFrame(fit)
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [editIdx])

  return (
    <div className={'sheet sheet--md sheet--live' + (deep ? ' is-focus' : '')}>
      {inline ? (
        <div
          className="doc-body doc-body--live"
          onPointerDown={(ev) => {
            if (deep) ev.stopPropagation()
          }}
          onClick={(ev) => {
            if (!deep) return
            const t = ev.target as HTMLElement
            /* 只有点"空白"才续写：点到具体段落交给段落自己的逻辑 */
            if (!(t.classList.contains('doc-body') || t.classList.contains('md-blocks'))) return
            setDraft('')
            setEditIdx(null)
            setAppending(true)
          }}
        >
          {!source.trim() && (
            <p className="md-empty">空白笔记 —— 点这里开始写</p>
          )}
          <div
            className="read-md md-inline md-blocks"
            style={{ fontSize: 12.5 * zoom }}
            onPointerDown={(ev) => {
              if (deep) ev.stopPropagation()
            }}
            /* 点没有块的地方 = 想在末尾继续写 */
            onClick={(ev) => {
              if (!deep) return
              if (!(ev.target as HTMLElement).classList.contains('md-blocks')) return
              setDraft('')
              setEditIdx(null)
              setAppending(true)
            }}
          >
            {chunks.map((c, i) => {
              if (editIdx === i) {
                return (
                  <textarea
                    key={i}
                    ref={blockRef}
                    className="md-block-edit"
                    value={draft}
                    spellCheck={false}
                    style={{ fontSize: 12.5 * zoom }}
                    onChange={(ev) => {
                      setDraft(ev.target.value)
                      const el = ev.currentTarget
                      el.style.height = 'auto'
                      el.style.height = el.scrollHeight + 'px'
                    }}
                    onPointerDown={(ev) => ev.stopPropagation()}
                    onKeyDown={(ev) => {
                      ev.stopPropagation()
                      if (ev.key === 'Escape') setEditIdx(null)
                      if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) {
                        ev.preventDefault()
                        commitChunk(i, draft)
                      }
                    }}
                    onBlur={() => commitChunk(i, draft)}
                  />
                )
              }
              return (
                <div
                  key={i}
                  className={'md-block' + (deep ? ' is-editable' : '')}
                  /* 聚焦时优先"点字改字"：别让卡片的拖拽逻辑吃掉这次点击 */
                  onPointerDown={(ev) => {
                    if (deep) ev.stopPropagation()
                  }}
                  onClick={(ev) => {
                    if (handleAnchorClick(ev)) return
                    if (!deep) return
                    /* 先把"末尾新段"落盘，否则它会一直占着焦点，
                       再点别的段落就进不去编辑 */
                    if (appending) {
                      if (draft.trim()) {
                        onSave?.(e.id, source.replace(/\s+$/, '') + '\n\n' + draft)
                      }
                      setAppending(false)
                    }
                    setDraft(c)
                    setEditIdx(i)
                  }}
                  dangerouslySetInnerHTML={{
                    /* breaks:true —— 段内单个换行也换行（像备忘录），空行才是新段落 */
                    __html: addHeadingAnchors(
                      sanitizeHtml(marked.parse(c, { async: false, breaks: true }) as string),
                    ),
                  }}
                />
              )
              if (!c.trim()) {
                return (
                  <div
                    key={i}
                    className="md-gap"
                    onPointerDown={(ev) => {
                      if (deep) ev.stopPropagation()
                    }}
                    onClick={() => {
                      if (!deep) return
                      if (appending) {
                        if (draft.trim()) {
                          onSave?.(e.id, source.replace(/\s+$/, '') + '\n\n' + draft)
                        }
                        setAppending(false)
                      }
                      setDraft(c)
                      setEditIdx(i)
                    }}
                    title={deep ? '点这里插入一段' : undefined}
                  />
                )
              }
            })}
            {appending && (
              <textarea
                ref={blockRef}
                className="md-block-edit"
                value={draft}
                placeholder="写点什么…"
                autoFocus
                spellCheck={false}
                style={{ fontSize: 12.5 * zoom }}
                onChange={(ev) => {
                  setDraft(ev.target.value)
                  const el = ev.currentTarget
                  el.style.height = 'auto'
                  el.style.height = Math.max(el.scrollHeight, 34) + 'px'
                }}
                onPointerDown={(ev) => ev.stopPropagation()}
                onKeyDown={(ev) => {
                  ev.stopPropagation()
                  if (ev.key === 'Escape') {
                    setAppending(false)
                    setDraft('')
                  }
                  if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) {
                    ev.preventDefault()
                    const add = draft.trim() ? source.replace(/\s+$/, '') + '\n\n' + draft : source
                    onSave?.(e.id, add)
                    setAppending(false)
                    setDraft('')
                  }
                }}
                onBlur={() => {
                  const add = draft.trim() ? source.replace(/\s+$/, '') + '\n\n' + draft : source
                  if (draft.trim()) onSave?.(e.id, add)
                  setAppending(false)
                  setDraft('')
                }}
              />
            )}
          </div>
        </div>
      ) : (
        <LiveFrame
          doc={doc}
          title={e.source.title}
          pinId={pinId}
          zoom={zoom}
          trusted
        />
      )}
      <div className="sheet-foot">
        <span>{e.source.publishedAt}</span>
        {deep && onSave && <span className="md-hint">点任意段落即可改</span>}
        {deep && (
          <button
            className="view-toggle"
            onPointerDown={(ev) => ev.stopPropagation()}
            onClick={(ev) => {
              ev.stopPropagation()
              const md = e.extracted?.text ?? ''
              void saveBlob(
                new Blob([md], { type: 'text/markdown;charset=utf-8' }),
                `${safeName(e.source.title, '笔记')}.md`,
                [
                  {
                    description: 'Markdown',
                    accept: { 'text/markdown': ['.md'] },
                  },
                ],
              )
            }}
          >
            导出 .md
          </button>
        )}
        <span className="fid">
          {e.source.origin === 'Obsidian' ? 'OBSIDIAN' : 'MD'} ·{' '}
          {Math.max(
            1,
            Math.round(
              (e.file?.size ?? e.asset.bytes ?? (e.extracted?.text ?? '').length) /
                1024,
            ),
          )}{' '}
          KB
        </span>
        {deep && (
          <span className="doc-zoom">
            <button
              onPointerDown={(ev) => ev.stopPropagation()}
              onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)))}
            >
              −
            </button>
            <b>{Math.round(zoom * 100)}%</b>
            <button
              onPointerDown={(ev) => ev.stopPropagation()}
              onClick={() => setZoom((z) => Math.min(2.4, +(z + 0.1).toFixed(2)))}
            >
              ＋
            </button>
          </span>
        )}
      </div>
    </div>
  )
}

function ImageCard({ e, pinId }: { e: Evidence; pinId: string }) {
  const v = seedNum(e.id) % 3
  const local = hashOfRef(e.asset.ref)
  const url = useObjectUrl(local ? e.asset.ref : undefined)
  const anno = useAnno()
  const photoRef = useRef<HTMLDivElement | null>(null)
  const mine = anno ? anno.list.filter((a) => a.pinId === pinId && a.page === 0) : []

  useAnnotateDrag(photoRef, !!anno?.enabled, (rects) => {
    if (anno) anno.add(pinId, { page: 0, rects, color: anno.color })
  })

  if (url) {
    return (
      <div className="sheet sheet--image sheet--live">
        <div className="photo" ref={photoRef}>
          <img className="photo-real" src={url} alt={e.source.title} />
          <HighlightOverlay list={mine} onPick={anno?.remove} />
        </div>
        <div className="photo-cap">
          <span className="cap-t">{e.source.title}</span>
          <span className="fid">{e.source.publishedAt}</span>
        </div>
      </div>
    )
  }

  return (
    <div className="sheet sheet--image">
      <div className={'photo scene-' + v}>
        <div className="photo-grid" />
        <div className="photo-tag">EVIDENCE</div>
      </div>
      <div className="photo-cap">
        <span className="cap-t">{e.source.title}</span>
        <span className="fid">{e.source.publishedAt}</span>
      </div>
    </div>
  )
}

/** 自己新建的贴纸：可以打字 */
/**
 * 卡片正面那句 AI 摘要。
 * 没有就不渲染（AI 关掉时整卡片回到原来的样子）。
 * 有摘要把下面的假段落压到很短，让摘要占住第一眼。
 */
function CardAiLine({ e, deep }: { e: Evidence; deep?: boolean }) {
  if (!e.aiCard) return null
  return (
    <p className={'card-ai' + (deep ? ' is-deep' : '')}>
      <span className="card-ai-tag">AI</span>
      {e.aiCard}
    </p>
  )
}

function StickyCard({
  e,
  deep,
  onEdit,
}: {
  e: Evidence
  deep?: boolean
  onEdit?: (id: string, text: string) => void
}) {
  const [draft, setDraft] = useState(e.extracted?.text ?? '')
  useEffect(() => setDraft(e.extracted?.text ?? ''), [e.extracted?.text])
  const commit = () => {
    if (draft !== (e.extracted?.text ?? '')) onEdit?.(e.id, draft)
  }
  return (
    <div className={'sheet sheet--note sheet--sticky' + (deep ? ' is-focus' : '')}>
      <textarea
        className="sticky-input"
        value={draft}
        placeholder="写点什么…"
        spellCheck={false}
        onChange={(ev) => setDraft(ev.target.value)}
        onBlur={commit}
        /* 注意：这里**不能** stopPropagation ——
           否则按在贴纸上时卡片收不到 pointerdown，永远拖不动。
           拖动有 3px 死区，单击仍然只是聚焦输入。 */
        onKeyDown={(ev) => {
          ev.stopPropagation()
          if (ev.key === 'Escape') {
            ;(ev.target as HTMLTextAreaElement).blur()
          }
        }}
      />
      <div className="note-meta">{e.source.publishedAt}</div>
    </div>
  )
}

function NoteCard({ e }: { e: Evidence }) {
  return (
    <div className="sheet sheet--note">
      <div className="note-text">{e.extracted?.quote ?? e.source.title}</div>
      <div className="note-meta">{e.source.publishedAt}</div>
    </div>
  )
}

function Sheet({
  e,
  deep,
  pinId,
  onEditNote,
  onSaveDoc,
  onSaveDocHtml,
  onReadLink,
  readingId,
  onSetView,
}: {
  e: Evidence
  deep?: boolean
  pinId: string
  onEditNote?: (id: string, text: string) => void
  onSaveDoc?: (id: string, text: string) => void
  onSaveDocHtml?: (id: string, html: string) => void
  onReadLink?: (evidenceId: string) => void
  readingId?: string | null
  /** 切换 阅读 / 原样 */
  onSetView?: (evidenceId: string, mode: 'reader' | 'raw') => void
}) {
  switch (e.kind) {
    case 'web':
      return (
        <WebCard
          e={e}
          deep={deep}
          pinId={pinId}
          onReadLink={onReadLink}
          readingId={readingId}
          onSetView={onSetView}
        />
      )
    case 'pdf':
      return <PdfCard e={e} deep={deep} pinId={pinId} />
    case 'markdown':
    case 'office':
      return (
        <DocCard
          e={e}
          deep={deep}
          pinId={pinId}
          onSaveDoc={onSaveDoc}
          onSaveDocHtml={onSaveDocHtml}
        />
      )
    case 'image':
      return <ImageCard e={e} pinId={pinId} />
    case 'note':
      return e.extracted?.text !== undefined ? (
        <StickyCard e={e} deep={deep} onEdit={onEditNote} />
      ) : (
        <NoteCard e={e} />
      )
  }
}

/* --------------------------------- 图钉 --------------------------------- */

export type PinMode = 'move' | 'wire'

type PinProps = {
  pin: Pinned
  evidence: Evidence
  focused?: boolean
  subdued?: boolean
  dragging?: boolean
  interactive?: boolean
  onDbl?: (pinId: string) => void
  onDown?: (e: RPointerEvent<HTMLDivElement>, pinId: string, mode: PinMode) => void
  onMove?: (e: RPointerEvent<HTMLDivElement>, pinId: string, mode: PinMode) => void
  onUp?: (e: RPointerEvent<HTMLDivElement>, pinId: string, mode: PinMode) => void
  /** 非 undefined = 显示 AI 摘要而不是原文 */
  summary?: AiSummaryData | null
  summaryBusy?: boolean
  summaryError?: string | null
  onRunSummary?: () => void
  /** 就当前这张纸追问 */
  onAskEvidence?: (
    q: string,
    history: { q: string; a: string }[],
  ) => Promise<string>
  onEditNote?: (id: string, text: string) => void
  /** 文档保存（markdown 编辑后写回） */
  onSaveDoc?: (id: string, text: string) => void
  /** Word 编辑保存（HTML 写回） */
  onSaveDocHtml?: (id: string, html: string) => void
  /** 站内读取网页正文（走 dev server 代抓，绕开 CORS） */
  onReadLink?: (evidenceId: string) => void
  readingId?: string | null
  /** 切换 阅读 / 原样 */
  onSetView?: (evidenceId: string, mode: 'reader' | 'raw') => void
  /** 打开态的窗口标题栏（macOS 交通灯 + 标题 + 右侧动作） */
  /** 卡片是否已放大到应用边界 */
  maxed?: boolean
  /** 改摆放：旋转 / 缩放 */
  onPlacement?: (
    pinId: string,
    patch: { rotation?: number; scale?: number; w?: number; h?: number },
  ) => void
  winbar?: {
    maxed: boolean
    onMax: () => void
    showTabs: boolean
    tab: 'summary' | 'doc'
    onTab: (t: 'summary' | 'doc') => void
    onClose: () => void
    onRemove: () => void
    /** 用新文件替换内容（原文件变了时用） */
    onReplace?: () => void
    title: string
  }
}

const Pin = memo(function Pin({
  pin,
  evidence,
  focused,
  subdued,
  dragging,
  interactive = true,
  onDbl,
  onDown,
  onMove,
  onUp,
  summary,
  summaryBusy,
  summaryError,
  onRunSummary,
  onAskEvidence,
  onEditNote,
  onSaveDoc,
  onSaveDocHtml,
  winbar,
  maxed,
  onPlacement,
  onReadLink,
  readingId,
  onSetView,
}: PinProps) {
  const { x, y, w, h, rotation, z } = pin.placement
  /* 打开 = 这张纸在原地长大成一个窗口，而不是把镜头推近一张小纸 */
  const box = focused ? readerRect(pin, evidence, maxed) : { x, y, w, h }
  const mode = (e: RPointerEvent<HTMLDivElement>): PinMode =>
    (e.target as HTMLElement).closest('[data-wire]') ? 'wire' : 'move'

  return (
    <div
      data-pin
      data-pin-id={pin.id}
      className={
        'pin' +
        (focused ? ' is-focus' : '') +
        (subdued ? ' is-subdued' : '') +
        (dragging ? ' is-dragging' : '')
      }
      style={{
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        zIndex: focused ? 700 : 20 + z,
        transform: `rotate(${focused ? 0 : rotation}deg)`,
      }}
      onDoubleClick={() => onDbl?.(pin.id)}
      data-rotatable
      onPointerDown={
        interactive && onDown ? (e) => onDown(e, pin.id, mode(e)) : undefined
      }
      onPointerMove={
        interactive && onMove ? (e) => onMove(e, pin.id, mode(e)) : undefined
      }
      onPointerUp={
        interactive && onUp ? (e) => onUp(e, pin.id, mode(e)) : undefined
      }
      onPointerCancel={
        interactive && onUp ? (e) => onUp(e, pin.id, mode(e)) : undefined
      }
    >
      <div
        className="pin-tack"
        style={{ '--tack': KIND_COLOR[evidence.kind] } as CSSProperties}
      >
        <span />
      </div>
      {/* 拖拽手柄：右下拉大小（比例），右上拖着转（无极） */}
      {!focused && onPlacement && (
        <>
          <span
            className="pin-grip"
            title="拖动改大小"
            onPointerDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
              const w0 = pin.placement.w
              const h0 = pin.placement.h
              const sx = e.clientX
              const sy = e.clientY
              const move = (ev: PointerEvent) => {
                /* 横向和纵向各算一个比例，取平均 —— 拖动时不会突然变形 */
                const kx = (w0 + (ev.clientX - sx)) / w0
                const ky = (h0 + (ev.clientY - sy)) / h0
                const k = Math.max(0.18, Math.min(3, (kx + ky) / 2))
                onPlacement(pin.id, { w: w0 * k, h: h0 * k })
              }
              const up = () => {
                window.removeEventListener('pointermove', move)
                window.removeEventListener('pointerup', up)
              }
              window.addEventListener('pointermove', move)
              window.addEventListener('pointerup', up)
            }}
          />
          <span
            className="pin-rotgrip"
            title="拖动旋转（不限角度，双击归零）"
            onPointerDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
              const box = (e.currentTarget as HTMLElement).closest(
                '.pin',
              ) as HTMLElement | null
              if (!box) return
              const r = box.getBoundingClientRect()
              const cx = r.left + r.width / 2
              const cy = r.top + r.height / 2
              const start = Math.atan2(e.clientY - cy, e.clientX - cx)
              const base = pin.placement.rotation
              const move = (ev: PointerEvent) => {
                const a = Math.atan2(ev.clientY - cy, ev.clientX - cx)
                onPlacement(pin.id, {
                  rotation: base + ((a - start) * 180) / Math.PI,
                })
              }
              const up = () => {
                window.removeEventListener('pointermove', move)
                window.removeEventListener('pointerup', up)
              }
              window.addEventListener('pointermove', move)
              window.addEventListener('pointerup', up)
            }}
            onDoubleClick={(e) => {
              e.stopPropagation()
              onPlacement(pin.id, { rotation: 0 })
            }}
          />
        </>
      )}
      {/* 摆放编辑：悬停出现，不打开卡片也能调 */}
      {!focused && onPlacement && (
        <div className="pin-tools" onPointerDown={(e) => e.stopPropagation()}>
          <button
            title="逆时针旋转 15°"
            onClick={() =>
              onPlacement(pin.id, { rotation: pin.placement.rotation - 15 })
            }
          >
            ⟲
          </button>
          <button
            title="左右拖动 = 自由旋转（单击 = +15°，双击 = 归零）"
            onPointerDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
              const base = pin.placement.rotation
              const sx = e.clientX
              let moved = false
              const move = (ev: PointerEvent) => {
                const dx = ev.clientX - sx
                if (Math.abs(dx) > 3) moved = true
                onPlacement(pin.id, { rotation: Math.round(base - dx * 0.6) })
              }
              const up = () => {
                window.removeEventListener('pointermove', move)
                window.removeEventListener('pointerup', up)
                /* 没拖动就是单击：保持原来的 +15° */
                if (!moved) {
                  onPlacement(pin.id, { rotation: base + 15 })
                }
              }
              window.addEventListener('pointermove', move)
              window.addEventListener('pointerup', up)
            }}
            onDoubleClick={(e) => {
              e.stopPropagation()
              onPlacement(pin.id, { rotation: 0 })
            }}
          >
            ⟳
          </button>
          <button
            title="放大"
            onClick={() => onPlacement(pin.id, { scale: 1.12 })}
          >
            ＋
          </button>
          <button
            title="缩小"
            onClick={() => onPlacement(pin.id, { scale: 0.89 })}
          >
            －
          </button>
        </div>
      )}
      {focused && winbar && (
        <div className="winbar">
          <div className="wb-dots">
            {/* 热区做成 26×26，视觉上仍是 12px 的圆点 —— 不然要瞄准半天 */}
            <button
              className="wb-slot"
              onClick={winbar.onClose}
              title="退出（Esc）"
            >
              <i className="wb-dot wb-close" />
            </button>
            <span className="wb-slot" title="滚轮缩小">
              <i className="wb-dot wb-min" />
            </span>
            <button
              className="wb-slot"
              title={
                winbar.maxed ? '收回常规窗口大小' : '撑满整个应用'
              }
              onClick={winbar.onMax}
            >
              <i className={'wb-dot wb-max' + (winbar.maxed ? ' is-on' : '')} />
            </button>
          </div>
          <span className="wb-title">{winbar.title}</span>
          <div className="wb-right">
            {winbar.showTabs && (
              <div className="wb-tabs">
                <button
                  className={'wb-tab' + (winbar.tab === 'summary' ? ' on' : '')}
                  onClick={() => winbar.onTab('summary')}
                >
                  摘要
                </button>
                <button
                  className={'wb-tab' + (winbar.tab === 'doc' ? ' on' : '')}
                  onClick={() => winbar.onTab('doc')}
                >
                  原文
                </button>
              </div>
            )}
            {winbar.onReplace && (
              <button
                className="wb-replace"
                onClick={winbar.onReplace}
                title="用新文件替换内容（位置、连线、标注都不动）"
              >
                更新内容
              </button>
            )}
            <button
              className="wb-remove"
              onClick={winbar.onRemove}
              title="从板上取下来"
            >
              取下
            </button>
          </div>
        </div>
      )}
      <div className="pin-body">
        {summary !== undefined ? (
          <SummaryPane
            data={summary}
            busy={!!summaryBusy}
            error={summaryError ?? null}
            noText={!!evidence.aiNoText && !summary}
            onRun={() => onRunSummary?.()}
            onAsk={onAskEvidence}
            title={evidence.source.title}
            model={summary?.model}
          />
        ) : (
          <Sheet
            e={evidence}
            deep={focused}
            pinId={pin.id}
            onEditNote={onEditNote}
            onSaveDoc={onSaveDoc}
            onSaveDocHtml={onSaveDocHtml}
            onReadLink={onReadLink}
            readingId={readingId}
            onSetView={onSetView}
          />
        )}
      </div>
      <div className="pin-shadow" />
      {interactive && (
        <span className="wire-port" data-wire={pin.id} title="拖出来连线" />
      )}
    </div>
  )
})

export default Pin

