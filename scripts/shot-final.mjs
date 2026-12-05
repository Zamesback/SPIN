import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const EXEC = path.join(
  homedir(),
  'Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
)
const OUT = '/tmp/final'
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const b = await chromium.launch({ executablePath: EXEC, headless: true })
const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 })
const errs = []
p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })

const drag = async (from, to, steps = 16) => {
  await p.mouse.move(from.x, from.y)
  await p.mouse.down()
  await p.mouse.move(from.x + 8, from.y + 4, { steps: 3 })
  await p.mouse.move(to.x, to.y, { steps })
  await sleep(120)
  await p.mouse.up()
  await sleep(300)
}
const stroke = async (pts) => {
  await p.mouse.move(pts[0][0], pts[0][1])
  await p.mouse.down()
  for (let i = 1; i < pts.length; i++) await p.mouse.move(pts[i][0], pts[i][1], { steps: 8 })
  await p.mouse.up()
  await sleep(140)
}

await p.goto('http://127.0.0.1:5183/', { waitUntil: 'networkidle' })
await sleep(600)
await p.screenshot({ path: `${OUT}/01-inbox.png` })

/* 现在起始页是板画廊，先进收件箱 */
if (await p.locator('.gallery').count()) {
  await p.locator('.tab', { hasText: '收件箱' }).click()
  await sleep(700)
}
await p.getByRole('button', { name: /一拍摊开/ }).click()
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
    const rows = p.locator('.tp-row')
    const total = Math.min(6, await rows.count())
    for (let i = 0; i < total; i++) await rows.nth(i).click()
    await sleep(400)
    await p.locator('.tray-pick header button').click()
    await sleep(700)
  }
}
await sleep(1900)
await p.screenshot({ path: `${OUT}/02-board.png` })

// 从料槽拖入
const ci = await p.locator('.chip').first().boundingBox().catch(() => null)
if (ci) {
  await drag(
    { x: ci.x + ci.width * 0.5, y: ci.y + ci.height * 0.5 },
    { x: 820, y: 330 },
  )
} else {
  console.log('（料槽为空，跳过拖入这一步）')
}
// 拉一条线
const src = await p.locator('[data-wire="pin-ev-interview"]').boundingBox()
const dst = await p.locator('[data-pin-id="pin-ev-photo"]').boundingBox()
await drag(
  { x: src.x + src.width / 2, y: src.y + src.height / 2 },
  { x: dst.x + dst.width / 2, y: dst.y + dst.height / 2 },
  14,
)
await sleep(400)
await p.screenshot({ path: `${OUT}/03-wire.png` })
const btn = p.locator('.rel-picker button', { hasText: '同一主体' })
if (await btn.count()) { await btn.first().click(); await sleep(500) }

// 粉笔
await p.getByRole('button', { name: '✎' }).click()
await sleep(150)
await stroke([[520, 268], [660, 232], [820, 268]])
await p.getByRole('button', { name: '▮' }).click()
await p.getByLabel('颜色 #f2d06b').click()
await stroke([[980, 700], [1180, 700], [1330, 690]])
await p.getByRole('button', { name: '✎' }).click()
await p.getByLabel('颜色 #e88a7d').click()
await stroke([[1180, 430], [1280, 380], [1400, 395], [1460, 470], [1420, 545], [1300, 560], [1195, 510], [1178, 455]])
await p.getByRole('button', { name: '✋' }).click()
await sleep(500)
await p.screenshot({ path: `${OUT}/04-chalk.png` })

// 聚焦
const t = await p.locator('[data-pin-id="pin-ev-audit"]').boundingBox()
await p.mouse.dblclick(t.x + t.width / 2, t.y + t.height / 2)
await sleep(1500)
await p.screenshot({ path: `${OUT}/05-focus.png` })
await p.mouse.move(t.x + t.width / 2, t.y + t.height / 2)
await p.mouse.wheel(0, 240)
await sleep(600)
await p.screenshot({ path: `${OUT}/06-focus-scrolled.png` })
await p.keyboard.press('Escape')
await sleep(1300)

// 检视面板
const one = await p.locator('[data-pin-id="pin-ev-interview"]').boundingBox()
await p.mouse.click(one.x + one.width / 2, one.y + one.height / 2)
await sleep(700)
await p.screenshot({ path: `${OUT}/07-inspector.png` })

await b.close()
console.log('errors:', errs.length ? errs : 'none')
