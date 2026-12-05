/**
 * 把原件另外存一份到你自己选的文件夹（File System Access API）。
 *
 * 为什么需要它：IndexedDB 里的 PDF 你打不开、看不见、备份不了。
 * 这里让浏览器在你授权的一次性目录里写一份「人可读」的副本。
 *
 * 限制（浏览器定的，不是我们偷懒）：
 * - 必须由用户点一下选目录，不能自动创建到桌面
 * - 只在 Chromium 系（Edge / Chrome）可用
 * - 每次刷新后可能要再点一次「允许」
 */

const DB = 'spin.disk'
const STORE = 'handles'
const KEY = 'originals'

type DirHandle = FileSystemDirectoryHandle

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).get(key)
    req.onsuccess = () => resolve(req.result as T | undefined)
    req.onerror = () => reject(req.error)
  })
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(value, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export const diskSupported = (): boolean =>
  typeof window !== 'undefined' && 'showDirectoryPicker' in window

/** 让用户选一个文件夹（只能由点击触发） */
export async function pickFolder(): Promise<string | null> {
  if (!diskSupported()) return null
  const picker = (
    window as unknown as {
      showDirectoryPicker: (o?: {
        mode?: 'readwrite' | 'read'
        id?: string
      }) => Promise<DirHandle>
    }
  ).showDirectoryPicker
  const handle = await picker({ mode: 'readwrite', id: 'spin-originals' })
  await idbSet(KEY, handle)
  return handle.name
}

export async function folderName(): Promise<string | null> {
  const h = await idbGet<DirHandle>(KEY).catch(() => undefined)
  return h?.name ?? null
}

async function ensurePermission(h: DirHandle): Promise<boolean> {
  const anyH = h as unknown as {
    queryPermission: (o: { mode: string }) => Promise<PermissionState>
    requestPermission: (o: { mode: string }) => Promise<PermissionState>
  }
  if ((await anyH.queryPermission({ mode: 'readwrite' })) === 'granted') {
    return true
  }
  return (await anyH.requestPermission({ mode: 'readwrite' })) === 'granted'
}

function extOf(name: string): string {
  const m = /\.[a-z0-9]+$/i.exec(name)
  return m ? m[0].toLowerCase() : ''
}

/**
 * 写一份原件进去。文件名保持人可读（`审计报告2022.pdf`），
 * 重名就加后缀，不会覆盖你已有的文件。
 */
export async function saveOriginal(
  fileName: string,
  blob: Blob,
): Promise<'off' | 'written' | 'exists' | 'denied' | 'error'> {
  const h = await idbGet<DirHandle>(KEY).catch(() => undefined)
  if (!h) return 'off'
  if (!(await ensurePermission(h))) return 'denied'
  try {
    const dir = await h.getDirectoryHandle('Spin 原件', { create: true })
    const base = (fileName || 'untitled').replace(/[/\\:*?"<>|]/g, '_')
    const ext = extOf(base)
    const stem = ext ? base.slice(0, -ext.length) : base
    for (let i = 0; i < 50; i++) {
      const name = i === 0 ? base : `${stem} (${i})${ext}`
      const fileH = await dir.getFileHandle(name, { create: true })
      const f = await fileH.getFile()
      if (f.size === 0) {
        const w = await fileH.createWritable()
        await w.write(blob)
        await w.close()
        return 'written'
      }
      if (f.size === blob.size) return 'exists'
    }
    return 'exists'
  } catch {
    return 'error'
  }
}
