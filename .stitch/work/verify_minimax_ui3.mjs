import { chromium } from 'playwright'
import fs from 'node:fs'
const token = fs.readFileSync('.stitch/work/tok.txt', 'utf-8').trim()
const b = await chromium.launch({ channel: 'msedge', headless: false })
const page = await b.newPage({ viewport: { width: 1440, height: 1100 } })
await page.addInitScript((t) => window.localStorage.setItem('ipa_token', t), token)
for (const [label, url] of [['run', 'http://localhost:5173/workbench/topic/run/1'], ['review', 'http://localhost:5173/workbench/topic/review/1']]) {
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(4000)
  const t = (await page.innerText('body')).replace(/\s+/g, ' ')
  console.log(`\n=== ${label} === 长度=${t.length}`)
  console.log(t.slice(150, 900))
  await page.screenshot({ path: `verify-archive/minimax-${label}.jpg`, type: 'jpeg', quality: 80 })
}
await b.close()
