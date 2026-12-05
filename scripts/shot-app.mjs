import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const b = await chromium.connectOverCDP('http://127.0.0.1:9333')
const ctx = b.contexts()[0]
const p = ctx.pages()[0] || await ctx.waitForEvent('page')
await sleep(2500)
console.log('title:', await p.title())
console.log('url:', p.url())
console.log('有内容:', await p.locator('.app, .board-root, .inbox').count())
mkdirSync('/tmp/v28',{recursive:true})
await p.screenshot({path:'/tmp/v28/app.png'})
await b.close()
