import JSZip from 'jszip'
import type { Board, Evidence } from './types'
import { packAssets, unpackAssets } from './bundle'

/**
 * .spinboard = 一个 zip
 *
 *   manifest.json   Board + 被引用的 Evidence + 版本号
 *   assets/         预留：将来把快照的 CSS / 图片内联在这里，才谈得上字节级冻结
 *
 * 为什么是 zip 而不是裸 JSON：格式定错要迁移，zip 现在能装文本、以后能装二进制。
 */

export const SPINBOARD_VERSION = 1

export interface SpinboardManifest {
  v: number
  kind: 'spin.board'
  exportedAt: string
  board: Board
  library: Evidence[]
}

function safeName(title: string): string {
  return (title || 'board').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60)
}

export async function exportSpinboard(
  board: Board,
  library: Evidence[],
): Promise<{ blob: Blob; filename: string }> {
  /* 只带板上真正引用到的证据 —— 料槽里没钉的不算这块板的一部分 */
  const used = new Set(board.pins.map((p) => p.evidenceId))
  const manifest: SpinboardManifest = {
    v: SPINBOARD_VERSION,
    kind: 'spin.board',
    exportedAt: new Date().toISOString(),
    board,
    library: library.filter((e) => used.has(e.id)),
  }
  const zip = new JSZip()
  /* 原件 + 抓来的页面一起打包，导出的文件才真的自包含 */
  manifest.library = await packAssets(zip, manifest.library)
  zip.file('manifest.json', JSON.stringify(manifest))
  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  })
  return { blob, filename: `${safeName(board.title)}.spinboard` }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export async function readSpinboard(
  file: File,
): Promise<{ board: Board; library: Evidence[] }> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(file)
  } catch {
    throw new Error('不是有效的 .spinboard 文件')
  }
  const mf = zip.file('manifest.json')
  if (!mf) throw new Error('缺少 manifest.json')
  let data: SpinboardManifest
  try {
    data = JSON.parse(await mf.async('string')) as SpinboardManifest
  } catch {
    throw new Error('manifest 解析失败')
  }
  if (!data?.board || !Array.isArray(data.board.pins)) throw new Error('板数据损坏')
  if (data.v !== SPINBOARD_VERSION) {
    throw new Error(`版本不支持（文件 v${data.v}，当前 v${SPINBOARD_VERSION}）`)
  }
  data.library = await unpackAssets(zip, data.library ?? [])
  /* 老文件可能缺字段，补齐再进内存 */
  const board: Board = {
    ...data.board,
    relations: Array.isArray(data.board.relations) ? data.board.relations : [],
    chalk: Array.isArray(data.board.chalk) ? data.board.chalk : [],
    chalkText: Array.isArray(data.board.chalkText) ? data.board.chalkText : [],
    tracks: Array.isArray(data.board.tracks) ? data.board.tracks : [],
  }
  return { board, library: Array.isArray(data.library) ? data.library : [] }
}
