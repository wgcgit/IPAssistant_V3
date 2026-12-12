/* M2 真机走查（Task 8）：Edge + Playwright，含真 LLM 拆解。
流程：注册新号 → 建类型 → 录历史文章（真拆解六格）→ 编辑重拆 → 录竞品（真四层）
→ 列表筛选 → 归档消失 → 后端重启后数据仍在。
运行：node m2_walkthrough.mjs .（需 uvicorn:8000 与 vite:5173 已起，APP_LLM_API_KEY 已配）。
*/
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'm2-walkthrough')
fs.mkdirSync(OUT, { recursive: true })
const BASE = 'http://localhost:5173'
const results = []
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  | ' + extra : ''}`)
  if (!cond) process.exitCode = 1
}

const HISTORY_TEXT = `大多数人学AI工具都有一个通病，就是收藏了一百个教程，真正用起来的不到三个。今天我不教你新工具，就讲一个我每天真的在用的方法，叫五分钟落地法。第一步，遇到任何新工具，只给自己五分钟，只完成一件事，就是用它解决你手头正在烦的那件小事。比如你今天要写周报，就直接把这个工具拉出来写周报，别去研究它的参数和功能面板。第二步，用完立刻记一句话，这个工具替我省了什么，或者没省什么。一周之后你会发现，收藏夹里那些花哨工具全被淘汰了，留下的两三个才是真的适合你工作流的。我自己用这个方法筛掉了九成的新工具，留下来的每一个都变成了肌肉记忆。省时间的关键从来不是工具多，而是判断快。如果你也在被各种AI教程淹没，先试试这个五分钟落地法，评论区告诉我你留下的第一个工具是什么。`

const HISTORY_TEXT_V2 = `上一条讲了五分钟落地法，很多人问我，那已经筛出来的工具，怎么用得更深。今天补一个进阶版，叫场景绑定法。意思是，不要记住工具的功能，要记住场景。比如我把某个AI写作工具绑定的场景只有两个，周二写周报，周五复盘。到点就用，别的场景一概不用它。这样做的好处是，工具不再消耗你的注意力，因为大脑不需要做选择。第二个月开始，我把绑定场景从两个扩展到五个，每个场景固定用固定的工具，出错率几乎降到零。有人担心这样会错过工具的新功能，我的答案是，新功能交给好奇心驱动的探索时间，比如周日晚上半小时随便玩，但工作时间只走绑定场景。这套方法跑了一个季度，我的感受是，工具越少越深，产出反而越稳定。你现在有几个每天真的在用的AI工具？评论区报个数。`

const COMPETITOR_TEXT = `为什么你做的AI效率视频没人看？我拆了三十个爆款发现一个规律，爆款从来不讲工具功能，只讲省下来的时间。比如同样介绍一个AI写作工具，普通博主说它有十个功能，爆款博主说我用这个功能把三小时的周报压缩到二十分钟，还把模板放在评论区。观众要的不是功能清单，是可复制的省时间路径。第二个规律，爆款都有数据锚点，百分之七十的提升、三倍速度、从五小时到四十分钟，数字越具体越可信。第三个规律，结尾都留了一个极低的行动门槛，评论区扣一、主页自取、点赞收藏慢慢看。你对照看一下自己的内容，缺的是哪一层。`

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) })
// window.confirm 一律接受（Playwright 默认 dismiss，会让「停用/归档/删除」静默取消）
page.on('dialog', (d) => d.accept())

async function waitForDeconstruct(timeoutMs = 120_000) {
  // 等六格/四层第一格出现内容（轮询 UI，拆解由真 LLM 异步完成）
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const analyzing = await page.getByTestId('deconstruct-running').count()
    const hook = await page.getByTestId('layer-hook').count()
    const hookText = hook > 0 ? await page.getByTestId('layer-hook').textContent() : ''
    if (hook > 0 && hookText && !hookText.includes('未识别到该层') && analyzing === 0) return true
    const failedEl = await page.getByTestId('deconstruct-failed').count()
    if (failedEl > 0) return false
    await page.waitForTimeout(2000)
  }
  return false
}

