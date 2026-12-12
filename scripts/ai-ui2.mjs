import { chromium } from 'playwright-core'
import { homedir } from 'node:os'
import path from 'path'
const EXEC = path.join(homedir(),'Library/Caches/ms-playwright/chromium-1228/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing')
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms))
const KEY=process.env.SPIN_KEY||''
const b=await chromium.launch({executablePath:EXEC,headless:true})
const p=await b.newPage({viewport:{width:1440,height:900}})
p.setDefaultTimeout(400000)
p.on('dialog',d=>d.accept())
p.on('pageerror',e=>console.log('PAGEERR', e.message.slice(0,120)))
const t0log=[]
p.on('requestfinished', (r)=>{
  const u=r.url()
  if (u.includes('/ai-proxy') || u.includes('/search') || u.includes('/read')) {
    t0log.push({u:u.replace('http://localhost:5183','').slice(0,40), ms:Date.now()-T0})
  }
})
let T0=Date.now()
await p.goto('http://localhost:5183/',{waitUntil:'domcontentloaded'}); await sleep(1500)
await p.evaluate((k)=>{
  localStorage.clear()
  localStorage.setItem('spin.ai.v1', JSON.stringify({baseUrl:'/ai-proxy/zen/go/v1',apiKey:k,model:'deepseek-v4.1-flash'}))
  localStorage.setItem('spin.ai.on','1')
}, KEY)
await p.reload({waitUntil:'domcontentloaded'}); await sleep(1600)
await p.locator('.gal-new').click(); await sleep(2200)
await p.locator('button',{hasText:'问 AI'}).first().click(); await sleep(600)

async function ask(q, label){
  T0=Date.now(); t0log.length=0
  await p.locator('.chat textarea').fill(q)
  await p.locator('.chat-input button').click()
  for (let i=0;i<120;i++){
    await sleep(1500)
    const last = await p.locator('.chat-msg').last().innerText().catch(()=>'')
    const err = await p.locator('.chat-err').innerText().catch(()=>'')
    if (err.trim()) { console.log(label,'❌ 错误:', err.trim().slice(0,80), '|', Math.round((Date.now()-T0)/1000)+'s'); return }
    if (last.trim() && !last.includes('思考中')) {
      console.log(label,'✅', Math.round((Date.now()-T0)/1000)+'s |', last.replace(/\s+/g,' ').slice(0,70))
      console.log('   请求:', JSON.stringify(t0log))
      return
    }
  }
  console.log(label,'⏱ 超时未返回')
}
await ask('一句话说明 AIDC 备电和普通机房备电的最大区别（不用搜索）','[普通问题]')
await ask('搜一下 AIDC 备电最新的市场规模数据','[要搜索]')
await b.close()
