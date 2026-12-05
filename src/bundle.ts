import JSZip from 'jszip'
import type { Evidence } from './types'
import { getAsset, hashOfRef, idbRef, putAsset } from './assets'

/**
 * 资产打包：把证据引用的二进制（原件 PDF / 图片 / 抓来的 HTML）
 * 一起塞进 zip 的 assets/，让导出的文件真的自包含。
 */

const EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'text/html': 'html',
  'text/markdown': 'md',
  'text/plain': 'txt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'docx',
}

const extOf = (mime: string) => EXT[mime] ?? 'bin'

/** 导出：把 idb: 引用换成 assets/ 里的文件引用 */
export async function packAssets(
  zip: JSZip,
  list: Evidence[],
): Promise<Evidence[]> {
  const folder = zip.folder('assets')
  const out: Evidence[] = []
  for (const e of list) {
    const copy: Evidence = { ...e }
    for (const key of ['asset', 'captured'] as const) {
      const holder = copy[key] as { ref?: string; mime?: string } | undefined
      const hash = hashOfRef(holder?.ref)
      if (!holder || !hash) continue
      const blob = await getAsset(hash)
      if (!blob) continue
      const name = `${hash}.${extOf(holder.mime ?? blob.type ?? '')}`
      folder?.file(name, blob)
      holder.ref = 'asset:' + name
    }
    out.push(copy)
  }
  return out
}

/** 导入：把 assets/ 里的文件写回 IndexedDB，引用改回 idb: */
export async function unpackAssets(
  zip: JSZip,
  list: Evidence[],
): Promise<Evidence[]> {
  const out: Evidence[] = []
  for (const e of list) {
    const copy: Evidence = { ...e }
    for (const key of ['asset', 'captured'] as const) {
      const holder = copy[key] as { ref?: string } | undefined
      if (!holder?.ref?.startsWith('asset:')) continue
      const name = holder.ref.slice(6)
      const f = zip.file('assets/' + name)
      if (!f) continue
      const blob = await f.async('blob')
      const hash = name.replace(/\.[^.]+$/, '')
      await putAsset(hash, blob)
      holder.ref = idbRef(hash)
    }
    out.push(copy)
  }
  return out
}
