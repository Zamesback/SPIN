/**
 * 外壳适配层。
 *
 * 目前只有 web 版，所以这里几乎是空的。
 * 将来做桌面壳时，宿主能力从这里注入（原代码见 desktop-shell/）。
 */

interface SpinHost {
  platform?: string
  version?: string
}

const host = (): SpinHost | undefined =>
  (window as unknown as { spinHost?: SpinHost }).spinHost

export const isApp = (): boolean => !!host()

/** 在桌面壳里跑的时候，给 <html> 加标记给交通灯让位 */
export function markAppMode(): void {
  if (typeof window === 'undefined') return
  if (host()) document.documentElement.classList.add('is-app')
}
