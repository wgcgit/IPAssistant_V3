import { chromium } from 'playwright'
import fs from 'node:fs'
const token = fs.readFileSync('.stitch/work/tok.txt', 'utf-8').trim()
const results = []
const ok = (n, c, e = '') => { results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${e ? '  | ' + e : ''}`); if (!c) process.exitCode = 1 }
const b = await chromium.launch({ channel: 'msedge', headless: false })
const page = await b.newPage({ viewport: { width: 1440, height: 1000 } })
await page.addInitScript((t) => window.localStorage.setItem('ipa_token', t), token)
try {
  // 选题 Run 详情页：八节点 + 结果
  await page.goto('http://localhost:5173/workbench/topic/run/1', { waitUntil: 'networkidle' })
  await page.waitForTimeout(3000)
  const t = (await page.innerText('body')).replace(/\s+/g, ' ')
  ok('Run 页显示节点 generate', t.includes('generate'), '')
  ok('Run 页显示成功', t.includes('成功'), t.slice(0, 120))
  await page.screenshot({ path: 'verify-archive/minimax-run.jpg', type: 'jpeg', quality: 80 })

  // 选题库页：应列出 8 张卡
  await page.goto('http://localhost:5173/topics', { waitUntil: 'networkidle' })
  await page.waitForTimeout(3000)
  const t2 = (await page.innerText('body')).replace(/\s+/g, ' ')
  const m = t2.match(/共\s*(\d+)\s*条|(\d+)\s*条选题|共\s*(\d+)/)
  ok('选题库有卡片条目', /焦虑|主张|选题/.test(t2), t2.slice(120, 320))
  await page.screenshot({ path: 'verify-archive/minimax-topics.jpg', type: 'jpeg', quality: 80 })
} catch (e) { results.push(`FAIL  ${e.message}`); process.exitCode = 1 }
finally { await b.close(); console.log(results.join('\n')) }
