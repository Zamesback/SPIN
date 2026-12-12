import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as RPointerEvent } from 'react'
import type { ChalkShape } from './types'
import Canvas, { MAX_Z, clampZ } from './Canvas'
import { AnnoCtx } from './AnnoContext'
import { ANNO_COLORS } from './annotate'
import Sidebar from './Sidebar'
import { canSummarize } from './extractText'
import Pin, { type PinMode } from './Pin'
import Strings, { relationMid } from './Strings'
import ChalkLayer from './ChalkLayer'
import ChalkTextLayer from './ChalkTextLayer'
import { CHALK_FONTS } from './fonts'
import type {
  AnnotationColor,
  Board,
  Camera,
  ChalkStroke,
  ChalkText,
  ChalkTool,
  Evidence,
  Relation,
  RelationKind,
} from './types'
import { cameraToBox, cameraToFit, contentBox, sizeOf } from './data'
import { shapePoints, type ShapeKind } from './chalkShapes'
import {
  KIND_COLOR,
  KIND_GLYPH,
  RELATION_COLOR,
  RELATION_LABEL,
} from './kindMeta'

export type BoardTool =
  | 'hand'
  | ChalkTool
  | 'text'
  | 'arrow'
  | 'line'
  | 'ellipse'

const CHALK_COLORS = ['#f4f1e8', '#f2d06b', '#e88a7d', '#8fd0c4']

type Props = {
  board: Board
  boards: Board[]
  onSwitchBoard: (id: string) => void
  onNewBoard: () => void
  onRenameBoard: (id: string, title: string) => void
  onDeleteBoard: (id: string) => void
  sidebarOpen: boolean
  onToggleSidebar: () => void
  onHome: () => void
  library: Evidence[]
  evMap: Map<string, Evidence>
  bookmarklet: string
  camera: Camera
  onCamera: (c: Camera) => void
  smooth: boolean
  focusPin: string | null
  onFocus: (pinId: string | null) => void
  cardMaxed: boolean
  onToggleCardMax: () => void
  onMovePin: (pinId: string, x: number, y: number) => void
  onUpdatePlacement: (
    pinId: string,
    patch: { rotation?: number; scale?: number },
  ) => void
  onFront: (pinId: string) => void
  onAddPin: (evidenceId: string, x: number, y: number) => void
  onAddRelation: (rel: Relation) => void
  onSetRelationKind: (relId: string, kind: RelationKind) => void
  onChalk: (s: ChalkStroke) => void
  onClearChalk: () => void
  onAddChalkText: (t: ChalkText) => void
  onUpdateChalkText: (id: string, text: string) => void
  onRemoveChalkText: (id: string) => void
  onMoveChalkText: (id: string, x: number, y: number) => void
  onAddChalkShape: (sh: ChalkShape) => void
  onMoveChalkShape: (id: string, dx: number, dy: number) => void
  onUpdateChalkShape: (
    id: string,
    fn: (s: ChalkShape) => ChalkShape | null,
  ) => void
  onStyleChalkText: (
    id: string,
    patch: { font?: string; size?: number; weight?: number },
  ) => void
  onFiles: (files: FileList) => void
  diskFolder: string | null
  canPickFolder: boolean
  onPickFolder: () => void
  onDeleteEvidence: (ids: string[]) => void
  /** 从材料库往料槽里挑（打开选择器） */
  /** @deprecated 收件箱移除后不再需要 */
  onIngestUrl: (url: string) => Promise<boolean>
  /** 板的右上角「导入文件」 */
  onIngest: (files: File[]) => void
  /** 从 Obsidian 库导入 */
  onOpenVault?: () => void
  /** Spin 库目录（每块板一个子目录） */
  libName: string | null
  /** 导入时是否往库目录写副本（默认关） */
  libCopy: boolean
  onToggleLibCopy: () => void
  onChooseLibrary: () => void
  onRefreshLibrary: () => void
  /** 用新文件替换某张卡的内容 */
  onReplaceEvidence: (evidenceId: string) => void
  /** 项目级：导出 / 备份 / 导入 */
  onExportBoard: () => void
  onBackupWorkspace: () => void
  onImportBoardFile: () => void
  onImportWorkFile: () => void
  urlError: string | null
  onAddAnnotation: (
    pinId: string,
    a: { page: number; rects: number[][]; text?: string; color: AnnotationColor },
  ) => void
  onRemoveAnnotation: (id: string) => void
  aiOn: boolean
  aiBusy: string | null
  aiError: string | null
  onSummarize: (e: Evidence) => void
  onReadLink: (id: string) => void
  readingId: string | null
  onSetView: (id: string, mode: 'reader' | 'raw') => void
  onAskEvidence?: (
    e: Evidence,
    q: string,
    history: { q: string; a: string }[],
  ) => Promise<string>
  onCreateSticky: (x: number, y: number) => string
  /** 新建长文笔记（markdown） */
  onCreateNote: (x: number, y: number) => string
  onUpdateNoteText: (id: string, text: string) => void
  onUpdateDocText: (id: string, text: string) => void
  onUpdateDocHtml: (id: string, html: string) => void
  onSetBoardSummary: (lines: string[]) => void
  boardAiBusy: boolean
  boardAiErr: string | null
  chalkFont: string
  chalkFonts: { id: string; name: string }[]
  onChalkFont: (id: string) => void
  onSetNoteFont: (id: string) => void
  onAiReadBoard: () => void
  aiRels: Relation[]
  aiRelBusy: boolean
  aiRelErr: string | null
  onSuggestRels: () => void
  onAdoptRel: (relId: string) => void
  onAdoptAllRels: () => void
  onAdoptAndLayout: () => void
  onDropRels: () => void
  /** 文件落在板面上的世界坐标（App 用它决定钉在哪） */
  onDropAt: (p: { x: number; y: number } | null) => void
  onEditRelLabel: (relId: string, text: string) => void
  sumBusy: boolean
  sumDone: number
  sumTotal: number
  sumErr: string | null
  onSummarizeAll: () => void
  onRemovePin: (pinId: string) => void
  /** 这一轮讲述走了几处（够多了才能存成脚本） */
  visitCount: number
  onSaveTrack: () => void
  onDismissVisits: () => void
  onPlayTrack: (i: number) => void
  onDeleteTrack: (i: number) => void
  onStopPlay: () => void
  playing: { step: number; total: number } | null
  selectedRel: string | null
  onSelectRel: (id: string | null) => void
  onDeleteRelation: (id: string) => void
  onBeginHistory: () => void
  onCommitHistory: () => void
}

const KINDS = Object.keys(RELATION_LABEL) as RelationKind[]

