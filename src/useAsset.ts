import { useEffect, useState } from 'react'
import { getAsset, hashOfRef } from './assets'

/** 按 asset.ref（'idb:<hash>'）取回二进制 */
export function useAssetBlob(ref?: string): Blob | undefined {
  const [blob, setBlob] = useState<Blob | undefined>(undefined)
  useEffect(() => {
    const hash = hashOfRef(ref)
    if (!hash) {
      setBlob(undefined)
      return
    }
    let alive = true
    void getAsset(hash).then((b) => {
      if (alive) setBlob(b)
    })
    return () => {
      alive = false
    }
  }, [ref])
  return blob
}

/** 文本类资产（抓来的页面 HTML） */
export function useAssetText(ref?: string): string | undefined {
  const blob = useAssetBlob(ref)
  const [text, setText] = useState<string | undefined>(undefined)
  useEffect(() => {
    if (!blob) {
      setText(undefined)
      return
    }
    let alive = true
    void blob.text().then((t) => {
      if (alive) setText(t)
    })
    return () => {
      alive = false
    }
  }, [blob])
  return text
}

/** 图片之类直接用 object URL */
export function useObjectUrl(ref?: string): string | undefined {
  const blob = useAssetBlob(ref)
  const [url, setUrl] = useState<string | undefined>(undefined)
  useEffect(() => {
    if (!blob) {
      setUrl(undefined)
      return
    }
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}
