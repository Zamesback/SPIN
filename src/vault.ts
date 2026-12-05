/**
 * 直接读你电脑上的 Obsidian 库（一个装着 .md 的文件夹）。
 *
 * 浏览器不给"随便读磁盘"，唯一正道是 File System Access API：
 * 用户手动点一次选目录 → 拿到句柄 → 存进 IndexedDB → 下次可以复用。
 * 和 `disk.ts` 是同一套机制，只是这里读而不是写。
 */

const DB = 'spin.disk'
const STORE = 'handles'
const KEY = 'vault'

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
    const req = tx.objectStore(STORE).put(value, key)
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error)
  })
}

export const canUseVault = (): boolean =>
  typeof window !== 'undefined' && 'showDirectoryPicker' in window

/** 让用户选一个 Obsidian 库目录，并记住它 */
export async function pickVault(): Promise<{ name: string } | null> {
  const picker = (
    window as unknown as {
      showDirectoryPicker: (o?: { mode?: string }) => Promise<DirHandle>
    }
  ).showDirectoryPicker
  if (!picker) throw new Error('这个浏览器不支持选目录（需要 Edge / Chrome）')
  const handle = await picker({ mode: 'read' })
  await idbSet(KEY, handle)
  return { name: handle.name }
}

async function ensurePermission(h: DirHandle): Promise<boolean> {
  const anyH = h as unknown as {
    queryPermission?: (o: { mode: string }) => Promise<string>
    requestPermission?: (o: { mode: string }) => Promise<string>
  }
  if (!anyH.queryPermission) return true
  if ((await anyH.queryPermission({ mode: 'read' })) === 'granted') return true
  return (await anyH.requestPermission?.({ mode: 'read' })) === 'granted'
}

/** 取回上次选的库（可能需要再点一次授权） */
export async function loadVault(): Promise<{ name: string } | null> {
  const h = await idbGet<DirHandle>(KEY)
  if (!h) return null
  if (!(await ensurePermission(h))) return null
  return { name: h.name }
}

export interface VaultNote {
  path: string
  name: string
  size: number
  modified: number
}

/** 递归列出库里的 .md（跳过 .obsidian 等隐藏目录） */
export async function listNotes(max = 1200): Promise<VaultNote[]> {
  const h = await idbGet<DirHandle>(KEY)
  if (!h) throw new Error('还没有选过 Obsidian 库')
  if (!(await ensurePermission(h))) throw new Error('没有读取授权')

  const out: VaultNote[] = []
  const walk = async (dir: DirHandle, prefix: string, depth: number) => {
    if (depth > 6 || out.length >= max) return
    for await (const [name, entry] of (
      dir as unknown as {
        entries: () => AsyncIterable<[string, FileSystemHandle]>
      }
    ).entries()) {
      if (out.length >= max) return
      if (name.startsWith('.')) continue
      if (entry.kind === 'directory') {
        await walk(entry as DirHandle, prefix + name + '/', depth + 1)
      } else if (name.toLowerCase().endsWith('.md')) {
        const f = entry as unknown as FileSystemFileHandle
        let size = 0
        let modified = 0
        try {
          const file = await f.getFile()
          size = file.size
          modified = file.lastModified
        } catch {
          /* ignore */
        }
        out.push({
          path: prefix + name,
          name: name.replace(/\.md$/i, ''),
          size,
          modified,
        })
      }
    }
  }
  await walk(h, '', 0)
  return out.sort((a, b) => b.modified - a.modified)
}

/** 读一篇笔记的正文 */
export async function readNote(path: string): Promise<string> {
  const h = await idbGet<DirHandle>(KEY)
  if (!h) throw new Error('还没有选过 Obsidian 库')
  const parts = path.split('/')
  let dir: DirHandle = h
  for (const p of parts.slice(0, -1)) {
    dir = (await (
      dir as unknown as {
        getDirectoryHandle: (n: string) => Promise<DirHandle>
      }
    ).getDirectoryHandle(p)) as DirHandle
  }
  const file = await (
    dir as unknown as {
      getFileHandle: (n: string) => Promise<FileSystemFileHandle>
    }
  ).getFileHandle(parts[parts.length - 1])
  const f = await file.getFile()
  return f.text()
}

/** 去掉 Obsidian 的 YAML frontmatter（--- 开头那一块），只留正文 */
export function stripFrontmatter(md: string): string {
  if (!md.startsWith('---')) return md
  const end = md.indexOf('\n---', 3)
  if (end < 0) return md
  return md.slice(end + 4).replace(/^\s*\n/, '')
}

/** 从 frontmatter 里抠 tags / title，给导入用 */
export function frontmatterOf(md: string): { title?: string; tags: string[] } {
  if (!md.startsWith('---')) return { tags: [] }
  const end = md.indexOf('\n---', 3)
  if (end < 0) return { tags: [] }
  const head = md.slice(3, end)
  const title = /^title:\s*(.+)$/m.exec(head)?.[1]?.replace(/["']/g, '').trim()
  const raw = /^tags:\s*(.+)$/m.exec(head)?.[1]
  const tags = raw
    ? raw
        .replace(/[\[\]]/g, '')
        .split(',')
        .map((x) => x.replace(/["']/g, '').trim())
        .filter(Boolean)
    : []
  return { title, tags }
}
