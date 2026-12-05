/**
 * 黑板上的字用哪套字体。
 * 只列本机真有的：马善政楷书是自托管的，其余走 macOS 系统字体。
 */
export interface ChalkFont {
  id: string
  name: string
  stack: string
}

export const CHALK_FONTS: ChalkFont[] = [
  {
    id: 'hand',
    name: '手写楷书',
    stack: `'Spin Chalk', 'Kaiti SC', 'STKaiti', serif`,
  },
  { id: 'kai', name: '楷体', stack: `'Kaiti SC', 'STKaiti', 'Kai', serif` },
  { id: 'song', name: '宋体', stack: `'Songti SC', 'STSong', serif` },
  { id: 'hei', name: '黑体', stack: `'PingFang SC', 'Heiti SC', sans-serif` },
]

const KEY = 'spin.font.chalk'

export function currentChalkFont(): string {
  try {
    const id = localStorage.getItem(KEY)
    if (id && CHALK_FONTS.some((f) => f.id === id)) return id
  } catch {
    /* ignore */
  }
  return 'hand'
}

export function applyChalkFont(id: string): void {
  const f = CHALK_FONTS.find((x) => x.id === id) ?? CHALK_FONTS[0]
  document.documentElement.style.setProperty('--chalk', f.stack)
  try {
    localStorage.setItem(KEY, f.id)
  } catch {
    /* ignore */
  }
}
