import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const EXEC = path.join(
  homedir(),
  'Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
)
const OUT = '/tmp/v6'
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const b = await chromium.launch({ executablePath: EXEC, headless: true })
const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 })
const errs = []
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })

// 每次先退出聚焦（拉远），再双击下一块 —— 这才是真实讲法
const walk = async (id, wait = 1500) => {
  /* 传 id 就用固定卡；传 null 就取板上第一张（素材跟着板走之后，种子数据不一定在） */
  const sel = id ? `[data-pin-id="${id}"]` : '[data-pin]'
  const node = p.locator(sel).first()
  if (!(await node.count())) return
  const bb = await node.boundingBox()
  await p.mouse.dblclick(bb.x + bb.width / 2, bb.y + bb.height / 2)
  await sleep(wait)
}

await p.goto('http://127.0.0.1:5183/', { waitUntil: 'networkidle' })
/* 收件箱已移除（素材跟着板走）：直接从板画廊进第一块板 */
if (await p.locator('.gallery').count()) {
  const first = p.locator('.gal-card').first()
  if (await first.count()) {
    await first.click()
  } else {
    await p.locator('.gal-new').click()
  }
  await sleep(1200)
}
/* 侧栏默认收起了，这里展开，后面的断言按展开态走 */
await sleep(1600)
if (await p.locator('.sb-handle').count()) {
  const sbw = await p.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)
  if (sbw < 10) await p.locator('.sb-handle').click()
}
await sleep(600)
if (await p.locator('.cside-handle').count()) {
  const cw = await p.locator('.cside').evaluate((el) => el.getBoundingClientRect().width)
  if (cw < 10) await p.locator('.cside-handle').click()
}
await sleep(600)
/* 料槽现在是每块板自己的，新板是空的 —— 先挑几份进来 */
if (await p.locator('.cside-add').count()) {
  const n = await p.locator('.chip').count()
  if (n === 0) {
    await p.locator('.cside-add').click()
    await sleep(600)
    const boxes = p.locator('.tp-row input')
    const total = Math.min(6, await boxes.count())
    for (let i = 0; i < total; i++) await boxes.nth(i).check()
    await sleep(400)
    await p.locator('.tray-pick header button').click()
    await sleep(700)
  }
}
await sleep(1900)

await walk(null)
await p.keyboard.press('Escape'); await sleep(1200)
await walk('pin-ev-audit', 2200)
await p.screenshot({ path: `${OUT}/a-rec.png` })
await p.keyboard.press('Escape'); await sleep(1200)
await walk('pin-ev-reg')
await p.keyboard.press('Escape'); await sleep(1200)
await walk('pin-ev-transfer')
await p.keyboard.press('Escape'); await sleep(1400)
/* 走位录制已暂停（RECORD_VISITS=false），这条路径不再出现提示；
   等它恢复再跑后面的存档/脚本断言 */
const trackCount = await p.locator('.save-track').count()
console.log('save-track count:', trackCount)
await p.screenshot({ path: `${OUT}/b-prompt.png` })
if (trackCount) {
  await p.locator('.st-main').click()
  await sleep(700)
  await p.screenshot({ path: `${OUT}/c-saved.png` })

  await p.locator('.track-btn').click()
  await sleep(500)
  await p.screenshot({ path: `${OUT}/d-menu.png` })
} else {
  console.log('走位录制已关闭 —— 跳过存脚本断言')
}

/* 回放依赖刚才存的脚本；录制关掉后没有脚本可放，跳过 */
const playCount = await p.locator('.tm-play').count()
console.log('可回放脚本:', playCount)
if (playCount) {
  await p.locator('.tm-play').first().click()
  await sleep(1500)
  await p.screenshot({ path: `${OUT}/e-play1.png` })
  await sleep(2600)
  await p.screenshot({ path: `${OUT}/f-play2.png` })
  await sleep(9000)
  await p.screenshot({ path: `${OUT}/g-done.png` })
}
console.log('errors:', errs.length ? errs : 'none')
await b.close()
