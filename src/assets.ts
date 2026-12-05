/**
 * 二进制资产（PDF / 图片 / docx 原件）放 IndexedDB。
 * localStorage 只有 ~5MB，装几份 PDF 就满了。
 */

const DB_NAME = 'spin.assets'
const STORE = 'blobs'
const VERSION = 1

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  return dbPromise
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const req = fn(t.objectStore(STORE))
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function putAsset(hash: string, blob: Blob): Promise<void> {
  await tx('readwrite', (s) => s.put(blob, hash))
}

export async function getAsset(hash: string): Promise<Blob | undefined> {
  try {
    const v = await tx<Blob | undefined>('readonly', (s) => s.get(hash))
    return v ?? undefined
  } catch {
    return undefined
  }
}

export async function deleteAsset(hash: string): Promise<void> {
  try {
    await tx('readwrite', (s) => s.delete(hash))
  } catch {
    /* ignore */
  }
}

/** 内容指纹：同一份文件拖两次只存一份 */
export async function hashBuffer(buf: ArrayBuffer): Promise<string> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', buf)
    return [...new Uint8Array(digest)]
      .slice(0, 12)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  } catch {
    /* 非安全上下文下没有 subtle，退回简单哈希 */
    let h = 2166136261
    const view = new Uint8Array(buf)
    for (let i = 0; i < view.length; i += 97) {
      h ^= view[i]
      h = Math.imul(h, 16777619)
    }
    return (h >>> 0).toString(16).padStart(8, '0')
  }
}

/** 字符串内容的哈希（页面 HTML 之类） */
export async function sha256Hex(text: string): Promise<string> {
  const buf = new TextEncoder().encode(text)
  try {
    const d = await crypto.subtle.digest('SHA-256', buf)
    return [...new Uint8Array(d)]
      .slice(0, 12)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  } catch {
    return await hashBuffer(buf.buffer as ArrayBuffer)
  }
}

export const idbRef = (hash: string) => 'idb:' + hash

export const hashOfRef = (ref?: string): string | null =>
  ref && ref.startsWith('idb:') ? ref.slice(4) : null

/** 清空所有二进制资产（清空重置时用 —— 以前只删 localStorage，原件一直留着） */
export async function clearAllAssets(): Promise<void> {
  try {
    await tx('readwrite', (s) => s.clear())
  } catch {
    /* ignore */
  }
}
