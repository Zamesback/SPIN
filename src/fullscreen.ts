import { useEffect, useState } from 'react'

/**
 * 绿色交通灯 = 浏览器全屏（把整个视窗铺满）。
 * 再点一次退出，回到「内容很多」的常规视图。
 */
export async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen()
    } else {
      await document.documentElement.requestFullscreen()
    }
  } catch {
    /* 用户拒绝或浏览器不允许，静默即可 */
  }
}

export function useIsFullscreen(): boolean {
  const [on, setOn] = useState(!!document.fullscreenElement)
  useEffect(() => {
    const sync = () => setOn(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  return on
}
