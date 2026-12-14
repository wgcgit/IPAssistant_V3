import { chromium } from 'playwright'
import fs from 'node:fs'
const b = await chromium.launch({ channel: 'msedge', headless: true })
const p = await b.newPage({ viewport: { width: 1200, height: 780 } })
const token = fs.readFileSync('.stitch/work/tok.txt', 'utf-8').trim()
await p.addInitScript((t) => window.localStorage.setItem('ipa_token', t), token)
await p.goto('http://localhost:5173/competitor', { waitUntil: 'networkidle' })
await p.waitForSelector('[data-testid="competitor-table"]')
await p.screenshot({ path: 'verify-archive/view.jpg', type: 'jpeg', quality: 82 })
await b.close()
console.log('shot ok')