export default function BoardView({
  board,
  boards,
  onSwitchBoard,
  onNewBoard,
  onRenameBoard,
  onDeleteBoard,
  sidebarOpen,
  onToggleSidebar,
  onHome,
  evMap,
  bookmarklet,
  camera,
  onCamera,
  smooth,
  focusPin,
  onFocus,
  cardMaxed,
  onToggleCardMax,
  onMovePin,
  onUpdatePlacement,
  onFront,
  onAddPin,
  onAddRelation,
  onSetRelationKind,
  onChalk,
  onClearChalk,
  onAddChalkText,
  onUpdateChalkText,
  onRemoveChalkText,
  onMoveChalkText,
  onAddChalkShape,
  onMoveChalkShape,
  onUpdateChalkShape,
  onStyleChalkText,
  onFiles,
  diskFolder,
  canPickFolder,
  onPickFolder,
  onDeleteEvidence,
  /* onPickForTray 已废弃：收件箱没了，料槽不再"从库里挑" */
  onIngestUrl,
  onIngest,
  onOpenVault,
  libName,
  libCopy,
  onToggleLibCopy,
  onChooseLibrary,
  onRefreshLibrary,
  onReplaceEvidence,
  onExportBoard,
  onBackupWorkspace,
  onImportBoardFile,
  onImportWorkFile,
  urlError,
  onAddAnnotation,
  onRemoveAnnotation,
  aiOn,
  aiBusy,
  aiError,
  onSummarize,
  onReadLink,
  readingId,
  onSetView,
  onAskEvidence,
  onCreateSticky,
  onCreateNote,
  onUpdateNoteText,
  onUpdateDocText,
  onUpdateDocHtml,
  onSetBoardSummary,
  boardAiBusy,
  boardAiErr,
  chalkFont,
  chalkFonts,
  onChalkFont,
  onSetNoteFont,
  onAiReadBoard,
  aiRels,
  aiRelBusy,
  aiRelErr,
  onSuggestRels,
  onAdoptRel,
  onAdoptAllRels,
  onAdoptAndLayout,
  onDropRels,
  onDropAt,
  onEditRelLabel,
  sumBusy,
  sumDone,
  sumTotal,
  sumErr,
  onSummarizeAll,
  onRemovePin,
  visitCount,
  onSaveTrack,
  onDismissVisits,
  onPlayTrack,
  onDeleteTrack,
  onStopPlay,
  playing,
  selectedRel,
  onSelectRel,
  onDeleteRelation,
  onBeginHistory,
  onCommitHistory,
}: Props) {
  const rootRef = useRef<HTMLDivElement | null>(null)

  const [tool, setTool] = useState<BoardTool>('hand')
  /* 形状工具：拖出一个矩形，松手时栅格成粉笔折线 */
  /* 形状对象 → 粉笔折线：拖动时这里会重算，线跟着走 */
  const shapeStrokes = useMemo(
    () =>
      (board.chalkShapes ?? []).map((sh) => ({
        id: sh.id,
        tool: 'chalk' as const,
        color: sh.color,
        width: sh.width,
        pts: shapePoints(sh.kind, sh.x1, sh.y1, sh.x2, sh.y2),
      })),
    [board.chalkShapes],
  )

  /* 拖拽的兜底清理：指针在别处松开、窗口失焦、系统打断时，
     卡片会"粘在鼠标上"跟着走（capture 丢了但 dragRef 还在）。
     所以全局监听一次，任何情况都收尾。 */
  useEffect(() => {
    const stop = () => {
      if (dragRef.current) {
        dragRef.current = null
        setDraggingPin(null)
        onCommitHistory()
      }
      shapeDragRef.current = null
      wireRefStop()
    }
    const wireRefStop = () => {
      try {
        modeRef.current = null
      } catch {
        /* ignore */
      }
    }
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('blur', stop)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* 拖动形状笔迹（对象） */
  const shapeDragRef = useRef<{ id: string; lx: number; ly: number } | null>(
    null,
  )
  const [selShape, setSelShape] = useState<string | null>(null)
  /* 左上角标题/要点/解读的字号缩放（存本地，整块板通用） */
  const [noteScale, setNoteScale] = useState(() => {
    const v = Number(localStorage.getItem('spin.noteScale'))
    return Number.isFinite(v) && v >= 0.6 && v <= 2 ? v : 1
  })
  useEffect(() => {
    localStorage.setItem('spin.noteScale', String(noteScale))
  }, [noteScale])

  /** 点到形状上了吗（线/箭头按线段距离，圆按椭圆边界距离） */
  const hitShape = useCallback(
    (x: number, y: number) => {
      const tol = 14
      for (const sh of board.chalkShapes ?? []) {
        if (sh.kind === 'ellipse') {
          const cx = (sh.x1 + sh.x2) / 2
          const cy = (sh.y1 + sh.y2) / 2
          const rx = Math.abs(sh.x2 - sh.x1) / 2 || 1
          const ry = Math.abs(sh.y2 - sh.y1) / 2 || 1
          const v = Math.hypot((x - cx) / rx, (y - cy) / ry)
          const edge = Math.abs(v - 1) * Math.min(rx, ry)
          if (edge < tol) return sh
        } else {
          const dx = sh.x2 - sh.x1
          const dy = sh.y2 - sh.y1
          const len2 = dx * dx + dy * dy || 1
          const t = Math.max(
            0,
            Math.min(1, ((x - sh.x1) * dx + (y - sh.y1) * dy) / len2),
          )
          const px = sh.x1 + dx * t
          const py = sh.y1 + dy * t
          if (Math.hypot(x - px, y - py) < tol) return sh
        }
      }
      return null
    },
    [board.chalkShapes],
  )

  const [shape, setShape] = useState<{
    k: ShapeKind
    x1: number
    y1: number
    x2: number
    y2: number
  } | null>(null)
  const shapeRef = useRef<{ k: ShapeKind; x1: number; y1: number } | null>(null)
  const [color, setColor] = useState(CHALK_COLORS[0])
  /* 默认收起：跟左侧项目栏一致，进来是干净的黑板 */
  const [chuteOpen, setChuteOpen] = useState(false)
  const [chuteW, setChuteW] = useState(286)
  const gripRef = useRef<{ x: number; w: number } | null>(null)
  const [ghost, setGhost] = useState<{ id: string; x: number; y: number } | null>(null)
  const [wire, setWire] = useState<{ from: string; to: { x: number; y: number } } | null>(
    null,
  )
  const [draggingPin, setDraggingPin] = useState<string | null>(null)
  /* 空格 = 抓住黑板挪一挪（Photoshop 那套肌肉记忆） */
  const [editingChalk, setEditingChalk] = useState<string | null>(null)
  const [trackMenu, setTrackMenu] = useState(false)
  const [annoOn, setAnnoOn] = useState(false)
  const [focusTab, setFocusTab] = useState<'summary' | 'doc'>('doc')
  const [summaryEdit, setSummaryEdit] = useState(false)
  const [titleEdit, setTitleEdit] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  /* 切板必须清掉编辑态与草稿：
     否则在 A 板点了「改要点」，切到 B 板再点「存」，
     A 板的要点就会被写进 B 板（真实踩到过的 bug）。 */
  useEffect(() => {
    setSummaryEdit(false)
    setSummaryDraft('')
    setSelShape(null)
  }, [board.id])
  const [summaryDraft, setSummaryDraft] = useState('')
  const bnInputRef = useRef<HTMLTextAreaElement | null>(null)

  /* 黑板的外框：由内容范围决定。
     拖动时按 60px 取整，避免每帧重画这块带多层渐变的巨大元素 */
  const frameSig = useMemo(() => {
    const b = contentBox(board)
    if (!b) return ''
    return [b.x, b.y, b.w, b.h].map((v) => Math.round(v / 60)).join(',')
  }, [board])
  const frameBox = useMemo(() => {
    void frameSig
    return contentBox(board)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameSig])
  /* 抓来的网页在 iframe 里是跨源隔离的，拿不到 DOM，标注不了 */
  const focusEv = focusPin
    ? evMap.get(board.pins.find((p) => p.id === focusPin)?.evidenceId ?? '')
    : undefined
  const canAnnotate =
    !!focusEv && focusEv.kind !== 'web' && focusEv.kind !== 'note'

  /* 打开时：已有的摘要就默认显示它 */
  const lastFocus = useRef<string | null>(null)
  useEffect(() => {
    if (focusPin === lastFocus.current) return
    lastFocus.current = focusPin
    setFocusTab(focusEv?.aiSummary ? 'summary' : 'doc')
    setAnnoOn(false)
  }, [focusPin, focusEv])

  /* 切到摘要且还没有 → 自动跑一次 */
  useEffect(() => {
    if (focusTab !== 'summary' || !focusEv || !aiOn) return
    if (focusEv.aiSummary || focusEv.aiNoText || aiBusy) return
    onSummarize(focusEv)
  }, [focusTab, focusEv, aiOn, aiBusy, onSummarize])
  const [annoColor, setAnnoColor] = useState<AnnotationColor>('amber')
  const bmRef = useRef<HTMLAnchorElement | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [importMenu, setImportMenu] = useState(false)

  /* 用 ref 直接写 href，避免 React 对 javascript: URL 报警 */
  useEffect(() => {
    bmRef.current?.setAttribute('href', bookmarklet)
  }, [bookmarklet])

  /* 粉笔是可写的底层，不是涂改层 —— 所以只有落笔工具算「在写字」 */
  const strokeMode = tool === 'chalk' || tool === 'mark' || tool === 'erase'
  const shapeMode = tool === 'arrow' || tool === 'line' || tool === 'ellipse'
  const textMode = tool === 'text'
  const chalking = tool !== 'hand' && !playing
  const busy = chalking || !!playing
  const modeRef = useRef<PinMode | null>(null)
  const dragRef = useRef<{
    id: string
    px: number
    py: number
    sx: number
    sy: number
    moved: boolean
  } | null>(null)
  const pullRef = useRef<string | null>(null)
  const clickTimer = useRef<number | null>(null)
  /* 自己数点击次数：pointerdown 上的 preventDefault 会把浏览器的 dblclick 吃掉，
     所以不能依赖 onDoubleClick */
  const lastTap = useRef<{ id: string; t: number } | null>(null)

  /* ---------------------------- 坐标换算 ---------------------------- */

  /* 料槽展开时画面整体右移，坐标换算必须用同一个偏移 */
  const offsetX = 0

  const toWorld = (clientX: number, clientY: number) => {
    const r = rootRef.current?.getBoundingClientRect()
    if (!r) return { x: 0, y: 0 }
    const cx = r.left + r.width / 2 + offsetX
    const cy = r.top + r.height / 2
    return {
      x: camera.x + (clientX - cx) / camera.z,
      y: camera.y + (clientY - cy) / camera.z,
    }
  }

  /** 世界坐标 → 屏幕坐标（弹出的浮层要用） */
  const toScreen = (x: number, y: number) => {
    const r = rootRef.current?.getBoundingClientRect()
    if (!r) return { x: 0, y: 0 }
    return {
      x: r.left + r.width / 2 + (x - camera.x) * camera.z,
      y: r.top + r.height / 2 + (y - camera.y) * camera.z,
    }
  }

  const inCanvas = (clientX: number, clientY: number) => {
    const r = rootRef.current?.getBoundingClientRect()
    if (!r) return false
    return (
      clientX >= r.left &&
      clientX <= r.right &&
      clientY >= r.top &&
      clientY <= r.bottom
    )
  }

  /* ---------------------------- 料槽拖入 ---------------------------- */

  const onChuteDown = (e: RPointerEvent<HTMLDivElement>, id: string) => {
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    pullRef.current = id
    setGhost({ id, x: e.clientX, y: e.clientY })
  }

  const onChuteMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (!pullRef.current) return
    setGhost({ id: pullRef.current, x: e.clientX, y: e.clientY })
  }

  const onChuteUp = (e: RPointerEvent<HTMLDivElement>) => {
    const id = pullRef.current
    pullRef.current = null
    setGhost(null)
    if (!id) return
    if (!inCanvas(e.clientX, e.clientY)) return
    const ev = evMap.get(id)
    if (!ev) return
    const [w, h] = sizeOf(ev.kind)
    const p = toWorld(e.clientX, e.clientY)
    onAddPin(id, p.x - w / 2, p.y - h / 2)
  }

  /* ---------------------------- 卡片拖动 / 拉线 ---------------------------- */

  /* ---------------------------- 镜头硬锁（document 捕获阶段） ----------------------------
     触摸板 + 打包版下，画布会在卡片之前抢到手势。这里在冒泡之前就判断：
     手指只要落在任何一张纸上，整段手势期间镜头一律不动。
     React 的 stopPropagation 顺序不可靠，document 捕获阶段是最早能拿到事件的地方。 */


  const onPinDown = (e: RPointerEvent<HTMLDivElement>, pinId: string, mode: PinMode) => {
    /* 先掐掉冒泡：哪怕下面直接 return，也不能让画布接管成平移 */
    e.stopPropagation()
    /* 卡片里的按钮/链接/输入框优先：preventDefault 会吃掉点击，
       红点关不掉、缩放按钮点了没反应都是这个原因 */
    if (
      (e.target as HTMLElement).closest(
        'button, a, input, select, [role="button"], .wb-slot',
      )
    )
      return
    /* 阻止浏览器把这次按下当成「拖选文字 / 页面手势」，触摸板尤其需要 */
    e.preventDefault()
    if (chalking) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    modeRef.current = mode
    if (mode === 'move') {
      const p = board.pins.find((x) => x.id === pinId)
      if (!p) return
      onBeginHistory()
      onFront(pinId)
      dragRef.current = {
        id: pinId,
        px: p.placement.x,
        py: p.placement.y,
        sx: e.clientX,
        sy: e.clientY,
        moved: false,
      }
      setDraggingPin(pinId)
    } else {
      setWire({ from: pinId, to: toWorld(e.clientX, e.clientY) })
    }
  }

  const onPinMove = (
    e: RPointerEvent<HTMLDivElement>,
    _pinId: string,
    fallback: PinMode,
  ) => {
    const mode = modeRef.current ?? fallback
    if (mode === 'move' && dragRef.current) {
      const d = dragRef.current
      const dx = (e.clientX - d.sx) / camera.z
      const dy = (e.clientY - d.sy) / camera.z
      if (Math.hypot(dx, dy) > 4) d.moved = true
      onMovePin(d.id, d.px + dx, d.py + dy)
    } else if (mode === 'wire' && wire) {
      setWire({ from: wire.from, to: toWorld(e.clientX, e.clientY) })
    }
  }

  const onPinUp = (
    e: RPointerEvent<HTMLDivElement>,
    _pinId: string,
    fallback: PinMode,
  ) => {
    const mode = modeRef.current ?? fallback
    modeRef.current = null
    if (mode === 'move') {
      const d = dragRef.current
      dragRef.current = null
      setDraggingPin(null)
      onCommitHistory()
      /* 单击不再打开卡片；**同一张卡 350ms 内第二次按下就当双击**。
         不用浏览器 dblclick：pointerdown 的 preventDefault 会让它不触发。 */
      if (d && !d.moved) {
        const now = Date.now()
        const prev = lastTap.current
        if (prev && prev.id === _pinId && now - prev.t < 350) {
          lastTap.current = null
          onFocus(_pinId)
          return
        }
        lastTap.current = { id: _pinId, t: now }
      }
      return
    }
    const from = wire?.from
    setWire(null)
    if (!from) return
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null
    const target = el?.closest('[data-pin]')?.getAttribute('data-pin-id') ?? null
    if (!target || target === from) return
    const dup = board.relations.some(
      (r) =>
        (r.fromPin === from && r.toPin === target) ||
        (r.fromPin === target && r.toPin === from),
    )
    if (dup) return
    const rel: Relation = {
      id: 'r' + Math.random().toString(36).slice(2, 8),
      fromPin: from,
      toPin: target,
      kind: 'causal',
    }
    onAddRelation(rel)
    onSelectRel(rel.id)
  }

  const onPinDbl = (pinId: string) => {
    if (clickTimer.current) {
      window.clearTimeout(clickTimer.current)
      clickTimer.current = null
    }
    onFocus(pinId)
  }

  /* ---------------------------- 派生数据 ---------------------------- */

  const pinnedIds = useMemo(
    () => new Set(board.pins.map((p) => p.evidenceId)),
    [board.pins],
  )
  /* 料槽 = 这块板自己的待钉托盘，不是整个材料库。
     以前直接用 library 过滤，于是新建一块板也自动堆满上一块板的东西。 */
  const chuteItems = useMemo(
    () =>
      board.tray
        .map((id) => evMap.get(id))
        .filter((e): e is Evidence => !!e && !pinnedIds.has(e.id)),
    [board.tray, evMap, pinnedIds],
  )

  const months = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of board.pins) {
      const e = evMap.get(p.evidenceId)
      if (!e?.source.publishedAt) continue
      const key = e.source.publishedAt.slice(0, 7)
      if (!m.has(key) || p.placement.x < m.get(key)!) m.set(key, p.placement.x)
    }
    return [...m.entries()]
      .map(([k, x]) => ({ k, x }))
      .sort((a, b) => a.x - b.x)
  }, [board.pins])

  /* 粉笔画布要盖住所有证据 + 所有笔画 */
  const chalkBounds = useMemo(() => {
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const p of board.pins) {
      x0 = Math.min(x0, p.placement.x)
      y0 = Math.min(y0, p.placement.y)
      x1 = Math.max(x1, p.placement.x + p.placement.w)
      y1 = Math.max(y1, p.placement.y + p.placement.h)
    }
    for (const s of board.chalk) {
      for (let i = 0; i < s.pts.length; i += 2) {
        x0 = Math.min(x0, s.pts[i])
        y0 = Math.min(y0, s.pts[i + 1])
        x1 = Math.max(x1, s.pts[i])
        y1 = Math.max(y1, s.pts[i + 1])
      }
    }
    if (!Number.isFinite(x0)) {
      x0 = 0
      y0 = 0
      x1 = 1000
      y1 = 1000
    }
    const pad = 700
    return {
      x: Math.floor(x0 - pad),
      y: Math.floor(y0 - pad),
      w: Math.ceil(x1 - x0 + pad * 2),
      h: Math.ceil(y1 - y0 + pad * 2),
    }
  }, [board.pins, board.chalk])

  const wireFromPin = wire ? board.pins.find((p) => p.id === wire.from) : null
  const wireStart = wireFromPin
    ? {
        x: wireFromPin.placement.x + wireFromPin.placement.w / 2,
        y: wireFromPin.placement.y + wireFromPin.placement.h + 8,
      }
    : null

  const zoomBy = (f: number) => onCamera({ ...camera, z: clampZ(camera.z * f) })
  const overview = () => {
    onFocus(null)
    const box = contentBox(board)
    onCamera(
      box
        ? cameraToBox(box, MAX_Z)
        : cameraToFit(board.pins, MAX_Z, window.innerWidth - 500),
    )
  }

  return (
    <div
      style={
        {
          '--sb': sidebarOpen ? '234px' : '0px',
          '--chute':
            tool === 'hand' && !playing && !focusPin && chuteOpen
              ? chuteW + 'px'
              : '0px',
        } as CSSProperties
      }
      className={
        'board-root' +
        (chalking ? ' is-chalking' : '') +
        (sidebarOpen ? ' with-sb' : '') +
        (draggingPin ? ' is-dragging-pin' : '') +
        /* 卡片撑满时，侧栏把手/料槽把手/导入按钮都要让开 */
        (cardMaxed ? ' is-maxed' : '')
      }
      ref={rootRef}
      onDragOver={(e) => {
        if (!e.dataTransfer?.types?.includes('Files')) return
        e.preventDefault()
        onDropAt(toWorld(e.clientX, e.clientY))
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) onDropAt(null)
      }}
      onPointerDown={(e) => {
        if (tool === 'hand' && !playing) {
          const el = e.target as HTMLElement
          if (
            !el.closest(
              '[data-pin], aside, .toolbar, .zoombar, .chalk-text, .board-note, .string-label',
            )
          ) {
            const p = toWorld(e.clientX, e.clientY)
            const hit = hitShape(p.x, p.y)
            if (hit) {
              setSelShape(hit.id)
              shapeDragRef.current = { id: hit.id, lx: p.x, ly: p.y }
              ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
              e.stopPropagation()
              return
            }
          }
        }
        if (shapeMode) {
          const t = e.target as HTMLElement
          if (t.closest('aside, .toolbar, .zoombar, [data-pin], .board-note'))
            return
          const p = toWorld(e.clientX, e.clientY)
          shapeRef.current = {
            k: tool as ShapeKind,
            x1: p.x,
            y1: p.y,
          }
          setShape({ k: tool as ShapeKind, x1: p.x, y1: p.y, x2: p.x, y2: p.y })
          ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
          return
        }
        const t = e.target as HTMLElement
        /* 浮层和线本身不该清掉选中 */
        if (
          t.closest(
            /* 注意：.rel-picker / .rel-preview / .chat 这些浮层必须在这里，
               否则 pointerdown 会先把选中清掉 → 浮层在 click 之前就被卸载，
               表现就是"点了菜单里的按钮没反应"。 */
            '.string-hit, .rel-tools, .rel-picker, .rel-preview, .chat, .ai-panel, .tray-pick, .menu-veil, .toolbar, .zoombar, .track-wrap, .save-track, .focus-exit, .play-bar, aside',
          )
        )
          return
        onSelectRel(null)
      }}
      onPointerMove={(e) => {
        if (shapeDragRef.current) {
          const p = toWorld(e.clientX, e.clientY)
          const d = shapeDragRef.current
          onMoveChalkShape(d.id, p.x - d.lx, p.y - d.ly)
          d.lx = p.x
          d.ly = p.y
          return
        }
        if (!shapeRef.current) return
        const p = toWorld(e.clientX, e.clientY)
        setShape((cur) => (cur ? { ...cur, x2: p.x, y2: p.y } : cur))
      }}
      onPointerUp={() => {
        if (shapeDragRef.current) {
          shapeDragRef.current = null
          return
        }
        const base = shapeRef.current
        shapeRef.current = null
        if (!base || !shape) {
          setShape(null)
          return
        }
        const { x1, y1, x2, y2 } = shape
        setShape(null)
        if (Math.hypot(x2 - x1, y2 - y1) < 12) return
        onAddChalkShape({
          id: 'sh' + Math.random().toString(36).slice(2, 8),
          kind: base.k,
          x1,
          y1,
          x2,
          y2,
          color,
          width: 5,
        })
      }}
      onClick={(e) => {
        /* 选了粉笔/形状/打字这些工具后，点到黑板外面（白墙、边距）就退出工具 ——
           不用再跑回工具条点小手 */
        if (tool !== 'hand' && !playing && frameBox) {
          const t = e.target as HTMLElement
          if (!t.closest('aside, .toolbar, .zoombar, .board-note, .chalk-input')) {
            const p = toWorld(e.clientX, e.clientY)
            const inside =
              p.x >= frameBox.x &&
              p.x <= frameBox.x + frameBox.w &&
              p.y >= frameBox.y &&
              p.y <= frameBox.y + frameBox.h
            if (!inside) {
              setTool('hand')
              return
            }
          }
        }
        /* 点空白处先把"改要点"收起来，避免卡在编辑态出不来 */
        if (summaryEdit) setSummaryEdit(false)
        /* 打开着一张纸时，点板上任何空白处就退回黑板（等同于红灯） */
        if (focusPin) {
          const t = e.target as HTMLElement
          if (
            !t.closest('.pin.is-focus') &&
            !t.closest('.winbar') &&
            !t.closest('aside, .toolbar, .zoombar, .rel-picker, .chat')
          ) {
            onFocus(null)
            return
          }
        }
        if (!textMode) return
        const t = e.target as HTMLElement
        if (t.closest('[data-pin], aside, .zoombar, .toolbar, .chalk-input'))
          return
        const p = toWorld(e.clientX, e.clientY)
        const id = 'tx' + Math.random().toString(36).slice(2, 8)
        onAddChalkText({
          id,
          x: p.x,
          y: p.y,
          text: '',
          size: 34,
          color,
          rotate: (Math.random() - 0.5) * 7,
        })
        setEditingChalk(id)
      }}
      onDoubleClick={(e) => {
        if (chalking) return
        const t = e.target as HTMLElement
        if (t.closest('[data-pin]')) return
        if (t.closest('aside, .zoombar, .toolbar, .rel-picker, .focus-exit, .zoom-hint'))
          return
        onFocus(null)
      }}
    >
      <Sidebar
        boards={boards}
        currentId={board.id}
        collapsed={!sidebarOpen}
        onToggle={onToggleSidebar}
        onSwitch={onSwitchBoard}
        onHome={onHome}
        onNew={onNewBoard}
        onRename={onRenameBoard}
        onDelete={onDeleteBoard}
      />
      <div
        className={'canvas-area' + (sidebarOpen ? ' with-sb' : '')}
        style={{
          /* 不能跟着 focusPin 变：可视区宽度一变，世界就会按新中心重新居中，
             表现出来就是「一按卡片，黑板整个横向跳一下」。
             料槽是覆盖在画布上的，不需要靠缩窄画布来给它腾位置。 */
          /* 可视区宽度不能跟着 focusPin 变：一变，整个世界就按新中心重新居中，
             看起来就是「一按卡片，黑板横向跳 143px」。料槽是覆盖层，不需要腾位置。 */
          right: tool === 'hand' && chuteOpen ? chuteW : 0,
        }}
      >
      <Canvas
        camera={camera}
        onCamera={onCamera}
        smooth={smooth}
        locked={busy}
        offsetX={offsetX}
        /* 黑板一律"双击才拖"：单击拖留给贴纸/粉笔字/形状，
           两者不再抢同一个手势。 */
        panOnDoubleClick
      >
        <div
          className="chalkboard"
          style={{
            left: chalkBounds.x,
            top: chalkBounds.y,
            width: chalkBounds.w,
            height: chalkBounds.h,
          }}
        />

        {/* 粉笔是黑板的一部分，压在纸下面 */}
        <ChalkLayer
          strokes={[...board.chalk, ...shapeStrokes]}
          drawing={strokeMode}
          tool={(strokeMode ? tool : 'chalk') as ChalkTool}
          color={color}
          width={5}
          bounds={chalkBounds}
          toWorld={toWorld}
          onCommit={(s) => {
            onChalk(s)
            /* 黑板擦扫过的地方，粉笔字也一起擦掉 —— 真黑板不会只擦掉粉笔线 */
            if (s.tool === 'erase') {
              const xs: number[] = []
              const ys: number[] = []
              for (let i = 0; i < s.pts.length; i += 2) {
                xs.push(s.pts[i])
                ys.push(s.pts[i + 1])
              }
              const pad = s.width
              const x0 = Math.min(...xs) - pad
              const x1 = Math.max(...xs) + pad
              const y0 = Math.min(...ys) - pad
              const y1 = Math.max(...ys) + pad
              const hit = board.chalkText.filter((t) => {
                const w = Math.max(60, t.text.length * t.size * 0.6)
                const bx0 = t.x
                const bx1 = t.x + w
                const by0 = t.y - t.size
                const by1 = t.y + t.size * 0.35
                return bx1 > x0 && bx0 < x1 && by1 > y0 && by0 < y1
              })
              if (hit.length) hit.forEach((t) => onRemoveChalkText(t.id))
            }
          }}
        />
        <ChalkTextLayer
          items={board.chalkText}
          editingId={editingChalk}
          interactive={tool === 'hand'}
          onStartEdit={(id) => setEditingChalk(id)}
          onCommit={(id, text) => {
            if (text.trim()) onUpdateChalkText(id, text)
            else onRemoveChalkText(id)
            setEditingChalk(null)
          }}
          onCancel={(id) => {
            onRemoveChalkText(id)
            setEditingChalk(null)
          }}
          onMove={onMoveChalkText}
          onStyle={onStyleChalkText}
        />

        {months.map((m) => (
          <div key={m.k} className="ruler" style={{ left: m.x }}>
            <i />
            <span>{m.k.replace('-', '.')}</span>
          </div>
        ))}
        <div className="ruler-line" />
        {frameBox && (
          <div
            className="board-frame"
            style={{
              left: frameBox.x,
              top: frameBox.y,
              width: frameBox.w,
              height: frameBox.h,
            }}
          >
            {/* 木框常驻：以前放大到 0.7 以上就淡出，看起来像「边框没了」 */}
            <span className="bf-bezel" />
            <span className="bf-tray" />
          </div>
        )}
        {/* 选中的形状：一个选框 + 两个拖拽手柄（和卡片/粉笔字同一套手感） */}
        {(() => {
          const sh = (board.chalkShapes ?? []).find((x) => x.id === selShape)
          if (!sh || tool !== 'hand') return null
          const cx = (sh.x1 + sh.x2) / 2
          const cy = (sh.y1 + sh.y2) / 2
          const bw = Math.max(44, Math.abs(sh.x2 - sh.x1))
          const bh = Math.max(44, Math.abs(sh.y2 - sh.y1))
          const sel = (fn: (s: ChalkShape) => ChalkShape) =>
            onUpdateChalkShape(sh.id, fn)
          const rot = (ev: PointerEvent, box: HTMLElement) => {
            const r = box.getBoundingClientRect()
            const ox = r.left + r.width / 2
            const oy = r.top + r.height / 2
            const a0 = Math.atan2(ev.clientY - oy, ev.clientX - ox)
            return { ox, oy, a0 }
          }
          return (
            <div
              className="shape-box"
              style={{
                left: cx - bw / 2,
                top: cy - bh / 2,
                width: bw,
                height: bh,
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <span
                className="sb-del"
                title="删除这个笔迹"
                onClick={() => {
                  onUpdateChalkShape(sh.id, () => null)
                  setSelShape(null)
                }}
              >
                ×
              </span>
              <span
                className="sb-rot"
                title="拖动旋转（双击归零）"
                onPointerDown={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  const box = (e.currentTarget as HTMLElement)
                    .parentElement as HTMLElement
                  const first = rot(e.nativeEvent, box)
                  const p0 = first.a0
                  const move = (ev: PointerEvent) => {
                    const a = Math.atan2(ev.clientY - first.oy, ev.clientX - first.ox)
                    sel((s) => rotShape(s, a - p0))
                    void p0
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
                  sel((s) => {
                    const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }
                    return {
                      ...s,
                      x1: c.x - (s.x2 - s.x1) / 2,
                      y1: c.y - (s.y2 - s.y1) / 2,
                      x2: c.x + (s.x2 - s.x1) / 2,
                      y2: c.y + (s.y2 - s.y1) / 2,
                    }
                  })
                }}
              />
              <span
                className="sb-grip"
                title="拖动改大小"
                onPointerDown={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  const len0 = Math.max(
                    1,
                    Math.hypot(sh.x2 - sh.x1, sh.y2 - sh.y1),
                  )
                  const sx = e.clientX
                  const sy = e.clientY
                  const move = (ev: PointerEvent) => {
                    const d = ev.clientX - sx + (ev.clientY - sy)
                    const k = Math.max(0.25, Math.min(3, 1 + d / (len0 || 120)))
                    sel((s) => scaleShapeAbs(s, len0, k))
                  }
                  const up = () => {
                    window.removeEventListener('pointermove', move)
                    window.removeEventListener('pointerup', up)
                  }
                  window.addEventListener('pointermove', move)
                  window.addEventListener('pointerup', up)
                }}
              />
            </div>
          )
        })()}

        {/* 形状工具的实时预览 */}
        {shape && (
          <svg
            className="shape-preview"
            style={{
              position: 'absolute',
              left: Math.min(shape.x1, shape.x2) - 40,
              top: Math.min(shape.y1, shape.y2) - 40,
              width: Math.abs(shape.x2 - shape.x1) + 80,
              height: Math.abs(shape.y2 - shape.y1) + 80,
              overflow: 'visible',
              pointerEvents: 'none',
              zIndex: 8,
            }}
          >
            {shape.k === 'ellipse' ? (
              <ellipse
                cx={Math.abs(shape.x2 - shape.x1) / 2 + 40}
                cy={Math.abs(shape.y2 - shape.y1) / 2 + 40}
                rx={Math.abs(shape.x2 - shape.x1) / 2}
                ry={Math.abs(shape.y2 - shape.y1) / 2}
                fill="none"
                stroke={color}
                strokeWidth={5}
                strokeDasharray="9 7"
                opacity={0.75}
              />
            ) : (
              <line
                x1={shape.x1 - Math.min(shape.x1, shape.x2) + 40}
                y1={shape.y1 - Math.min(shape.y1, shape.y2) + 40}
                x2={shape.x2 - Math.min(shape.x1, shape.x2) + 40}
                y2={shape.y2 - Math.min(shape.y1, shape.y2) + 40}
                stroke={color}
                strokeWidth={5}
                strokeDasharray="9 7"
                opacity={0.75}
                strokeLinecap="round"
              />
            )}
          </svg>
        )}

        {/* 黑板左上角：标题和要点，用粉笔字直接写在板上 */}
        {frameBox && (
          <div
            className="board-note"
            style={{
              left: frameBox.x + 96,
              top: frameBox.y + 84,
              width: Math.min(760, Math.max(420, frameBox.w * 0.34)),
              ['--note-scale' as string]: String(noteScale),
              fontFamily: board.noteFont
                ? (CHALK_FONTS.find((f) => f.id === board.noteFont)?.stack ??
                  'var(--chalk-hand)')
                : 'var(--chalk-hand)',
            }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            {titleEdit ? (
              <input
                className="bn-title-input"
                autoFocus
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onPointerDown={(e) => e.stopPropagation()}
                onBlur={() => {
                  onRenameBoard(board.id, titleDraft)
                  setTitleEdit(false)
                }}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Enter') {
                    onRenameBoard(board.id, titleDraft)
                    setTitleEdit(false)
                  }
                  if (e.key === 'Escape') setTitleEdit(false)
                }}
              />
            ) : (
              <div
                className="bn-title"
                title="双击改板名"
                onDoubleClick={(e) => {
                  e.stopPropagation()
                  setTitleDraft(board.title)
                  setTitleEdit(true)
                }}
              >
                {board.title}
              </div>
            )}
            <div className="bn-meta">
              {board.pins.length} 块证据 ·{' '}
              {
                board.relations.filter(
                  (r) =>
                    board.pins.some((p) => p.id === r.fromPin) &&
                    board.pins.some((p) => p.id === r.toPin),
                ).length
              }{' '}
              条连线
            </div>
            {board.aiBoard && board.aiBoard.lines.length > 0 && (
              <div className="bn-ai">
                <div className="bn-ai-head">
                  <span>AI 解读</span>
                  <button
                    className="bn-ai-refresh"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={onAiReadBoard}
                    disabled={boardAiBusy}
                    title="重新读一遍这块板"
                  >
                    {boardAiBusy ? '读…' : '刷新'}
                  </button>
                </div>
                <ul>
                  {board.aiBoard.lines.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              </div>
            )}
            {summaryEdit ? (
              <textarea
                ref={bnInputRef}
                className="bn-input"
                value={summaryDraft}
                autoFocus
                placeholder="一行一条，最多 8 条"
                onChange={(e) => setSummaryDraft(e.target.value)}
                onPointerDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Escape') setSummaryEdit(false)
                }}
              />
            ) : board.summary.length > 0 ? (
              <ul className="bn-list">
                {board.summary.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            ) : null}
            {!board.aiBoard && aiOn && !summaryEdit && (
              <button
                className="bn-ai-start"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={onAiReadBoard}
                disabled={boardAiBusy}
              >
                {boardAiBusy ? 'AI 正在读这块板…' : '让 AI 读一遍这块板'}
              </button>
            )}
            {boardAiErr && <p className="bn-ai-err">{boardAiErr}</p>}
            {aiRelErr && <p className="bn-ai-err">{aiRelErr}</p>}
            {sumErr && <p className="bn-ai-err">{sumErr}</p>}
            <select
              className="bn-font"
              value={board.noteFont ?? 'hand'}
              title="左边这些字用什么字体"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => onSetNoteFont(e.target.value)}
            >
              {CHALK_FONTS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <span
              className="bn-scale"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                title="字小一点"
                onClick={() => setNoteScale((v) => Math.max(0.6, +(v - 0.1).toFixed(2)))}
              >
                A−
              </button>
              <b>{Math.round(noteScale * 100)}%</b>
              <button
                title="字大一点"
                onClick={() => setNoteScale((v) => Math.min(2, +(v + 0.1).toFixed(2)))}
              >
                A+
              </button>
            </span>
            {!summaryEdit && (
              <button
                className="bn-edit"
                onClick={() => {
                  setSummaryDraft(board.summary.join('\n'))
                  setSummaryEdit(true)
                }}
              >
                {board.summary.length ? '改要点' : '＋ 写要点'}
              </button>
            )}
            {summaryEdit && (
              <div className="bn-acts">
                <button
                  onClick={() => {
                    /* 直接读 DOM 的值：不依赖 state 同步时机 */
                    const raw = bnInputRef.current?.value ?? summaryDraft
                    onSetBoardSummary(
                      raw
                        .split('\n')
                        .map((l) => l.trim())
                        .filter(Boolean)
                        .slice(0, 8),
                    )
                    setSummaryEdit(false)
                  }}
                >
                  存
                </button>
                <button onClick={() => setSummaryEdit(false)}>取消</button>
              </div>
            )}
          </div>
        )}

        <Strings
          pins={board.pins}
          relations={aiRels.length ? [...board.relations, ...aiRels] : board.relations}
          previewIds={aiRels.length ? new Set(aiRels.map((r) => r.id)) : undefined}
          onEditLabel={busy ? undefined : onEditRelLabel}
          dim={!!focusPin}
          selectedId={selectedRel}
          onSelect={busy ? undefined : onSelectRel}
        />
        <AnnoCtx.Provider
          value={{
            enabled: annoOn && !!focusPin && canAnnotate,
            color: annoColor,
            list: board.annotations,
            add: onAddAnnotation,
            remove: onRemoveAnnotation,
          }}
        >
        {board.pins.map((p) => {
          const e = evMap.get(p.evidenceId)
          if (!e) return null
          return (
            <Pin
              key={p.id}
              pin={p}
              evidence={e}
              focused={focusPin === p.id}
              maxed={cardMaxed && focusPin === p.id}
              subdued={!!focusPin && focusPin !== p.id}
              dragging={draggingPin === p.id}
              /* 永远可拖：新建的贴纸一出生就是聚焦态，
                 如果这里跟着关掉，刚放下的贴纸就再也拖不动了 */
              interactive
              onDbl={onPinDbl}
              onDown={onPinDown}
              onMove={onPinMove}
              onUp={onPinUp}
              onPlacement={onUpdatePlacement}
              onEditNote={onUpdateNoteText}
              onSaveDoc={onUpdateDocText}
              onSaveDocHtml={onUpdateDocHtml}
              winbar={
                focusPin === p.id && !playing
                  ? {
                      showTabs: aiOn && canSummarize(e),
                      tab: focusTab,
                      onTab: setFocusTab,
                      maxed: cardMaxed && focusPin === p.id,
                      onMax: onToggleCardMax,
                      onClose: () => onFocus(null),
                      onRemove: () => {
                        onRemovePin(p.id)
                        setChuteOpen(true)
                        onFocus(null)
                      },
                      onReplace: () => onReplaceEvidence(p.evidenceId),
                      title: e.source.domain
                        ? `${e.source.title} — ${e.source.domain}`
                        : e.source.title,
                    }
                  : undefined
              }
              summary={
                focusPin === p.id && aiOn && focusTab === 'summary'
                  ? (e.aiSummary ?? null)
                  : undefined
              }
              summaryBusy={aiBusy === e.id}
              summaryError={focusPin === p.id ? aiError : null}
              onRunSummary={() => onSummarize(e)}
              onReadLink={onReadLink}
              readingId={readingId}
              onSetView={onSetView}
              onAskEvidence={
                onAskEvidence
                  ? (q, h) => onAskEvidence(e, q, h)
                  : undefined
              }
            />
          )
        })}
        </AnnoCtx.Provider>

        {wire && wireStart && (
          <svg className="wire-live" width={1} height={1}>
            <path
              d={`M ${wireStart.x} ${wireStart.y} L ${wire.to.x} ${wire.to.y}`}
              className="wire-live-shadow"
            />
            <path
              d={`M ${wireStart.x} ${wireStart.y} L ${wire.to.x} ${wire.to.y}`}
              className="wire-live-line"
            />
            <circle cx={wire.to.x} cy={wire.to.y} r={5} className="wire-live-dot" />
          </svg>
        )}
      </Canvas>
      </div>

      {/* ---------------------------- 料槽（右侧栏） ---------------------------- */}
      {/* 聚焦一张纸时不隐藏料槽 —— 料槽是靠右的独立栏，打开卡片也还要往里扔东西 */}
      {tool === 'hand' && !playing && (
        <>
        {/* 开合按钮放在 aside 外面：aside 有 overflow:hidden，放里面收起后就点不到了 */}
        <button
          className={'cside-handle' + (chuteOpen ? '' : ' is-closed')}
          style={{ right: chuteOpen ? chuteW : 0 }}
          onClick={() => setChuteOpen((v) => !v)}
          title={chuteOpen ? '收起料槽' : '展开料槽'}
        >
          {chuteOpen ? '›' : '‹'}
        </button>
        <aside className={'cside' + (chuteOpen ? '' : ' is-closed')} style={{ width: chuteOpen ? chuteW : 0 }}>
          <div
            className="cside-grip"
            title="拖动调整宽度"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              gripRef.current = { x: e.clientX, w: chuteW }
            }}
            onPointerMove={(e) => {
              const g = gripRef.current
              if (!g) return
              setChuteW(Math.min(560, Math.max(220, g.w - (e.clientX - g.x))))
            }}
            onPointerUp={(e) => {
              gripRef.current = null
              e.currentTarget.releasePointerCapture(e.pointerId)
            }}
          />

          <div className="cside-inner">
            <header className="cside-head">
              <span className="cside-title">料槽</span>
              <span className="cside-count">{chuteItems.length}</span>
              {/* 「＋」以前的用途是从收件箱挑材料；现在素材跟着板走，
                  这张「＋」只剩"通往老收件箱"的含义，已移除。 */}
            </header>
            <div className="cside-list">
              {chuteItems.length === 0 && (
                <div className="cside-empty">
                  料槽是空的。
                  <br />
                  从板上「取下」的卡片会落到这里。
                  <br />
                  要加新东西，用右上角的 <b>＋ 导入文件</b>。
                </div>
              )}
              {chuteItems.map((e) => (
                <div
                  key={e.id}
                  className={'chip' + (ghost?.id === e.id ? ' is-pulling' : '')}
                  onPointerDown={(ev) => onChuteDown(ev, e.id)}
                  onPointerMove={onChuteMove}
                  onPointerUp={onChuteUp}
                  onPointerCancel={onChuteUp}
                >
                  <span className="chip-glyph" style={{ color: KIND_COLOR[e.kind] }}>
                    {KIND_GLYPH[e.kind]}
                  </span>
                  <span className="chip-title">{e.source.title}</span>
                  <span className="chip-date">{e.source.publishedAt}</span>
                  <button
                    className="chip-del"
                    title="从库里删掉"
                    onPointerDown={(ev) => ev.stopPropagation()}
                    onClick={(ev) => {
                      ev.stopPropagation()
                      onDeleteEvidence([e.id])
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <div className="cside-hint">按住拖到黑板上，松手即钉住</div>
            <div className="cside-capture">
              <div className="cc-title">存一个网址</div>
              <form
                className="cc-url"
                onSubmit={(ev) => {
                  ev.preventDefault()
                  const input = ev.currentTarget.elements.namedItem(
                    'u',
                  ) as HTMLInputElement | null
                  if (!input?.value.trim()) return
                  void onIngestUrl(input.value).then((ok) => {
                    if (ok) input.value = ''
                  })
                }}
              >
                <input
                  name="u"
                  type="url"
                  placeholder="https://…"
                  spellCheck={false}
                />
                <button type="submit">存</button>
              </form>
              {urlError && <p className="cc-err">{urlError}</p>}
              <p className="cc-note">
                只记网址，不抓正文（浏览器有跨域限制）。
                正文请用「打印 → 存 PDF」再拖进来。
              </p>
              <a
                ref={bmRef}
                className="cc-bm"
                draggable
                onClick={(e) => e.preventDefault()}
                title="拖到浏览器书签栏"
              >
                🔖 拖我到书签栏
              </a>
              <button className="cc-file" onClick={() => fileRef.current?.click()}>
                ＋ 电脑选文件
              </button>
              <input
                ref={fileRef}
                type="file"
                multiple
                hidden
                accept=".pdf,.md,.markdown,.txt,.docx,.pptx,.html,.htm,.png,.jpg,.jpeg,.gif,.webp,.avif,.svg"
                onChange={(ev) => {
                  const fs = ev.target.files
                  if (fs?.length) onFiles(fs)
                  ev.target.value = ''
                }}
              />
              <div className="cc-disk">
                <span className="cc-disk-label">原件另存</span>
                {diskFolder ? (
                  <button className="cc-disk-pick" onClick={onPickFolder}>
                    {diskFolder}/Spin 原件
                  </button>
                ) : canPickFolder ? (
                  <button className="cc-disk-pick is-empty" onClick={onPickFolder}>
                    选一个文件夹…
                  </button>
                ) : (
                  <span className="cc-disk-none">此浏览器不支持</span>
                )}
              </div>
              <ol className="cc-steps">
                <li>把上面这枚按钮拖进浏览器书签栏（只需一次）</li>
                <li>打开想收的网页</li>
                <li>点一下书签栏里的它 → 整页落进料槽</li>
              </ol>
            </div>
          </div>
        </aside>
        </>
      )}

      {/* ---------------------------- 连线类型 ---------------------------- */}
      {selectedRel &&
        (() => {
          const r = board.relations.find((x) => x.id === selectedRel)
          if (!r) return null
          const mid = relationMid(board.pins, r)
          if (!mid) return null
          const sc = toScreen(mid.x, mid.y)
          return (
            <div className="rel-picker" style={{ left: sc.x, top: sc.y }}>
              <div className="rp-head">这条线是什么</div>
              {KINDS.map((k) => (
                <button
                  key={k}
                  style={{
                    color: RELATION_COLOR[k],
                    borderColor:
                      r.kind === k ? RELATION_COLOR[k] : 'rgba(255,235,205,0.16)',
                  }}
                  onClick={() => onSetRelationKind(r.id, k)}
                >
                  {RELATION_LABEL[k]}
                </button>
              ))}
              <button
                style={{ color: '#e08a7c', borderColor: 'rgba(224,138,124,0.32)' }}
                onClick={() => {
                  onDeleteRelation(r.id)
                  onSelectRel(null)
                }}
              >
                删掉这条线
              </button>
            </div>
          )
        })()}

      {/* ---------------------------- 粉笔工具条 ---------------------------- */}
      {aiRels.length > 0 && (
        <div className="rel-preview">
          <header>
            <span>AI 建议的 {aiRels.length} 条关系</span>
            <button onClick={onDropRels} title="全部忽略">
              ×
            </button>
          </header>
          <ul>
            {aiRels.map((r) => {
              const from = evMap.get(board.pins.find((p) => p.id === r.fromPin)?.evidenceId ?? '')
              const to = evMap.get(board.pins.find((p) => p.id === r.toPin)?.evidenceId ?? '')
              return (
                <li key={r.id}>
                  <div className="rp-pair">
                    <span className="rp-t">{from?.source.title ?? '?'}</span>
                    <span className="rp-arrow">→</span>
                    <span className="rp-t">{to?.source.title ?? '?'}</span>
                  </div>
                  <div className="rp-why">{r.label}</div>
                  <div className="rp-acts">
                    <button onClick={() => onAdoptRel(r.id)}>采用</button>
                    <button className="rp-skip" onClick={onDropRels}>
                      忽略
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
          <div className="rp-foot">
            <button className="rp-all" onClick={onAdoptAllRels}>
              只采用连线
            </button>
            <button
              className="rp-all rp-all--lay"
              onClick={onAdoptAndLayout}
              title="清掉上一轮 AI 连的线和字，按这次的结果重新连、重新摆"
            >
              重新梳理并重排
            </button>
          </div>
        </div>
      )}

      {/* 打开一张纸时收起工具栏：那时不需要拖/写/贴，留着只添乱 */}
      <div
        className={
          'toolbar' + (playing || focusPin ? ' is-hidden' : '')
        }
      >
        {aiOn && (
          <>
            <button
              className="tb tb-ai"
              onClick={onSummarizeAll}
              disabled={sumBusy}
              data-tip="AI 概述：给板上每份材料写一句"
            >
              {sumBusy ? `${sumDone}/${sumTotal}` : '概述'}
            </button>
            <button
              className="tb tb-ai"
              onClick={onAiReadBoard}
              disabled={boardAiBusy}
              data-tip="AI 总结：这块板讲了什么"
            >
              {boardAiBusy ? '读…' : '总结'}
            </button>
            <button
              className="tb tb-ai"
              onClick={onSuggestRels}
              disabled={aiRelBusy}
              data-tip="AI 连线：材料之间的关联"
            >
              {aiRelBusy ? '找…' : '连线'}
            </button>
            <span className="tb-sep" />
          </>
        )}
        <button
          className={'tb' + (tool === 'hand' ? ' on' : '')}
          onClick={() => setTool('hand')}
          data-tip="移动 / 拖动黑板"
        >
          ✋
        </button>
        <span className="tb-sep" />
        <button
          className={'tb' + (tool === 'chalk' ? ' on' : '')}
          onClick={() => setTool('chalk')}
          data-tip="粉笔（自由画）"
        >
          ✎
        </button>
        <button
          className={'tb' + (tool === 'mark' ? ' on' : '')}
          onClick={() => setTool('mark')}
          data-tip="高亮（粗粉条）"
        >
          ▮
        </button>
        <button
          className={'tb' + (tool === 'erase' ? ' on' : '')}
          onClick={() => setTool('erase')}
          data-tip="黑板擦"
        >
          擦
        </button>
        <button
          className={'tb' + (tool === 'text' ? ' on' : '')}
          onClick={() => setTool('text')}
          data-tip="粉笔字（打字）"
        >
          T
        </button>
        <span className="tb-sep" />
        <button
          className={'tb' + (tool === 'arrow' ? ' on' : '')}
          onClick={() => setTool('arrow')}
          data-tip="箭头"
        >
          ↗
        </button>
        <button
          className={'tb' + (tool === 'line' ? ' on' : '')}
          onClick={() => setTool('line')}
          data-tip="直线"
        >
          ／
        </button>
        <button
          className={'tb' + (tool === 'ellipse' ? ' on' : '')}
          onClick={() => setTool('ellipse')}
          data-tip="圆 / 椭圆"
        >
          ○
        </button>
        <select
          className="tb tb-font"
          value={chalkFont}
          onChange={(e) => onChalkFont(e.target.value)}
          onPointerDown={(e) => e.stopPropagation()}
          data-tip="黑板字体"
        >
          {chalkFonts.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        <button
          className="tb tb-sticky"
          onClick={() => {
            onCreateSticky(camera.x, camera.y)
            setTool('hand')
          }}
          data-tip="新建贴纸（短信息）"
        >
          ＋贴纸
        </button>
        <button
          className="tb tb-note"
          onClick={() => {
            onCreateNote(camera.x, camera.y)
            setTool('hand')
          }}
          data-tip="新建长文笔记（markdown，可写长内容）"
        >
          ＋笔记
        </button>
        {(tool === 'chalk' || tool === 'mark' || tool === 'text') && (
          <>
            <span className="tb-sep" />
            {CHALK_COLORS.map((c) => (
              <button
                key={c}
                className={'sw' + (color === c ? ' on' : '')}
                style={{ background: c }}
                onClick={() => setColor(c)}
                aria-label={'颜色 ' + c}
              />
            ))}
          </>
        )}
        {(board.chalk.length > 0 || board.chalkText.length > 0) && (
          <>
            <span className="tb-sep" />
            <button className="tb wide" onClick={onClearChalk} title="清空粉笔">
              清空
            </button>
          </>
        )}
      </div>

      {/* 板的右上角：唯一的导入入口（素材跟着板走，不再有收件箱） */}
      {!playing && (
        <div className="board-import">
          <button
            className="bi-main"
            onClick={() => setImportMenu((v) => !v)}
            title="把东西导入这块板"
          >
            ＋ 导入文件
          </button>
          {importMenu && (
            <>
              <div
                className="bi-veil"
                onClick={() => setImportMenu(false)}
              />
              <div className="bi-menu">
                <button onClick={() => { setImportMenu(false); fileRef.current?.click() }}>
                  📄 电脑上的文件…
                </button>
                <button
                  onClick={() => {
                    setImportMenu(false)
                    const u = window.prompt('粘贴网址（只存链接，正文请在浏览器里看）')
                    if (u) void onIngestUrl(u)
                  }}
                >
                  🔗 存一个网址…
                </button>
                <button
                  onClick={() => {
                    setImportMenu(false)
                    onOpenVault?.()
                  }}
                >
                  🗂 从 Obsidian 库导入…
                </button>
                <span className="bi-sep" />
                <button onClick={() => { setImportMenu(false); onRefreshLibrary() }}>
                  🔄 刷新库目录
                  {libName ? '' : '（未设置）'}
                </button>
                <button
                  onClick={() => {
                    setImportMenu(false)
                    onToggleLibCopy()
                  }}
                >
                  {libCopy
                    ? '📥 额外在库目录留副本：开'
                    : '📥 额外在库目录留副本：关'}
                </button>
                <span className="bi-hint">
                  浏览器里始终存一份（显示、搜索、AI 要用）；
                  这个开关只管"磁盘上要不要再多一份能看到的副本"。
                </span>
                <button onClick={() => { setImportMenu(false); onChooseLibrary() }}>
                  📁 {libName ? `库目录：${libName}` : '设置 Spin 库目录…'}
                </button>
                <span className="bi-sep" />
                <button onClick={() => { setImportMenu(false); onExportBoard() }}>
                  📤 导出这块板 .spinboard
                </button>
                <button onClick={() => { setImportMenu(false); onImportBoardFile() }}>
                  📥 导入 .spinboard…
                </button>
                <span className="bi-sep" />
                <button onClick={() => { setImportMenu(false); onBackupWorkspace() }}>
                  💾 备份整个工作区 .spinwork
                </button>
                <button onClick={() => { setImportMenu(false); onImportWorkFile() }}>
                  📥 导入工作区（合并）…
                </button>
              </div>
            </>
          )}
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".pdf,.md,.markdown,.txt,.docx,.pptx,.html,.htm,.png,.jpg,.jpeg,.gif,.webp,.avif,.svg"
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files ?? [])
              if (files.length) void onIngest(files)
              e.target.value = ''
            }}
          />
        </div>
      )}

      <div className={'zoombar' + (playing ? ' is-hidden' : '')}>
        <button onClick={() => zoomBy(0.8)} title="缩小">
          −
        </button>
        <span>{Math.round(camera.z * 100)}%</span>
        <button onClick={() => zoomBy(1.25)} title="放大">
          ＋
        </button>
        <button className="wide" onClick={overview} title="看到整块黑板">
          全览
        </button>
      </div>

      {/* 标注条：只在打开态出现 */}
      {focusPin && !playing && (
        <div className={'anno-bar' + (annoOn ? ' is-on' : '')}>
          <button
            className={'ab-toggle' + (annoOn ? ' on' : '')}
            disabled={!canAnnotate}
            onClick={() => setAnnoOn((v) => !v)}
            title={
              canAnnotate
                ? '打开后在这里做高亮'
                : '抓来的网页是跨源隔离的，这一页不支持标注'
            }
          >
            <span className="ab-pen" />
            {annoOn ? '标注中' : '标注'}
          </button>
          {!canAnnotate && (
            <span className="ab-hint">抓来的网页跨源隔离，不支持标注</span>
          )}
          {annoOn && canAnnotate && (
            <>
              <span className="ab-sep" />
              {ANNO_COLORS.map((c) => (
                <button
                  key={c.key}
                  className={
                    'ab-dot' + (annoColor === c.key ? ' on' : '')
                  }
                  style={{ '--c': c.css } as CSSProperties}
                  onClick={() => setAnnoColor(c.key)}
                  title={c.label}
                />
              ))}
              <span className="ab-sep" />
              <span className="ab-hint">
                {board.annotations.some((a) => a.pinId === focusPin)
                  ? `已标 ${board.annotations.filter((a) => a.pinId === focusPin).length} 处 · `
                  : ''}
                拖框圈选 · 点高亮删除 · ⌘Z 撤销
              </span>
            </>
          )}
        </div>
      )}

      {/* 录制指示：正在被记进这一轮的路径 */}
      {focusPin && !playing && visitCount > 0 && (
        <div className="rec-badge">
          <i />
          已走 {visitCount} 处
        </div>
      )}

      {/* 这一轮讲完了：存成脚本 */}
      {!focusPin && !playing && visitCount >= 2 && (
        <div className="save-track">
          <span className="st-dot" />
          <button className="st-main" onClick={onSaveTrack}>
            这一轮走了 {visitCount} 处 —— 存成脚本
          </button>
          <button className="st-x" onClick={onDismissVisits} title="不要了">
            ✕
          </button>
        </div>
      )}

      {/* 脚本列表 */}
      {!playing && board.tracks.length > 0 && (
        <div className="track-wrap">
          <button
            className={'track-btn' + (trackMenu ? ' on' : '')}
            onClick={() => setTrackMenu((v) => !v)}
          >
            脚本 {board.tracks.length} ▾
          </button>
          {trackMenu && (
            <>
              <div className="track-veil" onClick={() => setTrackMenu(false)} />
              <div className="track-menu">
                {board.tracks.map((t, i) => (
                  <div className="tm-row" key={t.name + i}>
                    <span className="tm-name">{t.name}</span>
                    <span className="tm-meta">{t.steps.length} 步</span>
                    <button
                      className="tm-play"
                      onClick={() => {
                        setTrackMenu(false)
                        onPlayTrack(i)
                      }}
                      title="回放"
                    >
                      ▶
                    </button>
                    <button
                      className="tm-del"
                      onClick={() => onDeleteTrack(i)}
                      title="删除"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* 回放进度 */}
      {playing && (
        <div className="play-bar">
          <span className="pb-step">
            {playing.step + 1} / {playing.total}
          </span>
          <div className="pb-track">
            <i style={{ width: `${((playing.step + 1) / playing.total) * 100}%` }} />
          </div>
          <button className="pb-stop" onClick={onStopPlay}>
            停止 <kbd>Esc</kbd>
          </button>
        </div>
      )}

      <svg className="chalk-defs" width="0" height="0" aria-hidden>
        <defs>
          <filter id="chalkify" x="-12%" y="-20%" width="124%" height="140%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.9"
              numOctaves="3"
              seed="11"
              result="n"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="n"
              scale="1.25"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>
      </svg>

      <div className={'zoom-hint' + (playing ? ' is-hidden' : '')}>
        {strokeMode
          ? '按住拖动即可书写 · 再点 ✋ 回到移动'
          : textMode
            ? '点空白处开始打字（Enter 确认）· 双击已有粉笔字可改'
            : '双击证据 → 镜头推近；双击空白 → 退回'}
      </div>
    </div>
  )
}

/** 绕中心旋转形状 */
function rotShape(s: ChalkShape, a: number): ChalkShape {
  const cx = (s.x1 + s.x2) / 2
  const cy = (s.y1 + s.y2) / 2
  const px = (x: number, y: number) => ({
    x: cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a),
    y: cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a),
  })
  const A = px(s.x1, s.y1)
  const B = px(s.x2, s.y2)
  return { ...s, x1: A.x, y1: A.y, x2: B.x, y2: B.y }
}


/** 按基准长度缩放到 k 倍（拖拽时用，避免累积误差） */
function scaleShapeAbs(s: ChalkShape, baseLen: number, k: number): ChalkShape {
  const cx = (s.x1 + s.x2) / 2
  const cy = (s.y1 + s.y2) / 2
  const cur = Math.hypot(s.x2 - s.x1, s.y2 - s.y1) || 1
  const target = baseLen * k
  const f = target / cur
  return {
    ...s,
    x1: cx + (s.x1 - cx) * f,
    y1: cy + (s.y1 - cy) * f,
    x2: cx + (s.x2 - cx) * f,
    y2: cy + (s.y2 - cy) * f,
  }
}
