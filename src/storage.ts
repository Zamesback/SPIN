import type { Board, Camera, Evidence } from './types'

const KEY = 'spin.ws.v1'
const LEGACY_KEY = 'spin.board.v1'
const VERSION = 1

export interface Workspace {
  boards: Board[]
  currentId: string | null
  library: Evidence[]
  selected: string[]
  camera: Camera
}

interface Stored extends Workspace {
  v: number
  savedAt: number
}

/** 老快照可能缺字段，补齐再进内存 */
export function normalizeBoard(b: Board): Board {
  return {
    ...b,
    pins: Array.isArray(b.pins) ? b.pins : [],
    relations: Array.isArray(b.relations) ? b.relations : [],
    chalk: Array.isArray(b.chalk) ? b.chalk : [],
    chalkText: Array.isArray(b.chalkText) ? b.chalkText : [],
    tracks: Array.isArray(b.tracks) ? b.tracks : [],
    annotations: Array.isArray(b.annotations) ? b.annotations : [],
    summary: Array.isArray(b.summary) ? b.summary : [],
  }
}

export function loadWorkspace(): Workspace | null {
  /* 1) 新格式 */
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const s = JSON.parse(raw) as Stored
      if (s.v === VERSION && Array.isArray(s.boards)) {
        return {
          boards: s.boards.map(normalizeBoard),
          currentId: s.currentId ?? s.boards[0]?.id ?? null,
          library: Array.isArray(s.library) ? s.library : [],
          selected: Array.isArray(s.selected) ? s.selected : [],
          camera: s.camera ?? { x: 0, y: 0, z: 1 },
        }
      }
    }
  } catch {
    /* 落到迁移分支 */
  }

  /* 2) 迁移：单板时代 */
  try {
    const raw = localStorage.getItem(LEGACY_KEY)
    if (!raw) return null
    const old = JSON.parse(raw) as {
      board?: Board | null
      library?: Evidence[]
      selected?: string[]
      camera?: Camera
    }
    if (!old.board) return null
    const board = normalizeBoard(old.board)
    return {
      boards: [board],
      currentId: board.id,
      library: Array.isArray(old.library) ? old.library : [],
      selected: Array.isArray(old.selected) ? old.selected : [],
      camera: old.camera ?? { x: 0, y: 0, z: 1 },
    }
  } catch {
    return null
  }
}

export function saveWorkspace(w: Workspace): boolean {
  try {
    const payload: Stored = { ...w, v: VERSION, savedAt: Date.now() }
    localStorage.setItem(KEY, JSON.stringify(payload))
    return true
  } catch {
    /* 配额满了也不能让应用崩 */
    return false
  }
}

export function clearWorkspace(): void {
  try {
    localStorage.removeItem(KEY)
    localStorage.removeItem(LEGACY_KEY)
  } catch {
    /* ignore */
  }
}

export function newBoardId(): string {
  return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
}
