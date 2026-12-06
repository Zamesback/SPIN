/**
 * 导出文件：优先用系统的「存储为」对话框（可以直接覆盖原文件），
 * 浏览器不支持时退回普通下载。
 */

export type SaveResult = 'picked' | 'downloaded' | 'cancelled'

interface PickerWindow {
  showSaveFilePicker?: (o: {
    suggestedName?: string
    types?: { description: string; accept: Record<string, string[]> }[]
  }) => Promise<FileSystemFileHandle>
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

export async function saveBlob(
  blob: Blob,
  filename: string,
  types?: { description: string; accept: Record<string, string[]> }[],
): Promise<SaveResult> {
  const w = window as unknown as PickerWindow
  if (w.showSaveFilePicker) {
    try {
      /* 有些环境（无头 / 策略限制）会把这个 Promise 挂住不返回，
         加个超时兜底，超时就退回普通下载，不让用户"点了没反应"。 */
      const handle = await Promise.race([
        w.showSaveFilePicker({
          suggestedName: filename,
          ...(types ? { types } : {}),
        }),
        new Promise<never>((_, rej) =>
          setTimeout(() => rej(Object.assign(new Error('picker-timeout'), { name: 'Timeout' })), 20000),
        ),
      ])
      const writable = (await (
        handle as unknown as {
          createWritable: () => Promise<{
            write: (b: Blob) => Promise<void>
            close: () => Promise<void>
          }>
        }
      ).createWritable())
      await writable.write(blob)
      await writable.close()
      return 'picked'
    } catch (err) {
      if ((err as Error).name === 'AbortError') return 'cancelled'
      /* 其它错误（比如浏览器策略不允许）就走下载 */
    }
  }
  downloadBlob(blob, filename)
  return 'downloaded'
}

/** 文件名安全化 */
export function safeName(s: string, fallback = '未命名'): string {
  return (s || fallback).replace(/[\\/:*?"<>|]/g, '_').slice(0, 80)
}
