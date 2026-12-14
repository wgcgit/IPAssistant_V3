import { chromium } from 'playwright'
import fs from 'node:fs'
const b = await chromium.launch({ channel: 'msedge', headless: true })
const p = await b.newPage({ viewport: { width: 900, height: 420 }, deviceScaleFactor: 1 })
const token = fs.readFileSync('.stitch/work/tok.txt', 'utf-8').trim()
await p.addInitScript((t) => window.localStorage.setItem('ipa_token', t), token)
await p.goto('http://localhost:5173/competitor', { waitUntil: 'networkidle' })
await p.waitForSelector('[data-testid="competitor-table"]')
await p.locator('[data-testid="archive-filter"]').screenshot({ path: 'verify-archive/filter.jpg', type: 'jpeg', quality: 70 })
await p.locator('tbody tr').first().screenshot({ path: 'verify-archive/row.jpg', type: 'jpeg', quality: 70 })
await b.close()
console.log('ok')