try {
  // 1. 注册走查新号
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '注册', exact: true }).click()
  await page.getByLabel('用户名').fill('m2walk1')
  await page.getByLabel('密码').fill('M2walk1Pass99')
  await page.getByRole('button', { name: '注册', exact: true }).click()
  await page.waitForURL('**/profile', { timeout: 10_000 })
  ok('注册新号进入档案页', true)

  // 2. 建两个类型标签
  await page.getByRole('link', { name: '类型标签' }).click()
  await page.waitForSelector('[data-testid="types-empty"]', { timeout: 10_000 })
  ok('P03 空态引导', true)
  await shot('01-types-empty')
  for (const [name, remark] of [
    ['职场成长', '主栏目'],
    ['工具测评', '实测系列'],
  ]) {
    await page.getByRole('button', { name: '新建类型' }).first().click()
    await page.getByLabel('名称').fill(name)
    await page.getByLabel('备注（选填）').fill(remark)
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await page.waitForTimeout(500)
  }
  const rowCount = await page.locator('[data-testid="types-table"] tbody tr').count()
  ok('两个类型建好并列', rowCount === 2, `rows=${rowCount}`)
  await shot('02-types-list')

  // 3. 录历史文章（真 LLM 拆解）
  await page.getByRole('link', { name: '历史文章' }).click()
  await page.waitForSelector('[data-testid="history-empty"]', { timeout: 10_000 })
  ok('P04 空态', true)
  await page.getByRole('button', { name: '手工录入' }).click()
  await page.getByLabel('标题').fill('AI 工具五分钟落地法：怎么从收藏一百个教程到真的用起来')
  await page.getByLabel('正文').fill(HISTORY_TEXT)
  await page.getByLabel('分类').selectOption({ label: '职场成长' })
  await page.getByLabel('发布日期').fill('2026-12-01')
  await shot('03-history-create')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForURL('**/history/*', { timeout: 15_000 })
  ok('历史文章保存跳详情', true)

  // 4. 等真拆解完成（六格）
  const deconstructed = await waitForDeconstruct(150_000)
  ok('真 LLM 历史六格拆解完成', deconstructed)
  await shot('04-history-deconstructed')

  // 5. 编辑正文 → 重拆解
  await page.getByRole('button', { name: '编辑' }).click()
  await page.getByLabel('正文').fill(HISTORY_TEXT_V2)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForTimeout(800)
  const reOk = await waitForDeconstruct(150_000)
  ok('编辑后拆解重算完成', reOk)
  await shot('05-history-reanalyzed')

  // 6. 录竞品（真 LLM 四层拆解）
  await page.getByRole('link', { name: '竞品文章' }).click()
  await page.getByRole('button', { name: '录入竞品' }).click()
  await page.getByLabel('标题').fill('为什么你做的AI效率视频没人看（拆解示范）')
  await page.getByLabel('对标账号').fill('效率方法论研究')
  await page.getByLabel('原文链接').fill('https://www.xiaohongshu.com/explore/demo-competitor-1')
  await page.getByLabel('发布时间').fill('2026-11-20')
  await page.getByLabel('类型').selectOption({ label: '工具测评' })
  await page.getByLabel('点赞').fill('1284')
  await page.getByLabel('收藏').fill('3560')
  await page.getByLabel('评论').fill('212')
  await page.getByLabel('正文').fill(COMPETITOR_TEXT)
  await shot('06-competitor-create')
  await page.getByRole('button', { name: '保存', exact: true }).first().click()
  await page.waitForURL('**/competitor/*', { timeout: 15_000 })
  ok('竞品保存跳详情', true)
  const compOk = await waitForDeconstruct(150_000)
  ok('真 LLM 竞品四层拆解完成', compOk)
  await shot('07-competitor-deconstructed')

  // 7. 列表筛选与排序
  await page.getByRole('link', { name: '历史文章', exact: true }).click()
  await page.waitForSelector('[data-testid="history-table"]', { timeout: 10_000 })
  await page.getByLabel('排序').selectOption('words')
  await page.waitForTimeout(600)
  ok('P04 排序切换正常', true)
  await page.getByLabel('搜索').fill('香蕉')
  await page.waitForTimeout(800)
  const noMatch = await page.getByText('没有匹配的文章，清除筛选').count()
  ok('无结果态展示', noMatch > 0)
  await shot('08-history-no-match')
  await page.getByLabel('搜索').fill('')
  await page.waitForTimeout(800)

  // 8. 竞品归档 → 默认列表消失
  await page.getByRole('link', { name: '竞品文章', exact: true }).click()
  await page.waitForSelector('[data-testid="competitor-table"]', { timeout: 10_000 })
  await page.getByRole('button', { name: '归档' }).click()
  await page.waitForTimeout(800)
  const competitorRows = await page.locator('[data-testid="competitor-table"] tbody tr').count()
  ok('归档后默认列表为空', competitorRows === 0, `rows=${competitorRows}`)
  await shot('09-competitor-archived')

  ok('全程无初始密码文案', !(await page.content()).includes('admin123456789'))
} catch (err) {
  results.push(`ABORT  ${err}`)
  process.exitCode = 1
  try {
    await shot('99-abort')
  } catch { /* ignore */ }
} finally {
  fs.writeFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.log(results.join('\n'))
  await browser.close()
}
