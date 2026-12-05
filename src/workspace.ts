import JSZip from 'jszip'
import type { Board, Camera, Evidence } from './types'
import { packAssets, unpackAssets } from './bundle'

/**
 * .spinwork = 整个工作区的备份（所有板 + 全局库 + 资产）
 * 用来换机器 / 换壳 / 换浏览器时把数据搬走。
 */

export const WORKSPACE_VERSION = 1

export interface WorkspaceManifest {
  v: number
  kind: 'spin.workspace'
  exportedAt: string
  boards: Board[]
  library: Evidence[]
  currentId: string | null
  camera: Camera
}

export async function exportWorkspace(w: {
  boards: Board[]
  library: Evidence[]
  currentId: string | null
  camera: Camera
}): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip()
  const library = await packAssets(zip, w.library)
  const manifest: WorkspaceManifest = {
    v: WORKSPACE_VERSION,
    kind: 'spin.workspace',
    exportedAt: new Date().toISOString(),
    boards: w.boards,
    library,
    currentId: w.currentId,
    camera: w.camera,
  }
  zip.file('manifest.json', JSON.stringify(manifest))
  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  })
  const d = new Date()
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(
    d.getDate(),
  ).padStart(2, '0')}`
  return { blob, filename: `Spin工作区-${stamp}.spinwork` }
}

export async function readWorkspace(file: File): Promise<WorkspaceManifest> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(file)
  } catch {
    throw new Error('不是有效的 .spinwork 文件')
  }
  const mf = zip.file('manifest.json')
  if (!mf) throw new Error('缺少 manifest.json')
  const data = JSON.parse(await mf.async('string')) as WorkspaceManifest
  if (data?.kind !== 'spin.workspace' || !Array.isArray(data.boards)) {
    throw new Error('不是 Spin 工作区备份')
  }
  if (data.v !== WORKSPACE_VERSION) {
    throw new Error(`版本不支持（文件 v${data.v}，当前 v${WORKSPACE_VERSION}）`)
  }
  data.library = await unpackAssets(zip, data.library ?? [])
  return data
}
