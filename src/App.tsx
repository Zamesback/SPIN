import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import BoardView from './BoardView'
import BoardGallery from './BoardGallery'
import Search from './Search'
import ChatPanel, { type ChatMsg } from './ChatPanel'
import { toggleFullscreen, useIsFullscreen } from './fullscreen'
import { layoutByRelations } from './layout'
import VaultPicker from './VaultPicker'
import {
  canUseLibrary,
  listBoardDir,
  loadLibrary,
  pickLibrary,
  removeBoardDir,
  renameBoardDir,
  writeToBoardDir,
} from './library'
import {
  canUseVault,
  frontmatterOf,
  listNotes,
  loadVault,
  pickVault,
  readNote,
  stripFrontmatter,
  type VaultNote,
} from './vault'
import { RELATION_LABEL } from './kindMeta'
import { applyChalkFont, CHALK_FONTS, currentChalkFont } from './fonts'
import {
  boardContext,
  cardSummary,
  compactChat,
  chatWithActions,
  type AiAction,
} from './ai'
import Inbox from './Inbox'
import Inspector from './Inspector'
import Reader from './Reader'
import {
  buildBookmarklet,
  evidenceFromCapture,
  hashOf,
  migrateInlineCaptures,
  type CapturePayload,
} from './capture'
import { downloadBlob, exportSpinboard, readSpinboard } from './spinboard'
import { exportWorkspace, readWorkspace } from './workspace'
import { evidenceFromFiles } from './fileIngest'
import { getAsset } from './assets'
import { docxText, pptxText } from './officeText'
import { folderName, pickFolder, saveOriginal } from './disk'
import { deleteAsset, hashBuffer, idbRef, putAsset } from './assets'
import {
  aiReady,
  askAboutEvidence,
  suggestRelations,
  getAiConfig,
  summarize,
  summarizeBoard,
} from './ai'
import { extractText } from './extractText'
import AiSettings from './AiSettings'

import {
  loadWorkspace,
  newBoardId,
  normalizeBoard,
  saveWorkspace,
} from './storage'
import {
  LIBRARY,
  cameraToBox,
  cameraToFit,
  cameraToFocus,
  contentBox,
  cameraToRect,
  readerRect,
  READER_PAD,
  rotationOf,
  sizeOf,
  spread,
} from './data'
import { newAnnoId } from './annotate'
import type {
  AnnotationColor,
  Board,
  Camera,
  ChalkStroke,
  ChalkText,
  ChalkShape,
  Pinned,
  Evidence,
  FocusVisit,
  Relation,
  RelationKind,
} from './types'

type View = 'home' | 'inbox' | 'board'

const MAX_FIT = 0.9
const CHUTE_INSET = 240
/** 底部料槽占掉的高度 */
const DRAWER_H = 88
const MIN_VISITS = 2
const HOLD_MIN = 1600
const HOLD_MAX = 6000
const HOLD_LAST = 3200

const fitView = (pins: Board['pins'], maxZ = MAX_FIT) =>
  cameraToFit(
    pins,
    maxZ,
    window.innerWidth - CHUTE_INSET,
    window.innerHeight - 52 - DRAWER_H,
  )

/** 画布可用区域（扣掉项目栏） */
const areaW = () => {
  const r = document.querySelector('.canvas-area')?.getBoundingClientRect()
  return r && r.width > 200 ? r.width : window.innerWidth
}
const areaH = () => {
  const r = document.querySelector('.canvas-area')?.getBoundingClientRect()
  return r && r.height > 200 ? r.height : window.innerHeight - 52
}

/** 全览用：连同黑板外框一起装进画面 */
/* 板子比窗口大得多，所以「刚好装下整块板」会缩得太狠。
   进去的时候给一个最低缩放，让人看得清字，剩下的靠平移 */
const fitBoard = (b: Board, maxZ = MAX_FIT, minZ = 0.52) => {
  const cam = cameraToBox(contentBox(b), maxZ)
  return cam.z >= minZ ? cam : { ...cam, z: minZ }
}

const maxZ = (b: Board) => Math.max(0, ...b.pins.map((p) => p.placement.z))

const defaultSelection = () =>
  new Set(
    LIBRARY.filter((e) => e.id !== 'ev-timeline' && e.id !== 'ev-photo').map(
      (e) => e.id,
    ),
  )

const emptyBoard = (title: string): Board => ({
  id: newBoardId(),
  title,
  template: 'blank',
  pins: [],
  relations: [],
  tray: [],
  tracks: [],
  chalk: [],
  chalkText: [],
    chalkShapes: [],
  annotations: [],
  summary: [],
  camera: { x: 0, y: 0, z: 1 },
})

