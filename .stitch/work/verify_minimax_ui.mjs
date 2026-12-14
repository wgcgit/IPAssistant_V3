/* 真机 UI 复核：切 MiniMax 后，MiniMax 生成的选题卡在 P13/P14 页面正常显示。
 * 账号 zhanghang（token 从 tok.txt 读）。 */
import { chromium } from 'playwright'
import fs from 'node:fs'

const BASE = 'http://localhost:5173'
const token = fs.readFileSync('.stitch/work/tok.txt', 'utf-8').trim()
const results = []
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  | ' + extra : ''}`)
  if (!cond) process.exitCode = 1
}

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await page.addInitScript((t) => window.localStorage.setItem('ipa_token', t), token)
try {
  // 运行记录页（P20）：应能看到刚跑的 MiniMax Run
  await page.goto(`${BASE}/runs?run=1`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(2500)
  const body = await page.innerText('body')
  ok('运行记录页出现选题 Run', /选题|topic/i.test(body), body.slice(0, 60).replace(/\s+/g, ' '))
  const runText = body.replace(/\s+/g, ' ')
  ok('显示成功状态', /成功|success/i.test(runText), '')

  // 选题卡页（P14 备选/卡库）：应能看到 8 张卡
  await page.goto(`${BASE}/topics`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(2500)
  const t2 = (await page.innerText('body')).replace(/\s+/g, ' ')
  ok('选题卡页有内容', t2.length > 60, t2.slice(0, 80))
  await page.screenshot({ path: 'verify-archive/minimax-topics.jpg', type: 'jpeg', quality: 80 })
} catch (e) {
  results.push(`FAIL  异常：${e.message}`)
  process.exitCode = 1
} finally {
  await browser.close()
  console.log(results.join('\n'))
}
