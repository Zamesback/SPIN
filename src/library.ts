/**
 * Spin 库目录：一个你选的文件夹，每块板在里面一个子目录。
 *
 *   ~/Documents/Spin/
 *   ├── AIDC 备电/
 *   │   ├── 招商证券研报.pdf
 *   │   └── 重庆.html
 *   └── 重庆攻略/
 *       └── 会去的地方-图片卡.html
 *
 * 用途有三个：
 * 1. 导入时**顺手写一份**到对应目录（访达里看得见）
 * 2. 你**手动丢文件进去**，点「刷新库」就能被识别
 * 3. 删板时可以连带清掉目录（可选）
 *
 * 注意：浏览器不能监听目录变化，也没有"永久授权"。
 * 每次新会话第一次用都要你点一次「允许」。
 */

const DB = 'spin.disk'
const STORE = 'handles'
const KEY = 'library'

type DirHandle = FileSystemDirectoryHandle

export const canUseLibrary = (): boolean =>
  typeof window !== 'undefined' && 'showDirectoryPicker' in window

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
    const req = tx.objectStore(STORE).put(value, key)
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error)
  })
}

/** 让用户选一个目录作为 Spin 库 */
export async function pickLibrary(): Promise<{ name: string } | null> {
  const picker = (
    window as unknown as {
      showDirectoryPicker: (o?: { mode?: string }) => Promise<DirHandle>
    }
  ).showDirectoryPicker
  if (!picker) throw new Error('这个浏览器不支持选目录（需要 Edge / Chrome）')
  const handle = await picker({ mode: 'readwrite' })
  await idbSet(KEY, handle)
  return { name: handle.name }
}

async function ensurePermission(h: DirHandle, write = true): Promise<boolean> {
  const anyH = h as unknown as {
    queryPermission?: (o: { mode: string }) => Promise<string>
    requestPermission?: (o: { mode: string }) => Promise<string>
  }
  if (!anyH.queryPermission) return true
  const mode = write ? 'readwrite' : 'read'
  if ((await anyH.queryPermission({ mode })) === 'granted') return true
  return (await anyH.requestPermission?.({ mode })) === 'granted'
}

/** 拿回库目录（可能需要你再点一次授权） */
export async function loadLibrary(): Promise<{ name: string } | null> {
  const h = await idbGet<DirHandle>(KEY)
  if (!h) return null
  if (!(await ensurePermission(h))) return null
  return { name: h.name }
}

async function rootHandle(needWrite = true): Promise<DirHandle | null> {
  const h = await idbGet<DirHandle>(KEY)
  if (!h) return null
  if (!(await ensurePermission(h, needWrite))) return null
  return h
}

/** 板名 → 安全的目录名 */
export function dirNameOf(title: string): string {
  return (title || '未命名板')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
}

async function boardDir(
  title: string,
  create: boolean,
): Promise<FileSystemDirectoryHandle | null> {
  const root = await rootHandle(true)
  if (!root) return null
  try {
    return await (
      root as unknown as {
        getDirectoryHandle: (
          n: string,
          o?: { create?: boolean },
        ) => Promise<FileSystemDirectoryHandle>
      }
    ).getDirectoryHandle(dirNameOf(title), { create })
  } catch {
    return null
  }
}

/** 把一份文件写进那块板的目录 */
export async function writeToBoardDir(
  boardTitle: string,
  fileName: string,
  data: Blob | ArrayBuffer,
): Promise<boolean> {
  try {
    const dir = await boardDir(boardTitle, true)
    if (!dir) return false
    const fh = await (
      dir as unknown as {
        getFileHandle: (
          n: string,
          o?: { create?: boolean },
        ) => Promise<FileSystemFileHandle>
      }
    ).getFileHandle(fileName, { create: true })
    const w = await (
      fh as unknown as {
        createWritable: () => Promise<{
          write: (d: Blob | ArrayBuffer) => Promise<void>
          close: () => Promise<void>
        }>
      }
    ).createWritable()
    await w.write(data)
    await w.close()
    return true
  } catch {
    return false
  }
}

export interface DirFile {
  name: string
  size: number
  modified: number
  handle: FileSystemFileHandle
}

/** 列出某块板目录里的文件 */
export async function listBoardDir(boardTitle: string): Promise<DirFile[]> {
  const dir = await boardDir(boardTitle, false)
  if (!dir) return []
  const out: DirFile[] = []
  try {
    for await (const [name, entry] of (
      dir as unknown as {
        entries: () => AsyncIterable<[string, FileSystemHandle]>
      }
    ).entries()) {
      if (entry.kind !== 'file') continue
      if (name.startsWith('.')) continue
      const fh = entry as unknown as FileSystemFileHandle
      try {
        const f = await fh.getFile()
        out.push({ name, size: f.size, modified: f.lastModified, handle: fh })
      } catch {
        /* 单个文件读不到就跳过 */
      }
    }
  } catch {
    return out
  }
  return out.sort((a, b) => b.modified - a.modified)
}

/** 板改名时，目录跟着改名 */
export async function renameBoardDir(
  from: string,
  to: string,
): Promise<boolean> {
  if (dirNameOf(from) === dirNameOf(to)) return true
  const root = await rootHandle(true)
  if (!root) return false
  try {
    const src = root as unknown as {
      getDirectoryHandle: (n: string) => Promise<FileSystemDirectoryHandle>
      removeEntry: (n: string) => Promise<void>
    }
    const oldDir = await src.getDirectoryHandle(dirNameOf(from)).catch(() => null)
    if (!oldDir) return false
    const newDir = await (
      root as unknown as {
        getDirectoryHandle: (
          n: string,
          o?: { create?: boolean },
        ) => Promise<FileSystemDirectoryHandle>
      }
    ).getDirectoryHandle(dirNameOf(to), { create: true })

    /* 浏览器没有"移动目录"，只能逐文件复制再删 */
    for await (const [name, entry] of (
      oldDir as unknown as {
        entries: () => AsyncIterable<[string, FileSystemHandle]>
      }
    ).entries()) {
      if (entry.kind !== 'file') continue
      const f = await (entry as unknown as FileSystemFileHandle).getFile()
      const dst = await (
        newDir as unknown as {
          getFileHandle: (
            n: string,
            o?: { create?: boolean },
          ) => Promise<FileSystemFileHandle>
        }
      ).getFileHandle(name, { create: true })
      const w = await (
        dst as unknown as {
          createWritable: () => Promise<{
            write: (d: Blob) => Promise<void>
            close: () => Promise<void>
          }>
        }
      ).createWritable()
      await w.write(f)
      await w.close()
    }
    await src.removeEntry(dirNameOf(from))
    return true
  } catch {
    return false
  }
}

/** 删板时清掉它的目录 */
export async function removeBoardDir(boardTitle: string): Promise<boolean> {
  const root = await rootHandle(true)
  if (!root) return false
  try {
    await (
      root as unknown as {
        removeEntry: (n: string) => Promise<void>
      }
    ).removeEntry(dirNameOf(boardTitle))
    return true
  } catch {
    return false
  }
}