export default function App() {
  const [restored] = useState(() => loadWorkspace())

  const [boards, setBoards] = useState<Board[]>(restored?.boards ?? [])
  const [currentId, setCurrentId] = useState<string | null>(
    restored?.currentId ?? null,
  )
  const currentIdRef = useRef<string | null>(currentId)
  currentIdRef.current = currentId

  /* 起始页永远是板画廊 —— 收件箱是一个独立的地方，不抢入口 */
  const [view, setView] = useState<View>('home')
  const [selected, setSelected] = useState<Set<string>>(() =>
    restored?.selected?.length ? new Set(restored.selected) : defaultSelection(),
  )
  const [library, setLibrary] = useState<Evidence[]>(() =>
    restored?.library && restored.library.length ? restored.library : LIBRARY,
  )
  const evMap = useMemo(() => new Map(library.map((e) => [e.id, e])), [library])
  const [camera, setCamera] = useState<Camera>(
    restored?.camera ?? { x: 0, y: 0, z: 1 },
  )
  const [smooth, setSmooth] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [fileMenu, setFileMenu] = useState(false)
  const fileInput = useRef<HTMLInputElement | null>(null)
  const workInput = useRef<HTMLInputElement | null>(null)

  const [focusPin, setFocusPin] = useState<string | null>(null)
  /* 卡片放大到应用边界（绿灯），跟「整窗全屏」是两件事 */
  const [focusMax, setFocusMax] = useState(false)
  const [peek, setPeek] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [visits, setVisits] = useState<FocusVisit[]>([])
  /* 走位录制（自动记「第一步、第二步…」）先停用：
     它会持续往板上加东西，而这一轮我们只想要干净的画板。
     要恢复把 RECORD_VISITS 改成 true 即可。 */
  const RECORD_VISITS = false
  const [playing, setPlaying] = useState<{ track: number; step: number } | null>(null)
  const [selectedRel, setSelectedRel] = useState<string | null>(null)
  const [dropping, setDropping] = useState(false)
  /* BoardView 在 dragOver 时把落点的世界坐标写进来，drop 时用它钉卡 */
  const dropWorldRef = useRef<{ x: number; y: number } | null>(null)

  /* ---------------------------- Spin 库目录 ---------------------------- */
  const [libName, setLibName] = useState<string | null>(null)
  /* 导入时是否往库目录再写一份副本。默认关 —— 只留浏览器里那一份。 */
  const [libCopy, setLibCopy] = useState<boolean>(() => {
    try {
      return localStorage.getItem('spin.lib.copy') === '1'
    } catch {
      return false
    }
  })
  const toggleLibCopy = useCallback(() => {
    setLibCopy((v) => {
      const next = !v
      try {
        localStorage.setItem('spin.lib.copy', next ? '1' : '0')
      } catch {
        /* ignore */
      }
      setToast(next ? '导入时会复制一份到库目录' : '导入时不再复制（只存浏览器里）')
      return next
    })
  }, [])

  useEffect(() => {
    if (!canUseLibrary()) return
    void loadLibrary().then((v) => v && setLibName(v.name))
  }, [])

  const chooseLibrary = useCallback(async () => {
    try {
      const v = await pickLibrary()
      if (!v) return
      setLibName(v.name)
      setToast(`库目录已设为「${v.name}」`)
    } catch (err) {
      setToast('设置失败：' + (err as Error).message)
    }
  }, [])


  const [aiOpen, setAiOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const isFull = useIsFullscreen()
  const [chalkFont, setChalkFont] = useState(currentChalkFont)
  useEffect(() => {
    applyChalkFont(chalkFont)
  }, [chalkFont])
  const [pickTrayOpen, setPickTrayOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [chatBusy, setChatBusy] = useState(false)
  const [chatErr, setChatErr] = useState<string | null>(null)
  const [aiOn, setAiOnRaw] = useState(
    () => aiReady() && localStorage.getItem('spin.ai.on') !== '0',
  )
  const setAiOn = useCallback((on: boolean) => {
    setAiOnRaw(on)
    try {
      localStorage.setItem('spin.ai.on', on ? '1' : '0')
    } catch {
      /* 存不下就算了 */
    }
  }, [])
  /* 默认收起：进来先看黑板，需要时再点箭头展开 */
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [aiBusy, setAiBusy] = useState<string | null>(null)
  const [aiError, setAiError] = useState<string | null>(null)

  const board = useMemo(
    () => boards.find((b) => b.id === currentId) ?? null,
    [boards, currentId],
  )

  const beforeFocus = useRef<Camera | null>(null)
  const playingRef = useRef(false)
  playingRef.current = playing !== null

  const pastRef = useRef<Board[]>([])
  const futureRef = useRef<Board[]>([])
  const dragSnap = useRef<Board | null>(null)

  const record = (b: Board) => {
    pastRef.current.push(b)
    if (pastRef.current.length > 80) pastRef.current.shift()
    futureRef.current = []
  }

  const setCurrent = useCallback((fn: (b: Board) => Board) => {
    const id = currentIdRef.current
    setBoards((bs) => bs.map((b) => (b.id === id ? fn(b) : b)))
  }, [])

  const commit = useCallback((fn: (b: Board) => Board) => {
    /* 必须在 setBoards 的回调里取"最新"的板：
       同一个事件里连续提交两次（比如先加用户消息、再加 AI 回复），
       用闭包里的 boards 会让第二次覆盖掉第一次。 */
    let recorded: Board | null = null
    setBoards((bs) => {
      const id = currentIdRef.current
      const b = bs.find((x) => x.id === id)
      if (!b) return bs
      const nb = fn(b)
      if (nb === b) return bs
      recorded = b
      return bs.map((x) => (x.id === b.id ? nb : x))
    })
    if (recorded) record(recorded)
  }, [])

  /* 对话跟着板走：读 board.chat，写回 board.chat（因此也会进 .spinwork） */
  const chatMsgs: ChatMsg[] = useMemo(
    () =>
      ((board?.chat ?? []) as ChatMsg[]).map((m) => ({
        role: m.role,
        content: m.content,
      })),
    [board?.chat],
  )
  const setChatMsgs = useCallback(
    (next: ChatMsg[] | ((prev: ChatMsg[]) => ChatMsg[])) => {
      /* 必须在 commit 里读"当前板"的 chat：
         一次发送里会连续 set 两次（先用户消息、后 AI 回复），
         用闭包里的旧 board.chat 会让第二次覆盖掉第一次 → 用户的问题消失。 */
      commit((b) => {
        const cur = ((b.chat ?? []) as ChatMsg[]).slice()
        const val = typeof next === 'function' ? next(cur) : next
        return { ...b, chat: val.slice(-200) }
      })
    },
    [commit],
  )

  /** 快接近上限时，把最老的一段对话压成要点（保留最近 20 条原文） */
  const maybeCompactChat = useCallback(async () => {
    const all = ((boards.find((x) => x.id === currentIdRef.current)?.chat ??
      []) as ChatMsg[])
    if (all.length < 60) return
    const cut = all.length - 20
    const old = all.slice(0, cut)
    if (!old.length) return
    try {
      setToast('对话较长，正在压缩前面的内容…')
      const digest = await compactChat(
        old.map((m) => ({ role: m.role, content: m.content })),
      )
      const summaryMsg: ChatMsg = {
        role: 'assistant',
        content: `（以下是前面 ${old.length} 条对话的压缩摘要）\n\n${digest}`,
      }
      commit((b) => ({
        ...b,
        chat: [
          { role: summaryMsg.role, content: summaryMsg.content, compacted: true },
          ...(b.chat ?? []).slice(cut),
        ],
      }))
      setToast('已压缩前面的对话')
    } catch {
      /* 压缩失败不影响正常聊天 */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boards, commit])

  /* 老数据迁移：以前是全局 spin.chat.v1，第一次打开时并进当前板 */
  useEffect(() => {
    if (!board) return
    if ((board.chat ?? []).length) return
    try {
      const raw = localStorage.getItem('spin.chat.v1')
      if (!raw) return
      const arr = JSON.parse(raw) as ChatMsg[]
      if (!Array.isArray(arr) || !arr.length) return
      commit((b) => ({ ...b, chat: arr.slice(-200) }))
      localStorage.removeItem('spin.chat.v1')
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board?.id])
  const beginHistory = useCallback(() => {
    dragSnap.current = boards.find((x) => x.id === currentIdRef.current) ?? null
  }, [boards])

  const commitHistory = useCallback(() => {
    const snap = dragSnap.current
    dragSnap.current = null
    const now = boards.find((x) => x.id === currentIdRef.current)
    if (snap && now && snap !== now) record(snap)
  }, [boards])

  const undo = useCallback(() => {
    const prev = pastRef.current.pop()
    const now = boards.find((x) => x.id === currentIdRef.current)
    if (!prev || !now) return
    futureRef.current.push(now)
    setBoards((bs) => bs.map((x) => (x.id === now.id ? prev : x)))
    setFocusPin(null)
    setSelectedRel(null)
  }, [boards])

  const redo = useCallback(() => {
    const next = futureRef.current.pop()
    const now = boards.find((x) => x.id === currentIdRef.current)
    if (!next || !now) return
    pastRef.current.push(now)
    setBoards((bs) => bs.map((x) => (x.id === now.id ? next : x)))
    setSelectedRel(null)
  }, [boards])

  const userCam = useCallback(
    (c: Camera) => {
      setSmooth(false)
      setCamera(c)
      if (focusPin && c.z < 0.5) setFocusPin(null)
    },
    [focusPin],
  )

  const flyCam = useCallback((c: Camera) => {
    setSmooth(true)
    requestAnimationFrame(() => setCamera(c))
  }, [])

  const resetViewState = () => {
    setFocusPin(null)
    setPlaying(null)
    setVisits([])
    setSelectedRel(null)
    setPeek(null)
    pastRef.current = []
    futureRef.current = []
    beforeFocus.current = null
  }

  /* ---------------------------- 多板 ---------------------------- */

  const switchBoard = useCallback(
    (id: string) => {
      if (id === currentIdRef.current) return
      const target = boards.find((b) => b.id === id)
      if (!target) return
      const prevId = currentIdRef.current
      setBoards((bs) => bs.map((b) => (b.id === prevId ? { ...b, camera } : b)))
      setCurrentId(id)
      resetViewState()
      setView('board')
      flyCam(target.camera ?? { x: 0, y: 0, z: 1 })
    },
    [boards, camera, flyCam],
  )

  const addAndGoToBoard = useCallback(
    (b: Board) => {
      const prevId = currentIdRef.current
      setBoards((bs) => [
        ...bs.map((x) => (x.id === prevId ? { ...x, camera } : x)),
        b,
      ])
      setCurrentId(b.id)
      resetViewState()
      setView('board')
      const cam = fitBoard(b)
      setCamera({ ...cam, z: cam.z * 1.5 })
      /* 画布要等这一帧挂上去才能量到真实可用区，所以镜头在里面再算一次 */
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const target = fitBoard(b)
          flyCam(target)
        }),
      )
    },
    [camera, flyCam],
  )

  const newBoard = useCallback(() => {
    addAndGoToBoard(emptyBoard('新的板'))
  }, [addAndGoToBoard])

  const renameBoard = useCallback(
    (id: string, title: string) => {
      const t = title.trim()
      if (!t) return
      const old = boards.find((x) => x.id === id)
      setBoards((bs) => bs.map((x) => (x.id === id ? { ...x, title: t } : x)))
      /* 目录跟着改名（不在库模式 / 改名失败都不影响用） */
      if (libName && old && old.title !== t) {
        void renameBoardDir(old.title, t)
      }
    },
    [boards, libName],
  )

  const deleteBoard = useCallback((id: string) => {
    const b = boards.find((x) => x.id === id)
    if (!b) return
    const owned = library.filter((e) => e.boardId === b.id)
    if (
      !window.confirm(
        `删除「${b.title}」？\n\n这块板的 ${owned.length} 份素材会一起删掉（含原件）。\n` +
          '素材现在是跟着板走的，删了就找不回来了。',
      )
    )
      return
    if (libName) void removeBoardDir(b.title)
    if (owned.length) {
      for (const e of owned) if (e.asset.hash) void deleteAsset(e.asset.hash)
      setLibrary((lib) => lib.filter((e) => e.boardId !== b.id))
    }
    const left = boards.filter((x) => x.id !== id)
    setBoards(left)
    const stillHere = left.some((x) => x.id === currentIdRef.current)
    const next = stillHere
      ? left.find((x) => x.id === currentIdRef.current)!
      : (left[0] ?? null)
    setCurrentId(next?.id ?? null)
    resetViewState()
    if (!next) setView('inbox')
    else if (!stillHere) flyCam(next.camera ?? { x: 0, y: 0, z: 1 })
  }, [boards, flyCam])

  /* ---------------------------- 摊开 ---------------------------- */

  const doSpread = () => {
    const all = new Map<string, Evidence>()
    for (const e of LIBRARY) all.set(e.id, e)
    for (const e of library) all.set(e.id, e)
    const picked = [...all.values()].filter((e) => selected.has(e.id))
    if (!picked.length) return
    const b = spread(picked, '青禾资本 × 澜石科技 · 关联交易')
    b.id = newBoardId()
    b.camera = fitBoard(b)
    addAndGoToBoard(b)
  }

  /** 卡片在「常规窗口」和「撑满应用」之间切换 */
  const toggleCardMax = useCallback(() => {
    const pin = board?.pins.find((p) => p.id === focusPin)
    if (!pin) return
    const next = !focusMax
    setFocusMax(next)
    if (next) {
      /* 撑满应用：镜头对准这张纸的中心，缩放 1:1 —— 卡片尺寸等于画布区，正好铺满 */
      const cx = pin.placement.x + pin.placement.w / 2
      const cy = pin.placement.y + pin.placement.h / 2
      flyCam({ x: cx, y: cy, z: 1 })
    } else {
      const ev = evMap.get(pin.evidenceId)
      flyCam(cameraToRect(readerRect(pin, ev), 1.3, areaW(), areaH(), READER_PAD))
    }
  }, [board, focusPin, focusMax, flyCam, evMap])

  /* ---------------------------- 打开 ---------------------------- */

  const focus = useCallback(
    (pinId: string | null) => {
      if (!board) return
      if (playingRef.current) return
      if (pinId === null) {
        setFocusPin(null)
        setFocusMax(false)
        flyCam(beforeFocus.current ?? fitBoard(board))
        beforeFocus.current = null
        return
      }
      if (!focusPin) beforeFocus.current = camera
      window.getSelection()?.removeAllRanges()
      const pin = board.pins.find((p) => p.id === pinId)
      const ev = pin ? evMap.get(pin.evidenceId) : undefined
      const cam = pin
        ? focusMax
          ? { x: 0, y: 0, z: 1 }
          : cameraToRect(readerRect(pin, ev), 1.3, areaW(), areaH(), READER_PAD)
        : cameraToFocus(board.pins, [pinId], 1.7)
      setFocusPin(pinId)
      flyCam(cam)
      if (RECORD_VISITS)
        setVisits((v) => [...v, { pinId, camera: cam, at: Date.now() }])
    },
    [board, focusPin, camera, flyCam, evMap],
  )

  /* ---------------------------- 脚本 ---------------------------- */

  const saveTrack = useCallback(() => {
    if (!board || visits.length < MIN_VISITS) return
    const steps = visits.map((v, i) => {
      const next = visits[i + 1]
      const hold = next
        ? Math.min(HOLD_MAX, Math.max(HOLD_MIN, next.at - v.at))
        : HOLD_LAST
      return { focus: [v.pinId], camera: v.camera, hold }
    })
    const stamp = new Date().toLocaleString('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
    commit((b) => ({
      ...b,
      tracks: [
        ...b.tracks,
        { name: `讲述 ${b.tracks.length + 1} · ${stamp}`, steps },
      ],
    }))
    setVisits([])
  }, [board, visits, commit])

  const dismissVisits = useCallback(() => setVisits([]), [])

  const playTrack = useCallback((i: number) => {
    setPlaying({ track: i, step: 0 })
  }, [])

  const stopPlay = useCallback(() => {
    setPlaying(null)
    setFocusPin(null)
    if (board) flyCam(fitView(board.pins))
  }, [board, flyCam])

  const deleteTrack = useCallback(
    (i: number) => {
      commit((b) => ({ ...b, tracks: b.tracks.filter((_, k) => k !== i) }))
      setPlaying(null)
    },
    [commit],
  )

  useEffect(() => {
    if (!playing || !board) return
    const track = board.tracks[playing.track]
    const step = track?.steps[playing.step]
    if (!track || !step) {
      setPlaying(null)
      return
    }
    setFocusPin(step.focus[0] ?? null)
    flyCam(step.camera)
    const last = playing.step + 1 >= track.steps.length
    const id = window.setTimeout(() => {
      if (last) {
        setPlaying(null)
        setFocusPin(null)
        flyCam(fitView(board.pins))
      } else {
        setPlaying((p) => (p ? { track: p.track, step: p.step + 1 } : null))
      }
    }, step.hold ?? HOLD_LAST)
    return () => window.clearTimeout(id)
  }, [playing, board, flyCam])

  /* ---------------------------- 编辑 ---------------------------- */

  /** 改旋转 / 改尺寸（贴纸的摆放编辑） */
  const updatePlacement = useCallback(
    (
      pinId: string,
      patch: { rotation?: number; scale?: number; w?: number; h?: number },
    ) => {
      commit((b) => {
        const p = b.pins.find((t) => t.id === pinId)
        if (!p) return b
        const next = { ...p.placement }
        if (patch.rotation !== undefined) next.rotation = patch.rotation
        /* 绝对宽高优先（拖拽缩放手柄）；scale 是给按钮用的，按**当前尺寸**乘，
           以前用 w/200 当基准，反复点击会算歪、越点越大 */
        if (patch.w !== undefined && patch.h !== undefined) {
          next.w = Math.round(Math.min(1600, Math.max(90, patch.w)))
          next.h = Math.round(Math.min(1400, Math.max(70, patch.h)))
        } else if (patch.scale !== undefined) {
          const k = Math.min(4, Math.max(0.2, patch.scale))
          next.w = Math.round(Math.min(1600, Math.max(90, p.placement.w * k)))
          next.h = Math.round(Math.min(1400, Math.max(70, p.placement.h * k)))
        }
        return {
          ...b,
          pins: b.pins.map((t) => (t.id === pinId ? { ...t, placement: next } : t)),
        }
      })
    },
    [commit, evMap],
  )

  const movePin = useCallback(
    (pinId: string, x: number, y: number) => {
      setCurrent((b) => {
        const p = b.pins.find((t) => t.id === pinId)
        if (!p) return b
        if (
          Math.abs(p.placement.x - x) < 0.4 &&
          Math.abs(p.placement.y - y) < 0.4
        )
          return b
        return {
          ...b,
          pins: b.pins.map((t) =>
            t.id === pinId ? { ...t, placement: { ...t.placement, x, y } } : t,
          ),
        }
      })
    },
    [setCurrent],
  )

  const bringFront = useCallback(
    (pinId: string) => {
      setCurrent((b) => {
        const top = maxZ(b) + 1
        return {
          ...b,
          pins: b.pins.map((p) =>
            p.id === pinId ? { ...p, placement: { ...p.placement, z: top } } : p,
          ),
        }
      })
    },
    [setCurrent],
  )

  /** 料槽 = 这块板自己的待钉托盘 */
  const toggleTray = useCallback(
    (evidenceId: string) => {
      commit((b) => ({
        ...b,
        tray: b.tray.includes(evidenceId)
          ? b.tray.filter((x) => x !== evidenceId)
          : [...b.tray, evidenceId],
      }))
    },
    [commit],
  )

  const addPin = useCallback(
    (evidenceId: string, x: number, y: number) => {
      commit((b) => {
        if (b.pins.some((p) => p.evidenceId === evidenceId)) return b
        const ev = evMap.get(evidenceId)
        if (!ev) return b
        const [w, h] = sizeOf(ev.kind)
        return {
          ...b,
          pins: [
            ...b.pins,
            {
              id: 'pin-' + evidenceId,
              evidenceId,
              placement: {
                x,
                y,
                w,
                h,
                rotation: rotationOf(evidenceId),
                z: maxZ(b) + 1,
              },
              roles: [],
              viewport: {},
            },
          ],
        }
      })
    },
    [commit, evMap],
  )

  const addRelation = useCallback(
    (rel: Relation) => commit((b) => ({ ...b, relations: [...b.relations, rel] })),
    [commit],
  )

  const setRelationKind = useCallback(
    (relId: string, kind: RelationKind) =>
      commit((b) => ({
        ...b,
        relations: b.relations.map((r) =>
          r.id === relId ? { ...r, kind, label: undefined } : r,
        ),
      })),
    [commit],
  )

  const deleteRelation = useCallback(
    (id: string) =>
      commit((b) => ({ ...b, relations: b.relations.filter((r) => r.id !== id) })),
    [commit],
  )

  const removePin = useCallback(
    (pinId: string) =>
      commit((b) => ({
        ...b,
        pins: b.pins.filter((p) => p.id !== pinId),
        relations: b.relations.filter(
          (r) => r.fromPin !== pinId && r.toPin !== pinId,
        ),
      })),
    [commit],
  )

  const addAnnotation = useCallback(
    (
      pinId: string,
      a: { page: number; rects: number[][]; text?: string; color: AnnotationColor },
    ) =>
      commit((b) => ({
        ...b,
        annotations: [
          ...b.annotations,
          {
            id: newAnnoId(),
            pinId,
            page: a.page,
            rects: a.rects,
            text: a.text,
            color: a.color,
            createdAt: new Date().toISOString(),
          },
        ],
      })),
    [commit],
  )

  /** 从库里彻底删掉一份材料：所有板上的它、连线、标注、以及没别处引用的原件 */
  const deleteEvidence = useCallback(
    async (ids: string[]) => {
      const gone = new Set(ids)
      if (!gone.size) return
      const victims = library.filter((e) => gone.has(e.id))
      if (!victims.length) return
      const ask =
        victims.length === 1
          ? `删掉「${victims[0].source.title}」？\n\n它会从所有板上一起消失，原件也会被清掉。这个动作不能撤销。`
          : `删掉选中的 ${victims.length} 份材料？\n\n它们会从所有板上一起消失，原件也会被清掉。这个动作不能撤销。`
      if (!window.confirm(ask)) return

      const pinIds = new Set<string>()
      for (const b of boards) {
        for (const p of b.pins) if (gone.has(p.evidenceId)) pinIds.add(p.id)
      }

      setBoards((bs) =>
        bs.map((b) => {
          const dead = new Set(
            b.pins.filter((p) => gone.has(p.evidenceId)).map((p) => p.id),
          )
          if (!dead.size) return b
          return {
            ...b,
            pins: b.pins.filter((p) => !dead.has(p.id)),
            relations: b.relations.filter(
              (r) => !dead.has(r.fromPin) && !dead.has(r.toPin),
            ),
            annotations: b.annotations.filter((a) => !dead.has(a.pinId)),
          }
        }),
      )
      setLibrary((lib) => lib.filter((e) => !gone.has(e.id)))
      setSelected((prev) => {
        const n = new Set(prev)
        for (const id of gone) n.delete(id)
        return n
      })
      if (peek && gone.has(peek)) setPeek(null)
      if (focusPin && pinIds.has(focusPin)) setFocusPin(null)

      /* 原件：没有别的证据还引用同一个哈希时才真删 */
      const rest = library.filter((e) => !gone.has(e.id))
      for (const ev of victims) {
        const hash =
          ev.asset?.hash ||
          (ev.captured?.ref?.startsWith('idb:') ? ev.captured.ref.slice(4) : '')
        if (!hash) continue
        const stillUsed = rest.some(
          (e) =>
            e.asset?.hash === hash ||
            (e.captured?.ref?.startsWith('idb:') &&
              e.captured.ref.slice(4) === hash),
        )
        if (!stillUsed) void deleteAsset(hash)
      }
      setToast(
        victims.length === 1
          ? `已删除「${victims[0].source.title}」`
          : `已删除 ${victims.length} 份材料`,
      )
    },
    [library, boards, peek, focusPin],
  )

  const removeAnnotation = useCallback(
    (id: string) =>
      commit((b) => ({
        ...b,
        annotations: b.annotations.filter((a) => a.id !== id),
      })),
    [commit],
  )

  /** 新建一张可以打字的贴纸：进库 + 立刻钉到当前视线中心 */
  /** 长文笔记：本质是一份 markdown 素材，打开就是 markdown 编辑器 */
  const createNote = useCallback(
    (x: number, y: number, title = '未命名笔记', body = '# 未命名笔记\n\n') => {
      const id = 'doc-' + Date.now().toString(36)
      const now = new Date().toISOString()
      const ev: Evidence = {
        id,
        kind: 'markdown',
        boardId: currentIdRef.current ?? undefined,
        asset: { ref: '', mime: 'text/markdown', bytes: 0, hash: '' },
        source: {
          title,
          url: undefined,
          origin: '手记',
          publishedAt: now.slice(0, 10),
          capturedAt: now.slice(0, 19).replace('T', ' '),
          capturedBy: 'manual',
          fidelity: 'L1',
        },
        createdAt: now,
        extracted: { text: body },
      }
      setLibrary((lib) => [...lib, ev])
      const [w, h] = sizeOf('markdown')
      const pinId = 'pin-' + id
      commit((b) => ({
        ...b,
        pins: [
          ...b.pins,
          {
            id: pinId,
            evidenceId: id,
            placement: {
              x: x - w / 2,
              y: y - h / 2,
              w,
              h,
              rotation: (Math.random() - 0.5) * 3,
              z: 30 + b.pins.length,
            },
            roles: [],
            viewport: {},
          },
        ],
      }))
      setFocusPin(pinId)
      return id
    },
    [commit],
  )

  const createSticky = useCallback(
    (x: number, y: number, body = '') => {
      const stamp = Date.now().toString(36)
      const id = 'note-' + stamp
      const ev: Evidence = {
        id,
        kind: 'note',
        asset: { ref: '', mime: 'text/plain', bytes: 0, hash: '' },
        source: {
          title: '新贴纸',
          url: undefined,
          origin: '手记',
          publishedAt: new Date().toISOString().slice(0, 10),
          capturedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
          capturedBy: 'manual',
          fidelity: 'L1',
        },
        createdAt: new Date().toISOString(),
        extracted: { text: body },
      }
      setLibrary((lib) => [...lib, ev])
      const [w, h] = sizeOf('note')
      commit((b) => ({
        ...b,
        pins: [
          ...b.pins,
          {
            id: 'pin-' + id,
            evidenceId: id,
            placement: {
              x: x - w / 2,
              y: y - h / 2,
              w,
              h,
              rotation: rotationOf(id),
              z: maxZ(b) + 1,
            },
            roles: [],
            viewport: {},
          },
        ],
      }))
      return id
    },
    [commit],
  )

  /** Word 编辑保存：HTML 存进 captured.html，同时更新字数 */
  const updateDocHtml = useCallback((evidenceId: string, html: string) => {
    setLibrary((lib) =>
      lib.map((e) =>
        e.id === evidenceId
          ? {
              ...e,
              captured: { ...(e.captured ?? {}), html },
              extracted: {
                ...(e.extracted ?? {}),
                text: html
                  .replace(/<[^>]+>/g, ' ')
                  .replace(/\s+/g, ' ')
                  .trim()
                  .slice(0, 200_000),
              },
            }
          : e,
      ),
    )
    setToast('已保存（导出 .docx 才会写回文件）')
  }, [])

  /** 文档（markdown）保存：只改正文，标题取一级标题（没有就保留原样） */
  const updateDocText = useCallback((evidenceId: string, text: string) => {
    setLibrary((lib) =>
      lib.map((e) => {
        if (e.id !== evidenceId) return e
        const h1 = /^#\s+(.+)$/m.exec(text)?.[1]?.trim()
        return {
          ...e,
          extracted: { ...(e.extracted ?? {}), text },
          asset: { ...e.asset, bytes: text.length },
          source: {
            ...e.source,
            ...(h1 ? { title: h1 } : {}),
            editedAt: new Date().toISOString(),
          },
        }
      }),
    )
    setToast('已保存')
  }, [])

  const updateNoteText = useCallback((evidenceId: string, text: string) => {
    setLibrary((lib) =>
      lib.map((e) =>
        e.id === evidenceId
          ? {
              ...e,
              extracted: { ...(e.extracted ?? {}), text },
              source: {
                ...e.source,
                title: text.split('\n')[0].slice(0, 30) || '新贴纸',
              },
            }
          : e,
      ),
    )
  }, [])

  /* 粘贴：截图工具（Cmd+Shift+4）后直接 Cmd+V，钉在镜头中心 */
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items
      if (!items || !items.length) return
      const files: File[] = []
      for (const it of Array.from(items)) {
        if (it.kind !== 'file') continue
        const f = it.getAsFile()
        if (f) files.push(f)
      }
      if (!files.length) return
      e.preventDefault()
      const at =
        view === 'board' && board ? { x: camera.x, y: camera.y } : undefined
      void ingestFiles(files, at)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, board?.id, camera.x, camera.y])

  /* 老数据迁移：素材以前是全局的，现在必须属于某块板。
     没有 boardId 的，归到当前板（没有就第一块）。*/
  useEffect(() => {
    const bid = currentId ?? boards[0]?.id
    if (!bid) return
    setLibrary((lib) => {
      if (!lib.some((e) => !e.boardId)) return lib
      return lib.map((e) => (e.boardId ? e : { ...e, boardId: bid }))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, boards.length])

  /* 切板即复位：开着某张纸，不该带进别的板 */
  useEffect(() => {
    setFocusPin(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId])

  const setBoardSummary = useCallback(
    (lines: string[]) => commit((b) => ({ ...b, summary: lines })),
    [commit],
  )

  const setNoteFont = useCallback(
    (id: string) => commit((b) => ({ ...b, noteFont: id })),
    [commit],
  )

  const addChalk = useCallback(
    (s: ChalkStroke) => commit((b) => ({ ...b, chalk: [...b.chalk, s] })),
    [commit],
  )

  const clearChalk = useCallback(
    () => commit((b) => ({ ...b, chalk: [], chalkText: [], chalkShapes: [] })),
    [commit],
  )

  const addChalkText = useCallback(
    (t: ChalkText) => commit((b) => ({ ...b, chalkText: [...b.chalkText, t] })),
    [commit],
  )

  const updateChalkText = useCallback(
    (id: string, text: string) =>
      commit((b) => ({
        ...b,
        chalkText: b.chalkText.map((t) => (t.id === id ? { ...t, text } : t)),
      })),
    [commit],
  )

  /** 形状笔迹（箭头/直线/圆圈）：对象，能拖 */
  const addChalkShape = useCallback(
    (sh: ChalkShape) =>
      commit((b) => ({ ...b, chalkShapes: [...(b.chalkShapes ?? []), sh] })),
    [commit],
  )

  /** 改形状（旋转 / 缩放 / 删除） */
  const updateChalkShape = useCallback(
    (id: string, fn: (s: ChalkShape) => ChalkShape | null) =>
      commit((b) => ({
        ...b,
        chalkShapes: (b.chalkShapes ?? [])
          .map((s) => (s.id === id ? fn(s) : s))
          .filter((s): s is ChalkShape => !!s),
      })),
    [commit],
  )

  const moveChalkShape = useCallback(
    (id: string, dx: number, dy: number) =>
      commit((b) => ({
        ...b,
        chalkShapes: (b.chalkShapes ?? []).map((s) =>
          s.id === id
            ? {
                ...s,
                x1: s.x1 + dx,
                y1: s.y1 + dy,
                x2: s.x2 + dx,
                y2: s.y2 + dy,
              }
            : s,
        ),
      })),
    [commit],
  )

  /** 粉笔字是一个对象：能拖、能改字体/字号/加粗 */
  const moveChalkText = useCallback(
    (id: string, x: number, y: number) =>
      commit((b) => ({
        ...b,
        chalkText: b.chalkText.map((t) => (t.id === id ? { ...t, x, y } : t)),
      })),
    [commit],
  )

  const styleChalkText = useCallback(
    (id: string, patch: { font?: string; size?: number; weight?: number }) =>
      commit((b) => ({
        ...b,
        chalkText: b.chalkText.map((t) => (t.id === id ? { ...t, ...patch } : t)),
      })),
    [commit],
  )

  const removeChalkText = useCallback(
    (id: string) =>
      commit((b) => ({
        ...b,
        chalkText: b.chalkText.filter((t) => t.id !== id),
      })),
    [commit],
  )

  const overview = useCallback(() => {
    if (!board) return
    setFocusPin(null)
    beforeFocus.current = null
    flyCam(fitBoard(board))
  }, [board, flyCam])

  /* 启动时把老数据里内联的页面 HTML 挪进 IndexedDB（只跑一次，跑完就没了） */
  useEffect(() => {
    let alive = true
    void migrateInlineCaptures(library).then(({ list, changed }) => {
      if (!alive || !changed) return
      setLibrary(list)
      setToast(`已把 ${changed} 个页面的原文从快照里搬进素材库`)
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /* ---------------------------- 本地文件 ---------------------------- */

  /* 选择集要和材料库对齐：删过的、导入导出换过的 id 都不该再算进「已选」 */
  useEffect(() => {
    setSelected((prev) => {
      if (!prev.size) return prev
      const alive = new Set(library.map((e) => e.id))
      const next = new Set([...prev].filter((id) => alive.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [library])

  /* ---------------------------- 替换内容 ---------------------------- */
  /** 原文件变了：重新解析一份，替换掉旧内容，但**不动** id/位置/连线/标注 */
  const replaceTargetRef = useRef<string | null>(null)
  const replaceInputRef = useRef<HTMLInputElement | null>(null)

  const askReplace = useCallback((evidenceId: string) => {
    replaceTargetRef.current = evidenceId
    setToast('选一个新文件替换它…')
    replaceInputRef.current?.click()
  }, [])

  const doReplace = useCallback(async (file: File) => {
    const target = replaceTargetRef.current
    replaceTargetRef.current = null
    if (!target) {
      setToast('没记住要替换哪张卡（请重新点「更新内容」）')
      return
    }
    setToast('正在读取新文件…')
    const { added, errors } = await evidenceFromFiles([file])
    const fresh = added[0]
    if (!fresh) {
      setToast(errors[0] ?? '这个文件读不出来')
      return
    }
    setLibrary((lib) =>
      lib.map((e) => {
        if (e.id !== target) return e
        /* 旧的二进制没人用了就删掉，别占空间 */
        if (e.asset.hash && e.asset.hash !== fresh.asset.hash) {
          void deleteAsset(e.asset.hash)
        }
        return {
          ...e,
          kind: fresh.kind,
          asset: fresh.asset,
          file: fresh.file,
          extracted: fresh.extracted,
          captured: fresh.captured,
          aiCard: undefined,
          aiSummary: undefined,
          aiNoText: false,
        }
      }),
    )
    setToast('内容已更新（位置、连线、标注都没动）')
  }, [])

  /* ---------------------------- 原件另存 ---------------------------- */

  const [diskFolder, setDiskFolder] = useState<string | null>(null)
  useEffect(() => {
    void folderName().then(setDiskFolder)
  }, [])

  const chooseDiskFolder = useCallback(async () => {
    try {
      const name = await pickFolder()
      if (name) {
        setDiskFolder(name)
        setToast(`原件会另存一份到「${name}/Spin 原件」`)
      }
    } catch {
      /* 用户取消，不管 */
    }
  }, [])

  /** 每导入一个文件，就往授权目录写一份人可读的副本 */
  const mirrorToDisk = useCallback(
    async (files: FileList | File[]) => {
      if (!diskFolder) return
      let written = 0
      for (const f of Array.from(files)) {
        const r = await saveOriginal(f.name, f)
        if (r === 'written') written++
        if (r === 'denied') {
          setToast('文件夹权限失效了 —— 点「原件保存位置」重新授权')
          setDiskFolder(null)
          return
        }
      }
      if (written) setToast(`已另存 ${written} 份原件到「${diskFolder}/Spin 原件」`)
    },
    [diskFolder],
  )

  const ingestFiles = useCallback(
    /**
     * @param at 给了世界坐标就**直接钉到板上那个位置**（拖到黑板上松手时用）；
     *           不给就只进料槽。
     */
    async (files: FileList | File[], at?: { x: number; y: number }) => {
      if (!files || !files.length) return
      setToast('正在读取文件…')
      const { added, skipped, errors } = await evidenceFromFiles(files)
      void mirrorToDisk(files)

      /* 素材跟着板走：没有板就先建一块（等于"导入即新建项目"） */
      let targetBoard = board
      if (added.length && !targetBoard) {
        const nb: Board = {
          id: 'b-' + Math.random().toString(36).slice(2, 10),
          title: added[0].source.title.slice(0, 18) || '新板',
          template: 'blank',
          pins: [],
          relations: [],
          tray: [],
          tracks: [],
          chalk: [],
          chalkText: [],
          chalkShapes: [],
          annotations: [],
          summary: [],
          camera: { x: 0, y: 0, z: 0.9 },
        }
        setBoards((bs) => [...bs, nb])
        setCurrentId(nb.id)
        setView('board')
        targetBoard = nb
      }
      /* 有库目录 **且开了开关**：把原文件写进 <库>/<板名>/ */
      if (libName && libCopy && targetBoard) {
        const title = targetBoard.title
        for (const f of Array.from(files)) {
          void writeToBoardDir(title, f.name, f)
        }
      }
      const bid = targetBoard?.id
      const stamped = bid ? added.map((e) => ({ ...e, boardId: bid })) : added

      if (stamped.length) {
        setLibrary((lib) => {
          const map = new Map(lib.map((e) => [e.id, e]))
          for (const a of stamped) map.set(a.id, a)
          return [...map.values()]
        })
        setSelected((prev) => new Set([...prev, ...stamped.map((a) => a.id)]))
        /* 新收进来的东西直接进当前这块板的料槽（料槽是每块板自己的） */
        if (board) {
          commit((b) => {
            const tray = [...new Set([...b.tray, ...added.map((a) => a.id)])]
            if (!at) return { ...b, tray }
            /* 拖到板上的：直接钉在落点，多张自动错开一点 */
            const pins = [...b.pins]
            added.forEach((ev, i) => {
              const [w, h] = sizeOf(ev.kind)
              pins.push({
                id: 'pin-' + Math.random().toString(36).slice(2, 10),
                evidenceId: ev.id,
                placement: {
                  x: at.x + i * 36 - w / 2,
                  y: at.y + i * 36 - h / 2,
                  w,
                  h,
                  rotation: (Math.random() - 0.5) * 3,
                  z: 30 + pins.length,
                },
                roles: [],
                viewport: {},
              })
            })
            return { ...b, tray, pins }
          })
        }
        setToast(
          `已收进料槽：${added.map((a) => a.source.title).slice(0, 2).join('、')}${
            added.length > 2 ? ` 等 ${added.length} 个` : ''
          }`,
        )
        if (!board) setView('inbox')
      } else if (errors.length) {
        setToast('导入失败：' + errors[0])
      } else if (skipped.length) {
        setToast('不支持的格式：' + skipped.slice(0, 3).join('、'))
      }
    },
    [board, libName],
  )

  /** 刷新库目录：把「这块板」目录里还没导入的文件收进来 */
  const refreshLibrary = useCallback(async () => {
    if (!board) return
    if (!libName) {
      setToast('还没有设置库目录')
      return
    }
    const entries = await listBoardDir(board.title)
    if (!entries.length) {
      setToast(`「${board.title}」目录里没有文件`)
      return
    }
    const known = new Set(
      library
        .filter((e) => e.boardId === board.id)
        .map((e) => `${e.source.title}|${e.asset.bytes}`),
    )
    const fresh: File[] = []
    for (const it of entries) {
      const key = `${it.name.replace(/\.[^.]+$/, '')}|${it.size}`
      if (known.has(key)) continue
      try {
        fresh.push(await it.handle.getFile())
      } catch {
        /* 读不到就跳过 */
      }
    }
    if (!fresh.length) {
      setToast('库里没有新文件')
      return
    }
    await ingestFiles(fresh)
    setToast(`从库目录收进 ${fresh.length} 个文件`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board, library, libName, ingestFiles])

  /* ---------------------------- 抓取 ---------------------------- */

  const bookmarklet = useMemo(() => buildBookmarklet(window.location.origin), [])

  const ingest = useCallback(async (payload: CapturePayload) => {
    const id = 'cap-' + hashOf((payload.url ?? '') + Date.now())
    const ev = await evidenceFromCapture(payload, id)
    if (!ev) return
    setLibrary((lib) => {
      const i = lib.findIndex((e) => e.source.url === ev.source.url && e.captured)
      if (i >= 0) {
        const next = [...lib]
        next[i] = { ...ev, id: lib[i].id }
        return next
      }
      return [...lib, ev]
    })
    setToast(`已收进料槽：${ev.source.title.slice(0, 34)}`)
  }, [])

  /* ---------------------------- 粘贴网址 ---------------------------- */

  /** 只存网址的「链接卡」：反爬站点抓不到正文时的兜底 */
  const ingestLink = useCallback((url: string, reason: string) => {
    let host = url
    try {
      host = new URL(url).hostname
    } catch {
      /* 保持原样 */
    }
    const now = new Date()
    const ev: Evidence = {
      id: 'lnk-' + hashOf(url + now.getTime()),
      kind: 'web',
      asset: {
        ref: '',
        mime: 'text/uri-list',
        bytes: url.length,
        hash: hashOf(url),
      },
      source: {
        title: host,
        url,
        domain: host,
        origin: host,
        publishedAt: now.toISOString().slice(0, 10),
        capturedAt: now.toISOString().slice(0, 19).replace('T', ' '),
        capturedBy: 'url',
        fidelity: 'L0',
      },
      extracted: { text: '' },
      createdAt: now.toISOString(),
    }
    setLibrary((lib) => [ev, ...lib])
    setToast(`只存了网址（${reason}）—— 正文可以之后再补`)
  }, [])

  /** 只存网址：web 版抓不了正文（跨域），但链接本身是有价值的 */
  const ingestUrl = useCallback(
    async (raw: string) => {
      let url = raw.trim().replace(/\s+/g, '')
      if (!url) return false
      if (!/^https?:\/\//i.test(url)) {
        if (/^[\w-]+(\.[\w-]+)+/.test(url)) url = 'https://' + url
        else {
          setToast('这不像一个网址')
          return false
        }
      }
      ingestLink(url, '只记网址')
      return true
    },
    [ingestLink],
  )

  /* ---------------------------- AI 摘要 ---------------------------- */

  const summarizeEvidence = useCallback(async (ev: Evidence) => {
    setAiBusy(ev.id)
    setAiError(null)
    /* 手动重试时先把「没正文」标记清掉 */
    if (ev.aiNoText) {
      setLibrary((lib) =>
        lib.map((x) => (x.id === ev.id ? { ...x, aiNoText: false } : x)),
      )
    }
    try {
      const text = await extractText(ev)
      if (!text.trim()) throw new Error('这份材料里没有可提取的文字')
      const data = await summarize(ev.source.title, text)
      setLibrary((lib) =>
        lib.map((e) => (e.id === ev.id ? { ...e, aiSummary: data } : e)),
      )
      setToast(`摘要好了 · ${data.points.length} 条要点`)
    } catch (err) {
      const msg = (err as Error).message
      /* 没有正文的卡片（只存了网址）永远抽不出字 —— 打上标记，
         以后打开不再自动重跑，用户想试可以手动点「再试一次」 */
      if (msg.includes('没有可提取的文字')) {
        setLibrary((lib) =>
          lib.map((x) => (x.id === ev.id ? { ...x, aiNoText: true } : x)),
        )
      }
      setAiError(msg)
    } finally {
      setAiBusy(null)
    }
  }, [])

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data
      if (!d || typeof d !== 'object') return
      if (d.type === 'spin:hello') {
        ;(e.source as Window | null)?.postMessage({ type: 'spin:ready' }, '*')
        return
      }
      if (d.type === 'spin:capture' && d.payload) {
        ingest(d.payload as CapturePayload)
      }
    }
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [ingest])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), 3400)
    return () => window.clearTimeout(id)
  }, [toast])

  /* ---------------------------- 本地保存 ---------------------------- */

  const saveTimer = useRef<number | null>(null)

  useEffect(() => {
    setSaving(true)
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      const ok = saveWorkspace({
        boards,
        currentId,
        library,
        selected: [...selected],
        camera,
      })
      setSaveError(!ok)
      setSaving(false)
    }, 450)
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    }
  }, [boards, currentId, library, selected, camera])

  useEffect(() => {
    const flush = () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
      saveWorkspace({
        boards,
        currentId,
        library,
        selected: [...selected],
        camera,
      })
    }
    window.addEventListener('beforeunload', flush)
    return () => window.removeEventListener('beforeunload', flush)
  }, [boards, currentId, library, selected, camera])

  /* 清空重置已移除：破坏性太大，删板请逐块删（材料留在收件箱） */

  /* ---------------------------- .spinboard ---------------------------- */

  const doExport = useCallback(async () => {
    if (!board) return
    setFileMenu(false)
    try {
      const { blob, filename } = await exportSpinboard(board, library)
      downloadBlob(blob, filename)
      setToast(`已导出 ${filename}（${Math.round(blob.size / 1024)} KB）`)
    } catch (err) {
      setToast('导出失败：' + (err as Error).message)
    }
  }, [board, library])

  const doImport = useCallback(
    async (file: File) => {
      try {
        const { board: b, library: lib } = await readSpinboard(file)
        const incoming = normalizeBoard(b)
        incoming.id = boards.some((x) => x.id === incoming.id)
          ? newBoardId()
          : incoming.id
        setLibrary((mine) => {
          const map = new Map(mine.map((e) => [e.id, e]))
          for (const e of lib) if (!map.has(e.id)) map.set(e.id, e)
          return [...map.values()]
        })
        addAndGoToBoard(incoming)
        setToast(`已导入「${incoming.title}」`)
      } catch (err) {
        setToast('导入失败：' + (err as Error).message)
      }
    },
    [boards, addAndGoToBoard],
  )

  /* ---------------------------- 整个工作区 ---------------------------- */

  const doExportWorkspace = useCallback(async () => {
    setFileMenu(false)
    try {
      const { blob, filename } = await exportWorkspace({
        boards,
        library,
        currentId,
        camera,
      })
      downloadBlob(blob, filename)
      setToast(
        `已备份整个工作区（${boards.length} 块板 · ${Math.round(
          blob.size / 1024,
        )} KB）`,
      )
    } catch (err) {
      setToast('备份失败：' + (err as Error).message)
    }
  }, [boards, library, currentId, camera])

  const doImportWorkspace = useCallback(async (file: File) => {
    try {
      const data = await readWorkspace(file)
      if (
        !window.confirm(
          `把备份里的 ${data.boards.length} 块板、${data.library.length} 份材料**合并**进来？\n\n` +
            '现有的板子和材料不会被覆盖（同 id 的会跳过）。',
        )
      )
        return
      /* 合并而不是覆盖：板子按 id 去重后追加，材料按 id 合并 */
      setBoards((prev) => {
        const have = new Set(prev.map((b) => b.id))
        const add = data.boards.filter((b) => !have.has(b.id))
        return [...prev, ...add]
      })
      setLibrary((prev) => {
        const map = new Map(prev.map((e) => [e.id, e]))
        for (const e of data.library) if (!map.has(e.id)) map.set(e.id, e)
        return [...map.values()]
      })
      setCurrentId(
        data.currentId && data.boards.some((b) => b.id === data.currentId)
          ? data.currentId
          : (data.boards[0]?.id ?? null),
      )
      setCamera(data.camera ?? { x: 0, y: 0, z: 1 })
      setView(data.boards.length ? 'board' : 'inbox')
      setSelected(new Set())
      resetViewState()
      setToast(
        `已合并 ${data.boards.length} 块板 · ${data.library.length} 份材料（原有的保留）`,
      )
    } catch (err) {
      setToast('导入失败：' + (err as Error).message)
    }
  }, [boards.length])

  /* Word / PPT 老卡片：以前入库时没抽正文，打开时补上（只做一次） */
  useEffect(() => {
    if (!focusPin) return
    const p = board?.pins.find((x) => x.id === focusPin)
    const ev = p ? evMap.get(p.evidenceId) : undefined
    if (!ev || ev.kind !== 'office') return
    if ((ev.extracted?.text ?? '').trim()) return
    const hash = ev.asset.hash
    if (!hash) return
    let cancelled = false
    void (async () => {
      try {
        const blob = await getAsset(hash)
        if (cancelled) return
        if (!blob) {
          setLibrary((lib) =>
            lib.map((x) =>
              x.id === ev.id
                ? {
                    ...x,
                    extracted: {
                      ...(x.extracted ?? {}),
                      text: '',
                      quote:
                        '（原件不在本地了：把这份文件重新拖进来一次就能读）',
                    },
                  }
                : x,
            ),
          )
          return
        }
        const buf = await blob.arrayBuffer()
        const isPpt = ev.file?.label === 'PPTX'
        const text = isPpt ? await pptxText(buf) : await docxText(buf)
        if (cancelled) return
        setLibrary((lib) =>
          lib.map((x) =>
            x.id === ev.id
              ? {
                  ...x,
                  extracted: {
                    ...(x.extracted ?? {}),
                    text,
                    quote: text
                      ? text.split('\n').find((l) => l.trim())?.slice(0, 90)
                      : '（这个文件里没有可提取的文字：可能是 .doc 老格式、扫描件或纯图片）',
                  },
                }
              : x,
          ),
        )
      } catch {
        if (cancelled) return
        setLibrary((lib) =>
          lib.map((x) =>
            x.id === ev.id
              ? {
                  ...x,
                  extracted: {
                    ...(x.extracted ?? {}),
                    text: '',
                    quote: '（读不出这个文件，试试另存为 .docx / .pptx）',
                  },
                }
              : x,
          ),
        )
      }
    })()
    return () => {
      cancelled = true
    }
  }, [focusPin, board, evMap])

  /* ---------------------------- Obsidian 库 ---------------------------- */

  const [vaultName, setVaultName] = useState<string | null>(null)
  const [vaultNotes, setVaultNotes] = useState<VaultNote[] | null>(null)
  /* 调试入口：window.__vaultProbe(notes) 直接打开选择器，不经过文件选择器 */
  useEffect(() => {
    ;(window as unknown as Record<string, unknown>).__vaultProbe = (
      notes: VaultNote[],
      name = 'Zames的思考库',
    ) => {
      setVaultName(name)
      setVaultNotes(notes)
    }
  }, [])
  const [vaultBusy, setVaultBusy] = useState(false)

  useEffect(() => {
    if (!canUseVault()) return
    void loadVault().then((v) => v && setVaultName(v.name))
  }, [])

  const openVault = useCallback(async () => {
    setVaultBusy(true)
    try {
      const v = await pickVault()
      if (!v) return
      setVaultName(v.name)
      const notes = await listNotes()
      setVaultNotes(notes)
      setToast(`读到 ${notes.length} 篇笔记`)
    } catch (err) {
      setToast('读不到库：' + (err as Error).message)
    } finally {
      setVaultBusy(false)
    }
  }, [])

  const importVaultNotes = useCallback(
    async (paths: string[]) => {
      if (!paths.length) return
      setVaultBusy(true)
      try {
        const made: Evidence[] = []
        for (const path of paths) {
          const raw = await readNote(path)
          const fm = frontmatterOf(raw)
          const md = stripFrontmatter(raw)
          const name = path.split('/').pop()!.replace(/\.md$/i, '')
          const h1 = /^#\s+(.+)$/m.exec(md)?.[1]?.trim()
          const id = 'obs-' + Math.random().toString(36).slice(2, 10)
          made.push({
            id,
            kind: 'markdown',
            asset: { ref: '', mime: 'text/markdown', bytes: md.length, hash: '' },
            source: {
              title: h1 || fm.title || name,
              url: `obsidian://open?vault=${encodeURIComponent(vaultName ?? '')}&file=${encodeURIComponent(path)}`,
              origin: 'Obsidian',
              publishedAt: new Date().toISOString().slice(0, 10),
              capturedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
              capturedBy: 'manual',
              fidelity: 'L1',
            },
            createdAt: new Date().toISOString(),
            extracted: { text: md.slice(0, 200_000) },
          })
        }
        setLibrary((lib) => [...lib, ...made])
        if (board) {
          commit((b) => ({
            ...b,
            tray: [...new Set([...b.tray, ...made.map((x) => x.id)])],
          }))
        }
        setToast(`收进料槽 ${made.length} 篇笔记`)
        setVaultNotes(null)
      } catch (err) {
        setToast('导入失败：' + (err as Error).message)
      } finally {
        setVaultBusy(false)
      }
    },
    [vaultName, board, commit],
  )

  /* ---------------------------- 站内读网页 ---------------------------- */

  const [readingId, setReadingId] = useState<string | null>(null)

  /**
   * 只存了网址的卡片：先试「阅读模式」（Readability 抽正文），
   * 抽不到再退回「原样」（无头浏览器整页长截图）。
   */
  const captureLink = useCallback(
    async (evidenceId: string) => {
      const ev = library.find((e) => e.id === evidenceId)
      const url = ev?.source.url
      if (!url) return
      setReadingId(evidenceId)

      const save = (patch: Partial<Evidence>) =>
        setLibrary((lib) =>
          lib.map((x) => (x.id === evidenceId ? { ...x, ...patch } : x)),
        )

      try {
        /* 1) 阅读模式 */
        const ar = await fetch('/article?url=' + encodeURIComponent(url))
        const ad = (await ar.json()) as {
          ok?: boolean
          title?: string
          html?: string
          reason?: string
        }
        if (ad.ok && ad.html) {
          save({
            captured: {
              ...(ev?.captured ?? {}),
              readerHtml: ad.html,
              readerTitle: ad.title ?? '',
            },
            source: {
              ...(ev as Evidence).source,
              title: ad.title && ad.title.length > 1 ? ad.title : ev!.source.title,
            },
            viewMode: 'reader',
            aiNoText: false,
          })
          setToast('已提取正文 · 阅读模式')
          return
        }

        /* 2) 退回原样：整页长截图 */
        const r = await fetch('/shot?url=' + encodeURIComponent(url))
        if (!r.ok || !(r.headers.get('content-type') ?? '').includes('image')) {
          const msg = await r.json().catch(() => ({ error: ad.reason ?? '抓取失败' }))
          throw new Error(msg.error ?? ad.reason ?? '抓取失败')
        }
        const blob = await r.blob()
        const buf = await blob.arrayBuffer()
        const hash = await hashBuffer(buf)
        await putAsset(hash, blob)
        const titleHdr = r.headers.get('x-page-title')
        save({
          asset: { ref: idbRef(hash), mime: 'image/png', bytes: blob.size, hash },
          source: {
            ...(ev as Evidence).source,
            title: titleHdr ? decodeURIComponent(titleHdr) : (ev as Evidence).source.title,
          },
          viewMode: 'raw',
          aiNoText: false,
        })
        setToast(`已截图 · ${Math.round(blob.size / 1024)} KB`)
      } catch (err) {
        setToast('抓取失败：' + (err as Error).message)
      } finally {
        setReadingId(null)
      }
    },
    [library],
  )

  /* 打开一张「只有网址」的卡片 → 自动抓：先试阅读模式，抽不到再整页截图 */
  useEffect(() => {
    if (!focusPin) return
    const pin = board?.pins.find((x) => x.id === focusPin)
    const ev = pin ? evMap.get(pin.evidenceId) : undefined
    if (!ev || ev.kind !== 'web') return
    if (!ev.source.url) return
    if (ev.captured?.readerHtml || ev.asset.hash) return
    if (readingId === ev.id) return
    void captureLink(ev.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusPin])

  /* ---------------------------- AI · 卡片摘要 ---------------------------- */

  /* 文件类 / 网页类卡片在 AI 开的时候自动生成一句摘要，只算一次 */
  useEffect(() => {
    if (!aiOn || !aiReady()) return
    const targets = library.filter(
      (e) =>
        !e.aiCard &&
        e.kind !== 'note' &&
        (e.extracted?.text ?? '').trim().length > 80,
    )
    if (!targets.length) return
    let cancelled = false
    void (async () => {
      for (const ev of targets.slice(0, 3)) {
        if (cancelled) return
        try {
          const text = ev.extracted?.text ?? ''
          const line = await cardSummary(ev.source.title, text)
          if (cancelled) return
          setLibrary((lib) =>
            lib.map((x) => (x.id === ev.id ? { ...x, aiCard: line } : x)),
          )
        } catch {
          return
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [aiOn, library])

  /** 卡片里追问：上下文只有这一份材料 */
  const askEvidence = useCallback(
    (e: Evidence, q: string, history: { q: string; a: string }[]) =>
      askAboutEvidence(
        e.source.title,
        e.extracted?.text ?? e.captured?.text ?? '',
        q,
        {
          card: e.aiCard,
          summary: e.aiSummary?.summary,
          points: e.aiSummary?.points,
          holes: e.aiSummary?.holes,
          history,
        },
      ),
    [],
  )

  /* ---------------------------- AI · 整块板 ---------------------------- */

  const [boardAiBusy, setBoardAiBusy] = useState(false)
  const [boardAiErr, setBoardAiErr] = useState<string | null>(null)

  const aiReadBoard = useCallback(async () => {
    if (!board) return
    setBoardAiErr(null)
    if (!aiReady()) {
      const c = getAiConfig()
      setBoardAiErr(
        'AI 还没配好：' +
          (!c ? '没有保存任何配置（点顶栏 ⚙ → 选 OpenCode Go → 粘 Key → 保存）'
           : !c.apiKey ? '缺少 Key'
           : '配置不完整'),
      )
      return
    }
    setBoardAiBusy(true)
    try {
      const items = board.pins
        .map((p) => evMap.get(p.evidenceId))
        .filter((e): e is Evidence => !!e)
        .map((e) => ({
          title: e.source.title,
          kind: e.kind,
          line: e.aiCard ?? e.aiSummary?.summary,
        }))
      const lines = await summarizeBoard(board.title, items)
      commit((b) => ({ ...b, aiBoard: { lines, at: new Date().toISOString() } }))
      setBoardAiErr(null)
      setToast('板上解读已更新')
    } catch (err) {
      setBoardAiErr('AI 失败：' + (err as Error).message)
    } finally {
      setBoardAiBusy(false)
    }
  }, [board, evMap, commit])

  /* ---------------------------- AI · 一键概述 ---------------------------- */

  const [sumBusy, setSumBusy] = useState(false)
  const [sumDone, setSumDone] = useState(0)
  const [sumTotal, setSumTotal] = useState(0)
  const [sumErr, setSumErr] = useState<string | null>(null)

  /** 给板上每份还没概述的材料写一句（已有的跳过，不重复花钱） */
  const summarizeAll = useCallback(async () => {
    if (!board || sumBusy) return
    setSumErr(null)
    if (!aiReady()) {
      setSumErr('先在 ⚙ 里配好 AI')
      return
    }
    const targets = board.pins
      .map((p) => evMap.get(p.evidenceId))
      .filter((e): e is Evidence => !!e && e.kind !== 'note' && !e.aiCard)
    if (!targets.length) {
      setSumErr('板上的材料都已经有概述了')
      return
    }
    setSumBusy(true)
    setSumDone(0)
    setSumTotal(targets.length)
    for (const ev of targets) {
      const text = ev.extracted?.text ?? ev.captured?.text ?? ''
      if (text.trim().length < 80) {
        setSumDone((n) => n + 1)
        continue
      }
      try {
        const line = await cardSummary(ev.source.title, text)
        setLibrary((lib) =>
          lib.map((x) => (x.id === ev.id ? { ...x, aiCard: line } : x)),
        )
      } catch (err) {
        setSumErr('中途失败：' + (err as Error).message)
        break
      }
      setSumDone((n) => n + 1)
    }
    setSumBusy(false)
  }, [board, evMap, sumBusy])

  /* ---------------------------- AI · 提议连线 ---------------------------- */

  const [aiRels, setAiRels] = useState<Relation[]>([])
  const [aiRelBusy, setAiRelBusy] = useState(false)
  const [aiRelErr, setAiRelErr] = useState<string | null>(null)

  const suggestRels = useCallback(async () => {
    if (!board) return
    setAiRelErr(null)
    if (!aiReady()) {
      setAiRelErr('先在 ⚙ 里配好 AI')
      return
    }
    setAiRelBusy(true)
    try {
      const items = board.pins
        .map((p) => ({ p, e: evMap.get(p.evidenceId) }))
        .filter((x) => !!x.e)
        .map((x) => ({
          title: x.e!.source.title,
          kind: x.e!.kind,
          line: x.e!.aiCard ?? x.e!.aiSummary?.summary,
        }))
      const list = await suggestRelations(board.title, items)
      const pins = board.pins.filter((p) => evMap.get(p.evidenceId))
      const next = list
        .map((l, i) => {
          const from = pins[l.from - 1]
          const to = pins[l.to - 1]
          if (!from || !to) return null
          const kind = (['time', 'causal', 'same-entity', 'contradiction', 'ownership']
            .includes(l.kind)
            ? l.kind
            : 'causal') as Relation['kind']
          return {
            id: 'air-' + i + '-' + Date.now().toString(36),
            fromPin: from.id,
            toPin: to.id,
            kind,
            label: l.why || undefined,
            byAI: true,
          } as Relation
        })
        .filter((x): x is Relation => !!x)
      setAiRels(next)
      if (!next.length) setAiRelErr('AI 没找到有把握的关系')
    } catch (err) {
      setAiRelErr('失败：' + (err as Error).message)
    } finally {
      setAiRelBusy(false)
    }
  }, [board, evMap])

  /**
   * 关系上的说明字 → 粉笔字对象。
   * 这样它和你自己用 T 工具打的字是**同一种东西**：能拖、能改字体字号。
   * 代价：卡片移动时这行字不会跟着走（它现在是独立对象）。
   */
  const labelsToChalk = useCallback(
    (rels: Relation[], pins: Pinned[]) => {
      const texts: ChalkText[] = []
      const next = rels.map((r) => {
        /* 没写自定义说明的，就用类型名（「同一主体」这种）—— 以前它就是胶囊标签，
           现在也一起变成粉笔字 */
        const text = (r.label ?? RELATION_LABEL[r.kind] ?? '').trim()
        if (!text || r.labelChalkId) return r
        const a = pins.find((p) => p.id === r.fromPin)
        const b = pins.find((p) => p.id === r.toPin)
        if (!a || !b) return r
        const mx =
          (a.placement.x + a.placement.w / 2 + b.placement.x + b.placement.w / 2) / 2
        const my =
          (a.placement.y + a.placement.h / 2 + b.placement.y + b.placement.h / 2) / 2
        const id = 'ct-rel-' + r.id
        texts.push({
          id,
          x: mx,
          y: my,
          text,
          size: 26,
          color: '#ece7da',
          rotate: -1.5,
        })
        return { ...r, labelChalkId: id }
      })
      return { rels: next, texts }
    },
    [],
  )

  const adoptRel = useCallback(
    (relId: string) => {
      const rel = aiRels.find((r) => r.id === relId)
      if (!rel) return
      commit((b) => {
        const { rels, texts } = labelsToChalk([rel], b.pins)
        return {
          ...b,
          relations: [...b.relations, ...rels],
          chalkText: [...b.chalkText, ...texts],
        }
      })
      setAiRels((list) => list.filter((r) => r.id !== relId))
    },
    [aiRels, commit, labelsToChalk],
  )

  /** 就地改连线上的那行字 */
  const editRelLabel = useCallback(
    (relId: string, text: string) => {
      commit((b) => ({
        ...b,
        relations: b.relations.map((r) =>
          r.id === relId ? { ...r, label: text || undefined } : r,
        ),
      }))
      setAiRels((list) =>
        list.map((r) => (r.id === relId ? { ...r, label: text || undefined } : r)),
      )
    },
    [commit],
  )

  const adoptAllRels = useCallback(() => {
    if (!aiRels.length) return
    commit((b) => {
      const { rels, texts } = labelsToChalk(aiRels, b.pins)
      return {
        ...b,
        relations: [...b.relations, ...rels],
        chalkText: [...b.chalkText, ...texts],
      }
    })
    setAiRels([])
  }, [aiRels, commit, labelsToChalk])

  /**
   * 旧数据的迁移：以前关系上的说明字是胶囊标签（死的），
   * 现在统一变成粉笔字对象（能拖、能改字体）。
   * 打开板时跑一次；有 labelChalkId 的跳过，所以不会重复。
   */
  useEffect(() => {
    if (!board) return
    const need = board.relations.some((r) => !r.labelChalkId)
    if (!need) return
    const { rels, texts } = labelsToChalk(board.relations, board.pins)
    /* 生成不出来的（比如两端卡片已经不在了）就保持原样，仍画成胶囊，不丢东西 */
    if (!texts.length) return
    commit((b) => ({
      ...b,
      relations: rels,
      chalkText: [...b.chalkText, ...texts],
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board?.id])

  /** 采用全部建议，并按这些关系重排黑板（AI 只负责找关系，坐标由算法算） */
  const adoptAndLayout = useCallback(() => {
    if (!board) return
    /* 整块重来：先把上一轮 AI 连的线和它写的字清掉，
       手画的线和手打的字不动 —— 这样反复重排也不会越堆越乱 */
    const oldAI = board.relations.filter((r) => r.byAI)
    const droppedChalk = new Set(
      oldAI.map((r) => r.labelChalkId).filter((x): x is string => !!x),
    )
    const keptRels = board.relations.filter((r) => !r.byAI)
    const rels = [...keptRels, ...aiRels]
    const box = contentBox({ ...board, pins: board.pins, relations: rels })
    const pos = layoutByRelations(board.pins, rels, box)
    const { rels: withLabels, texts } = labelsToChalk(rels, board.pins)
    commit((b) => ({
      ...b,
      relations: withLabels,
      chalkText: [
        ...b.chalkText.filter((t) => !droppedChalk.has(t.id)),
        ...texts,
      ],
      pins: b.pins.map((p) => {
        const next = pos.get(p.id)
        return next
          ? { ...p, placement: { ...p.placement, x: next.x, y: next.y } }
          : p
      }),
    }))
    setAiRels([])
    setToast('已按关系重排黑板')
  }, [board, aiRels, commit, labelsToChalk])

  /* ---------------------------- AI · 对话 ---------------------------- */

  const runAiActions = useCallback(
    async (actions: AiAction[]): Promise<string[]> => {
      const done: string[] = []
      for (const a of actions) {
        if (a.type === 'note' && a.text) {
          createNote(
            camera.x + (Math.random() - 0.5) * 200,
            camera.y + (Math.random() - 0.5) * 140,
            a.title || 'AI 笔记',
            a.text.startsWith('#') ? a.text : `# ${a.title || 'AI 笔记'}\n\n${a.text}`,
          )
          done.push(`已加笔记：${a.title || 'AI 笔记'}`)
        } else if (a.type === 'sticky' && a.text) {
          createSticky(
            camera.x + (Math.random() - 0.5) * 260,
            camera.y + (Math.random() - 0.5) * 180,
            a.text,
          )
          done.push(`已加贴纸：${a.text.slice(0, 16)}`)
        } else if (a.type === 'link' && a.url) {
          ingestLink(a.url, a.title || 'AI 提供')
          done.push(`已存网址：${a.title || a.url}`)
        } else if (a.type === 'pin' && a.evidenceId) {
          const ev = library.find((e) => e.id === a.evidenceId)
          if (ev && board) {
            addPin(ev.id, camera.x, camera.y)
            done.push(`已钉上：${ev.source.title}`)
          } else {
            done.push('没找到那份材料')
          }
        }
      }
      return done
    },
    [createSticky, createNote, ingestLink, library, board, addPin, camera],
  )

  const sendChat = useCallback(
    async (text: string) => {
      if (!aiReady()) {
        setChatErr('先在 ⚙ 里配好 AI')
        return
      }
      const history = chatMsgs
        .filter((m) => m.content)
        .map((m) => ({ role: m.role, content: m.content }))
      setChatMsgs((m) => [...m, { role: 'user', content: text }])
      setChatBusy(true)
      setChatErr(null)
      try {
        const ctx = boardContext(
          board?.title ?? '',
          (board?.pins ?? []).map((p) => {
            const ev = evMap.get(p.evidenceId)
            const bits = [
              ev?.aiCard,
              ...(ev?.aiSummary?.points ?? []),
              ...(ev?.aiSummary?.holes ?? []).map((h) => '缺口：' + h),
            ].filter(Boolean)
            return {
              title: ev?.source.title ?? '（未知）',
              kind: ev?.kind ?? '?',
              summary: bits.join('；'),
            }
          }),
          library.map((e) => ({
            id: e.id,
            title: e.source.title,
            kind: e.kind,
          })),
        )
        /* 研究型工具循环：search / read 最多 3 轮，然后把结论落盘 */
        let out = await chatWithActions(ctx, history, text)
        let step = text
        for (let round = 0; round < 3; round++) {
          const tools = out.actions.filter(
            (a) =>
              (a.type === 'read' && a.url) ||
              (a.type === 'search' && a.query?.trim()),
          )
          if (!tools.length) break
          const notes: string[] = []
          for (const a of tools.slice(0, 3)) {
            if (a.type === 'search') {
              try {
                const r = await fetch(
                  '/search?q=' + encodeURIComponent(a.query!.trim()),
                )
                const d = (await r.json()) as {
                  results?: { title: string; url: string; snippet: string }[]
                  error?: string
                }
                const rs = d.results ?? []
                notes.push(
                  `【搜索：${a.query}】` +
                    (rs.length
                      ? '\n' +
                        rs
                          .slice(0, 8)
                          .map((x, i) => `${i + 1}. ${x.title}\n   ${x.url}\n   ${x.snippet}`)
                          .join('\n')
                      : `无结果（${d.error ?? ''}）`),
                )
              } catch (err) {
                notes.push(`【搜索失败】${a.query}：${(err as Error).message}`)
              }
            } else if (a.type === 'read') {
              try {
                const r = await fetch('/read?url=' + encodeURIComponent(a.url!))
                const d = (await r.json()) as {
                  title?: string
                  text?: string
                  error?: string
                  blocked?: boolean
                }
                if (d.text && d.text.length > 120) {
                  notes.push(
                    `【网页正文】${d.title || a.url}\n${d.text.slice(0, 10000)}`,
                  )
                  /* 读过就钉到板上 */
                  const id = 'web-' + Math.random().toString(36).slice(2, 10)
                  const ev: Evidence = {
                    id,
                    kind: 'web',
                    asset: { ref: '', mime: 'text/html', bytes: 0, hash: '' },
                    source: {
                      title: d.title || a.url!,
                      url: a.url!,
                      origin: 'AI 读取',
                      publishedAt: new Date().toISOString().slice(0, 10),
                      capturedAt: new Date()
                        .toISOString()
                        .slice(0, 19)
                        .replace('T', ' '),
                      capturedBy: 'url',
                      fidelity: 'L1',
                    },
                    createdAt: new Date().toISOString(),
                    captured: { text: d.text },
                  }
                  setLibrary((lib) => [...lib, ev])
                  const [w, h] = sizeOf('web')
                  /* 落在板内一块固定区域，避免把黑板撑成瘦长条 */
                  const px = -160 + (Math.random() - 0.5) * 260 - w / 2
                  const py = 120 + (Math.random() - 0.5) * 200 - h / 2
                  commit((b) => ({
                    ...b,
                    tray: b.tray.includes(id) ? b.tray : [...b.tray, id],
                    pins: [
                      ...b.pins,
                      {
                        id: 'pin-' + id,
                        evidenceId: id,
                        placement: {
                          x: px,
                          y: py,
                          w,
                          h,
                          rotation: (Math.random() - 0.5) * 5,
                          z: 30 + b.pins.length,
                        },
                        roles: [],
                        viewport: {},
                      },
                    ],
                  }))
                } else {
                  notes.push(
                    `【抓取失败】${a.url}：${d.error || '没有可读正文'}`,
                  )
                }
              } catch (err) {
                notes.push(`【抓取失败】${a.url}：${(err as Error).message}`)
              }
            }
          }
          step = `（工具结果，请据此继续）\n${notes.join('\n\n')}`
          out = await chatWithActions(ctx, history, step)
        }

        const done = await runAiActions(
          out.actions.filter((a) => a.type !== 'read' && a.type !== 'search'),
        )
        setChatMsgs((m) => [
          ...m,
          { role: 'assistant', content: out.reply, actions: out.actions, done },
        ])
        /* 聊得够长了就把前面的压成要点，给上下文腾地方 */
        void maybeCompactChat()
      } catch (err) {
        setChatErr((err as Error).message)
      } finally {
        setChatBusy(false)
      }
    },
    [chatMsgs, board, evMap, library, runAiActions, maybeCompactChat],
  )

  /* ---------------------------- 搜索 ---------------------------- */

  /** 搜到就跳过去：在板上就切板并聚焦，不在板上就钉到当前板中间 */
  const pickFromSearch = useCallback(
    (evidenceId: string) => {
      const hit = boards.find((b) => b.pins.some((p) => p.evidenceId === evidenceId))
      if (hit) {
        const pin = hit.pins.find((p) => p.evidenceId === evidenceId)
        if (hit.id !== currentIdRef.current) switchBoard(hit.id)
        setView('board')
        if (pin) setTimeout(() => setFocusPin(pin.id), 60)
        return
      }
      if (!board) {
        setToast('先打开一块板，才能把这份材料钉上去')
        return
      }
      const cam = camera
      addPin(evidenceId, cam.x, cam.y)
      const pin = { id: 'pin-' + evidenceId }
      setView('board')
      setTimeout(() => setFocusPin(pin.id), 60)
    },
    [boards, board, camera, addPin, switchBoard],
  )

  /* ---------------------------- 键盘 ---------------------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (view !== 'board') return
      const meta = e.metaKey || e.ctrlKey
      if (meta && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
        return
      }
      /* ⌘K / Ctrl+K 搜索 */
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen((v) => !v)
        return
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedRel) {
        e.preventDefault()
        deleteRelation(selectedRel)
        setSelectedRel(null)
        return
      }
      if (e.key === 'Escape' || (e.key === ' ' && playing)) {
        if (e.key === ' ') e.preventDefault()
        if (playing) {
          stopPlay()
          return
        }
        if (e.key === 'Escape') {
          if (focusPin) {
            focus(null)
            return
          }
          setPeek(null)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    view,
    focusPin,
    focus,
    playing,
    stopPlay,
    selectedRel,
    undo,
    redo,
    deleteRelation,
  ])

  const peekEvidence = useMemo(
    () => (peek ? evMap.get(peek) ?? null : null),
    [peek, evMap],
  )

  const toggle = (id: string) =>
    setSelected((prev) => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const selectAll = () =>
    setSelected((prev) =>
      prev.size === library.length ? new Set() : new Set(library.map((e) => e.id)),
    )

  return (
    <div
      className="app"
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault()
          setDropping(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDropping(false)
      }}
      onDrop={(e) => {
        if (!e.dataTransfer?.files?.length) return
        e.preventDefault()
        setDropping(false)
        /* 落在黑板上 → 直接钉在那个位置；落在别处 → 只进料槽 */
        const at = dropWorldRef.current
        dropWorldRef.current = null
        void ingestFiles(e.dataTransfer.files, at ?? undefined)
      }}
    >
      <header className="topbar">
        <div className="brand">
          <span className="logo">◉</span>
          <span className="name">SPIN</span>
          <span className="tagline">一次录入，一路用到讲台上</span>
        </div>
        {view === 'board' && board && (
          <button className="back-gal" onClick={() => setView('home')}>
            ‹ 所有板
          </button>
        )}
        <nav className="tabs">
          <button
            className={'btn ghost tiny' + (chatOpen ? ' ai-on' : '')}
            style={{ marginRight: 8 }}
            onClick={() => setChatOpen((v) => !v)}
            title="问 AI（可以让它往板上加东西）"
          >
            问 AI
          </button>
          <button
            className="btn ghost tiny"
            style={{ marginRight: 10 }}
            onClick={() => void toggleFullscreen()}
            title="整个应用全屏 / 退出全屏"
          >
            {isFull ? '⛶ 退出' : '⛶ 全屏'}
          </button>
          <button
            className="btn ghost tiny search-btn"
            onClick={() => setSearchOpen(true)}
            title="搜索材料（⌘K）"
          >
            搜索
          </button>
          <button
            className={'tab' + (view !== 'inbox' ? ' on' : '')}
            onClick={() => {
              setView('home')
              setFocusPin(null)
              setPlaying(null)
            }}
          >
            板
          </button>
        </nav>
        <div className="topright">
          {board && (
            <span
              className={
                'save-state' +
                (saving ? ' is-saving' : '') +
                (saveError ? ' is-error' : '')
              }
            >
              <i />
              {saveError ? '空间不足' : saving ? '保存中' : '已保存'}
            </span>
          )}
          <input
            ref={replaceInputRef}
            type="file"
            data-role="replace"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void doReplace(f)
              e.target.value = ''
            }}
          />
          <input
            ref={fileInput}
            type="file"
            accept=".spinboard,application/zip"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void doImport(f)
              e.target.value = ''
            }}
          />
          <input
            ref={workInput}
            type="file"
            accept=".spinwork,application/zip"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void doImportWorkspace(f)
              e.target.value = ''
            }}
          />
          {view === 'board' && (
            <button className="btn ghost" onClick={overview}>
              全览
            </button>
          )}
        </div>
      </header>

      {/* 文件菜单的遮罩放在 topbar 外面：
          Electron 里 topbar 是窗口拖拽区，会吞掉子元素的点击，菜单就关不掉了 */}
      {fileMenu && (
        <div className="menu-veil" onClick={() => setFileMenu(false)} />
      )}

      <main className="stage">
        {view === 'home' || (view === 'board' && !board) ? (
          <BoardGallery
            boards={boards}
            currentId={currentId}
            evMap={evMap}
            onOpen={(id) => {
              if (id === currentIdRef.current) setView('board')
              else switchBoard(id)
            }}
            onNew={newBoard}
            onGoInbox={() => setView('inbox')}
            onDelete={deleteBoard}
          />
        ) : view === 'inbox' ? (
          <Inbox
            evidence={library}
            selected={selected}
            onToggle={toggle}
            onSelectAll={selectAll}
            onSpread={doSpread}
            onPeek={setPeek}
            onDelete={deleteEvidence}
          />
        ) : board ? (
          <BoardView
            board={board}
            boards={boards}
            onDropAt={(p) => {
              dropWorldRef.current = p
            }}
            library={library}
            evMap={evMap}
            bookmarklet={bookmarklet}
            camera={camera}
            onCamera={userCam}
            smooth={smooth}
            focusPin={focusPin}
            onFocus={focus}
            cardMaxed={focusMax}
            onToggleCardMax={toggleCardMax}
            onMovePin={movePin}
            onUpdatePlacement={updatePlacement}
            onFront={bringFront}
            onAddPin={addPin}
            onAddRelation={addRelation}
            onSetRelationKind={setRelationKind}
            onDeleteRelation={deleteRelation}
            onChalk={addChalk}
            onClearChalk={clearChalk}
            onAddChalkText={addChalkText}
            onUpdateChalkText={updateChalkText}
            onRemoveChalkText={removeChalkText}
            onMoveChalkText={moveChalkText}
            onAddChalkShape={addChalkShape}
            onMoveChalkShape={moveChalkShape}
            onUpdateChalkShape={updateChalkShape}
            onStyleChalkText={styleChalkText}
            diskFolder={diskFolder}
            canPickFolder={typeof window !== 'undefined' && 'showDirectoryPicker' in window}
            onPickFolder={chooseDiskFolder}
            onIngestUrl={ingestUrl}
            onDeleteEvidence={deleteEvidence}
            aiOn={aiOn}
            aiBusy={aiBusy}
            aiError={aiError}
            onSummarize={summarizeEvidence}
            onAskEvidence={askEvidence}
            onReadLink={captureLink}
            onSetView={(id, mode) =>
              setLibrary((lib) =>
                lib.map((x) => (x.id === id ? { ...x, viewMode: mode } : x)),
              )
            }
            readingId={readingId}
            onCreateSticky={createSticky}
            onCreateNote={createNote}
            onUpdateNoteText={updateNoteText}
            onUpdateDocText={updateDocText}
            onUpdateDocHtml={updateDocHtml}
            onSetBoardSummary={setBoardSummary}
                    onSetNoteFont={setNoteFont}
                    onIngest={(files) => void ingestFiles(files)}
                    onOpenVault={() => void openVault()}
                    libName={libName}
                    libCopy={libCopy}
                    onReplaceEvidence={askReplace}
                    onExportBoard={() => void doExport()}
                    onBackupWorkspace={() => void doExportWorkspace()}
                    onImportBoardFile={() => fileInput.current?.click()}
                    onImportWorkFile={() => workInput.current?.click()}
                    onToggleLibCopy={() => toggleLibCopy()}
                    onChooseLibrary={() => void chooseLibrary()}
                    onRefreshLibrary={() => void refreshLibrary()}
            boardAiBusy={boardAiBusy}
            boardAiErr={boardAiErr}
            chalkFont={chalkFont}
            chalkFonts={CHALK_FONTS}
            onChalkFont={setChalkFont}
            onAiReadBoard={aiReadBoard}
            aiRels={aiRels}
            aiRelBusy={aiRelBusy}
            aiRelErr={aiRelErr}
            onSuggestRels={suggestRels}
            onAdoptRel={adoptRel}
            onAdoptAllRels={adoptAllRels}
            onAdoptAndLayout={adoptAndLayout}
            onDropRels={() => setAiRels([])}
            onEditRelLabel={editRelLabel}
            sumBusy={sumBusy}
            sumDone={sumDone}
            sumTotal={sumTotal}
            sumErr={sumErr}
            onSummarizeAll={summarizeAll}
            onRemovePin={removePin}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => setSidebarOpen((v) => !v)}
            onHome={() => setView('home')}
            onSwitchBoard={switchBoard}
            onNewBoard={newBoard}
            onRenameBoard={renameBoard}
            onDeleteBoard={deleteBoard}
            onAddAnnotation={addAnnotation}
            onRemoveAnnotation={removeAnnotation}
            onBeginHistory={beginHistory}
            onCommitHistory={commitHistory}
            visitCount={visits.length}
            onSaveTrack={saveTrack}
            onDismissVisits={dismissVisits}
            onPlayTrack={playTrack}
            onDeleteTrack={deleteTrack}
            onStopPlay={stopPlay}
            selectedRel={selectedRel}
            onSelectRel={setSelectedRel}
            playing={
              playing && board.tracks[playing.track]
                ? {
                    step: playing.step,
                    total: board.tracks[playing.track].steps.length,
                  }
                : null
            }
          />
        ) : null}
      </main>

      {dropping && (
        <div className="drop-veil">
          <div className="drop-box">
            <span className="db-glyph">⤓</span>
            <b>松手就收进料槽</b>
            <span className="db-sub">PDF · Markdown · DOCX · 图片</span>
          </div>
        </div>
      )}

      {vaultNotes && (
        <VaultPicker
          notes={vaultNotes}
          vaultName={vaultName}
          busy={vaultBusy}
          onImport={(paths) => void importVaultNotes(paths)}
          onClose={() => setVaultNotes(null)}
        />
      )}

      {pickTrayOpen && (
        <>
          <div
            className="menu-veil"
            style={{ zIndex: 2300 }}
            onClick={() => setPickTrayOpen(false)}
          />
          <div className="tray-pick">
            <header>
              <span>从材料库放进料槽</span>
              <button onClick={() => setPickTrayOpen(false)}>×</button>
            </header>
            <div className="tp-list">
              {library.length === 0 && <p className="tp-empty">材料库还是空的</p>}
              {library.map((e) => {
                const inTray = !!board?.tray.includes(e.id)
                return (
                  <label key={e.id} className={'tp-row' + (inTray ? ' on' : '')}>
                    <input
                      type="checkbox"
                      checked={inTray}
                      onChange={() => toggleTray(e.id)}
                    />
                    <span className="tp-title">{e.source.title}</span>
                    <span className="tp-kind">{e.kind}</span>
                  </label>
                )
              })}
            </div>
          </div>
        </>
      )}

      {chatOpen && (
        <ChatPanel
          messages={chatMsgs}
          busy={chatBusy}
          error={chatErr}
          onSend={sendChat}
          onClose={() => setChatOpen(false)}
        />
      )}

      {searchOpen && (
        <Search
          library={library}
          boards={boards}
          currentId={currentId}
          onPick={pickFromSearch}
          onClose={() => setSearchOpen(false)}
        />
      )}

      {aiOpen && (
        <AiSettings
          onClose={() => {
            setAiOpen(false)
            setAiError(null)
          }}
          setAiOnSaved={(on) => setAiOn(on)}
          onToast={setToast}
        />
      )}

      {toast && <div className="toast">{toast}</div>}

      <Reader
        evidence={expanded ? evMap.get(expanded) ?? null : null}
        onClose={() => setExpanded(null)}
      />

      <Inspector
        evidence={peekEvidence}
        onClose={() => setPeek(null)}
        onExpand={() => {
          if (peek) setExpanded(peek)
        }}
        onRemove={
          peek && board?.pins.some((p) => p.evidenceId === peek)
            ? () => {
                const pin = board.pins.find((p) => p.evidenceId === peek)
                if (pin) removePin(pin.id)
                setPeek(null)
              }
            : undefined
        }
      />
    </div>
  )
}
