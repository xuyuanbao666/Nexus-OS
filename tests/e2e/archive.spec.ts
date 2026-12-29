import { test, expect, type Page } from '@playwright/test'
import { demo } from '../../src/domain/offline'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).first()
const dialog = (p: Page) => p.getByRole('dialog', { name: '改动预览' })
const shot = async (p: Page, name: string) => {
  if (process.env.CAPTURE) {
    mkdirSync('docs/screenshots', { recursive: true })
    await p.mouse.move(5, 68)
    await p.waitForTimeout(300)
    await p.screenshot({ path: 'docs/screenshots/browser-' + name + '.png' })
  }
}
async function manifest(p: Page) {
  const rows = await p.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => {
      const req = indexedDB.open('nexus-os.preview.v1')
      req.onsuccess = () => r(req.result)
    })
    const tx = db.transaction(['nodes', 'bodies'])
    const read = <T>(req: IDBRequest<T>) => new Promise<T>((r) => (req.onsuccess = () => r(req.result)))
    const nodes = await read(tx.objectStore('nodes').getAll())
    const result = await Promise.all(
      nodes.map(async (n) => ({
        path: n.path as string,
        modified: n.modified as number,
        text: (await read(tx.objectStore('bodies').get(n.path))) as string | undefined,
      })),
    )
    db.close()
    return result
  })
  return rows.map(({ path, modified, text }) => ({
    path,
    modified,
    digest: text === undefined ? 'dir' : createHash('sha256').update(text).digest('hex'),
  }))
}
async function start(p: Page) {
  await p.goto('/')
  await expect(button(p, 'DNS.md')).toBeVisible()
  await expect(p.getByRole('button', { name: '计算机网络', exact: true })).toBeVisible()
}
async function preview(p: Page, mobile = false) {
  if (mobile) await button(p, 'Nexus 助手').click()
  await p.getByLabel('助手输入').fill(demo)
  await button(p, '发送').click()
  await expect(dialog(p)).toContainText('移动 3 份文件')
  await expect(dialog(p)).toContainText('新建 1 份索引')
  await expect(dialog(p)).toContainText('跳过 1 份文件')
}
test('T03 T05 取消、确认、链接、重启后撤销', async ({ page: p }, info) => {
  await start(p)
  await shot(p, 'desktop')
  const before = await manifest(p)
  await button(p, '归档网络笔记并生成索引').click()
  await expect(p.getByLabel('助手输入')).toHaveValue(demo)
  await button(p, '发送').click()
  await expect(dialog(p)).toContainText('购物清单.txt')
  expect(await manifest(p)).toEqual(before)
  await button(p, '取消').click()
  await expect(dialog(p)).toBeHidden()
  const cancelled = await manifest(p)
  expect(cancelled).toEqual(before)
  await p.keyboard.press('Control+k')
  await p.getByLabel('搜索命令').fill(demo)
  await p.keyboard.press('Enter')
  await button(p, '发送').click()
  await expect(dialog(p)).toContainText('区分递归查询与迭代查询')
  await shot(p, 'preview')
  await button(p, '确认执行').click()
  const editor = p.locator('.win-notes .article')
  await expect(editor.getByRole('heading', { name: '复习索引' })).toBeVisible()
  for (const s of ['解释双方如何确认收发能力', '区分递归查询与迭代查询', '说明租约与续租的作用'])
    await expect(editor).toContainText(s)
  const after = await manifest(p)
  expect(after.filter((f) => f.path.startsWith('学习/计算机网络/'))).toHaveLength(4)
  expect(after.filter((f) => f.path.startsWith('收件箱/'))).toEqual(
    before.filter((f) => f.path.endsWith('.txt')),
  )
  await expect(p.locator('.toast')).toBeHidden({ timeout: 7000 })
  await shot(p, 'index')
  for (const label of ['DNS 域名解析', 'DHCP 地址分配', 'TCP 三次握手']) {
    await button(p, label).click()
    await expect(editor.getByRole('heading', { name: label })).toBeVisible()
    await p.locator('.tabs').getByText('复习索引.md', { exact: true }).click()
  }
  await p.reload()
  await expect(editor.getByRole('heading', { name: '复习索引' })).toBeVisible()
  await button(p, '撤销本次归档').click()
  await button(p, '确认撤销').click()
  await expect(button(p, 'DNS.md')).toBeVisible()
  await expect(p.getByText(/已撤销 · 4\/4/)).toBeVisible()
  const undone = await manifest(p)
  expect(undone.filter((f) => f.digest !== 'dir')).toEqual(before.filter((f) => f.digest !== 'dir'))
  expect(undone).toHaveLength(before.length)
  const manifestData = JSON.stringify({ before, cancelled, after, undone }, null, 2) + '\n'
  if (process.env.NEXUS_CAPTURE_MANIFEST === '1') {
    mkdirSync('test-results', { recursive: true })
    writeFileSync('test-results/browser-manifest.json', manifestData)
  }
  await info.attach('manifest.json', {
    body: manifestData,
    contentType: 'application/json',
  })
  await shot(p, 'undone')
})
test('T04 预览中排除一份后重新纳入，版本与链接同步更新', async ({ page: p }) => {
  await start(p)
  await preview(p)
  const check = dialog(p).getByRole('checkbox', { name: 'DNS.md' })
  await check.uncheck()
  await expect(dialog(p)).toContainText('移动 2 份文件')
  await expect(dialog(p).locator('.markdown')).not.toContainText('DNS')
  await check.check()
  await expect(dialog(p).locator('.markdown')).toContainText('DNS 域名解析')
  await expect(dialog(p)).toContainText('v3')
  await p.keyboard.press('Escape')
  await expect(dialog(p)).toBeHidden()
  expect((await manifest(p)).filter((f) => f.path.startsWith('收件箱/'))).toHaveLength(4)
})
test('T05 修改索引后拒绝撤销，不误删文件', async ({ page: p }) => {
  const pauseForVideo = async () => {
    if (process.env.NEXUS_DEMO === '1') await p.waitForTimeout(1600)
  }
  await start(p)
  await pauseForVideo()
  await preview(p)
  await pauseForVideo()
  await button(p, '确认执行').click()
  await expect(button(p, '编辑')).toBeVisible()
  await pauseForVideo()
  await button(p, '编辑').click()
  await p.getByLabel('笔记正文').fill('# 我改过的内容')
  await p.keyboard.press('Control+s')
  await expect(p.getByText('已保存', { exact: true })).toBeVisible()
  const before = await manifest(p)
  await pauseForVideo()
  await button(p, '撤销本次归档').click()
  await expect(button(p, '确认撤销')).toBeVisible()
  await pauseForVideo()
  await button(p, '确认撤销').click()
  await expect(p.getByRole('alert')).toContainText('复习索引.md')
  expect(await manifest(p)).toEqual(before)
  await pauseForVideo()
})
test('T06 预览后手动保存 DNS，旧确认失效，可重算', async ({ page: p }) => {
  await start(p)
  await preview(p)
  await p.keyboard.press('Escape')
  await button(p, 'DNS.md').click()
  await button(p, '编辑').click()
  await p.getByLabel('笔记正文').fill('# DNS 笔记更新\n知识点：重新核对记录')
  await p.keyboard.press('Control+s')
  await expect(p.getByText('已保存', { exact: true })).toBeVisible()
  await button(p, '查看预览').click()
  await button(p, '确认执行').click()
  await expect(p.getByRole('alert')).toContainText('DNS.md')
  await button(p, '重新生成预览').click()
  await expect(dialog(p).locator('.markdown')).toContainText('重新核对记录')
  await button(p, '确认执行').click()
  await expect(p.locator('.article')).toContainText('重新核对记录')
})
test('T11 390 × 844 预览、确认、撤销', async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 844 })
  await p.goto('/')
  await expect(button(p, 'DNS.md')).toBeVisible()
  await preview(p, true)
  await expect(button(p, '确认执行')).toBeInViewport()
  await dialog(p).locator('.markdown').scrollIntoViewIfNeeded()
  await shot(p, 'mobile')
  await button(p, '确认执行').click()
  await expect(p.locator('.article')).toContainText('复习索引')
  await button(p, '任务中心').click()
  await button(p, '撤销本次归档').click()
  await button(p, '确认撤销').click()
  await expect(button(p, 'DNS.md')).toBeVisible()
})
test('T04 两份自建中文文档、显式多选和另一目标目录', async ({ page: p }) => {
  await start(p)
  for (const [name, text] of [
    ['光学.md', '# 光的折射\n\n要点：折射率和传播速度'],
    ['力学.txt', '验证动量守恒'],
  ]) {
    await button(p, '新建').click()
    await button(p, '新建文件').click()
    await p.getByLabel('文件名').fill(name)
    await button(p, '预览改动').click()
    await button(p, '确认执行').click()
    await p.getByLabel('笔记正文').fill(text)
    await p.keyboard.press('Control+s')
    await expect(p.getByText('已保存', { exact: true })).toBeVisible()
    await button(p, '关闭笔记').click()
  }
  for (const path of ['力学.txt', '光学.md']) await p.getByLabel('选择 ' + path).check()
  await button(p, '交给助手').click()
  await p.getByLabel('助手输入').fill('把选中的笔记移到「学习/物理」并生成索引')
  await button(p, '发送').click()
  await expect(dialog(p)).toContainText('移动 2 份文件')
  await expect(dialog(p)).not.toContainText('DNS.md')
  await button(p, '确认执行').click()
  await expect(p.locator('.article')).toContainText('验证动量守恒')
  await button(p, '光的折射').click()
  await expect(p.locator('.article')).toContainText('折射率和传播速度')
})

test('T06 预览后占用目标，改名重算并保留已有索引', async ({ page: p }) => {
  await start(p)
  await preview(p)
  await p.keyboard.press('Escape')
  await button(p, '计算机网络').click()
  await expect(p.getByText('此目录为空')).toBeVisible()
  await button(p, '新建').click()
  await button(p, '新建文件').click()
  await p.getByLabel('文件名').fill('复习索引.md')
  await button(p, '预览改动').click()
  await button(p, '确认执行').click()
  await p.getByLabel('笔记正文').fill('# 保留的内容')
  await p.keyboard.press('Control+s')
  await expect(p.getByText('已保存', { exact: true })).toBeVisible()
  await button(p, '关闭笔记').click()
  const before = await manifest(p)
  await button(p, '查看预览').click()
  await button(p, '确认执行').click()
  await expect(p.getByRole('alert')).toContainText('复习索引.md')
  expect(await manifest(p)).toEqual(before)
  await button(p, '更改索引名').click()
  await p.getByRole('dialog', { name: '修改索引文件名' }).getByLabel('文件名').fill('下周复习.md')
  await p
    .getByRole('dialog', { name: '修改索引文件名' })
    .getByRole('button', { name: '重新生成预览' })
    .click()
  await expect(dialog(p)).toContainText('下周复习.md')
  await button(p, '确认执行').click()
  await expect(p.locator('.article')).toContainText('三次握手')
  await button(p, '撤销本次归档').click()
  await button(p, '确认撤销').click()
  await expect(p.getByText(/已撤销 · 4\/4/)).toBeVisible()
  expect((await manifest(p)).filter((x) => x.digest !== 'dir')).toEqual(
    before.filter((x) => x.digest !== 'dir'),
  )
  // Starting a new plan when the name is already occupied must offer a way out.
  await p.getByLabel('助手输入').fill(demo)
  await button(p, '发送').click()
  const conflict = p.getByRole('dialog', { name: '目标已存在' })
  await expect(conflict).toContainText('复习索引.md')
  await conflict.getByLabel('索引文件名').fill('另一份复习.md')
  await conflict.getByRole('button', { name: '重新生成预览' }).click()
  await expect(dialog(p)).toContainText('另一份复习.md')
  await button(p, '取消').click()
  await expect(dialog(p)).toBeHidden()
  expect((await manifest(p)).filter((x) => x.digest !== 'dir')).toEqual(
    before.filter((x) => x.digest !== 'dir'),
  )
})

test('T04 只移动时不创建索引，给收件箱生成索引时保留原文件', async ({ page: p }) => {
  await start(p)
  const original = await manifest(p)
  const files = (rows: typeof original) => rows.filter((f) => f.digest !== 'dir')
  const send = async (q: string) => {
    const before = await manifest(p)
    await p.getByLabel('助手输入').fill(q)
    await button(p, '发送').click()
    await expect(dialog(p)).toBeVisible()
    expect(await manifest(p)).toEqual(before)
  }
  await send('把收件箱里的三份网络笔记移到「学习/计算机网络」，不要生成索引。')
  await expect(dialog(p)).toContainText('移动 3 份文件')
  await expect(dialog(p)).not.toContainText('复习索引.md')
  await button(p, '确认执行').click()
  await expect(button(p, '撤销本次归档')).toBeVisible()
  const archived = files(await manifest(p))
  expect(archived.map((f) => f.path).sort()).toEqual(
    ['DHCP.md', 'DNS.md', 'TCP.md']
      .map((name) => '学习/计算机网络/' + name)
      .concat('收件箱/购物清单.txt'),
  )
  await button(p, '撤销本次归档').click()
  await button(p, '确认撤销').click()
  await expect(button(p, 'DNS.md')).toBeVisible()
  expect(files(await manifest(p))).toEqual(files(original))

  await send('给收件箱里的三份网络笔记生成索引，不要移动文件。')
  await expect(dialog(p)).toContainText('新建 1 份索引')
  await expect(dialog(p)).toContainText('收件箱/复习索引.md')
  await expect(dialog(p).locator('.counts')).not.toContainText('移动')
  await button(p, '确认执行').click()
  await expect(p.locator('.article')).toContainText('DNS 域名解析')
  await p.reload()
  await expect(button(p, '撤销本次操作')).toBeVisible()
  const indexed = files(await manifest(p))
  expect(indexed.filter((f) => f.path !== '收件箱/复习索引.md')).toEqual(files(original))
  expect(indexed).toHaveLength(5)
  await button(p, '撤销本次操作').click()
  await button(p, '确认撤销').click()
  await expect(button(p, '撤销本次操作')).toBeHidden()
  expect(files(await manifest(p))).toEqual(files(original))
})

test('T04 对互相冲突的指令先澄清，不发出文件操作', async ({ page: p }) => {
  await start(p)
  const before = await manifest(p)
  await p.getByLabel('助手输入').fill('把收件箱里的三份网络笔记移到「学习」，不要移动文件。')
  await button(p, '发送').click()
  await expect(p.locator('.conversation')).toContainText('未生成改动')
  await expect(dialog(p)).toBeHidden()
  await expect(button(p, '查看预览')).toHaveCount(0)
  expect(await manifest(p)).toEqual(before)
})

test('T04 助手追问目录，在原会话续答生成计划，新会话不沿用', async ({ page: p }) => {
  await start(p)
  const before = await manifest(p)
  const input = p.getByLabel('助手输入')
  await input.fill('归档收件箱里的三份网络笔记并生成索引')
  await input.press('Enter')
  await expect(p.locator('.conversation')).toContainText('哪个目录')
  await input.fill('学习/本周网络课')
  await input.press('Enter')
  await expect(dialog(p)).toContainText('移动 3 份文件')
  await expect(dialog(p)).toContainText('学习/本周网络课/复习索引.md')
  await button(p, '取消').click()
  await expect(dialog(p)).toBeHidden()
  expect(await manifest(p)).toEqual(before)
  await button(p, '新建会话').click()
  await input.fill('学习/本周网络课')
  await input.press('Enter')
  await expect(p.locator('.conversation')).toContainText('当前使用离线规则')
  await expect(dialog(p)).toBeHidden()
})

test('T02 T05 文件窗口新建目录、重命名、移动与逆序撤销，已打开的标签同步变化', async ({ page: p }) => {
  await start(p)
  const before = await manifest(p)
  const click = async (name: string) => button(p, name).click()
  const apply = async (field: string, value: string) => {
    await p.getByRole('dialog').getByLabel(field, { exact: true }).fill(value)
    await click('预览改动')
    await expect(dialog(p)).toBeVisible()
    await click('确认执行')
    await expect(dialog(p)).toBeHidden()
  }
  await click('新建')
  await click('新建目录')
  await apply('目录名', '本周')
  await expect(p.getByLabel('选择 本周')).toBeVisible()
  await click('DNS.md')
  await expect(p.locator('.article')).toContainText('域名解析')
  await click('文件')
  const pick = async (name: string) => p.getByLabel('选择 ' + name, { exact: true }).check()
  await pick('DNS.md')
  await click('重命名')
  await apply('新名称', '域名服务.md')
  await expect(p.locator('.win-notes .tabs')).toContainText('域名服务.md')
  await click('网格视图')
  await pick('域名服务.md')
  await click('移动')
  await apply('目标目录', '收件箱/本周')
  await p.locator('.file-list').getByRole('button', { name: '本周', exact: true }).click()
  await expect(p.getByLabel('选择 域名服务.md')).toBeVisible()
  await click('笔记')
  await expect(p.locator('.win-notes .path')).toContainText('收件箱/本周/域名服务.md')
  await expect(p.locator('.article')).toContainText('DNS 域名解析')
  await click('文件')
  await click('上级目录')
  await click('列表视图')
  for (const title of ['移动 1 项', '重命名 DNS.md', '新建目录 · 本周']) {
    await click('任务中心')
    const row = p
      .locator('.task-item')
      .filter({ has: p.getByRole('heading', { name: title, exact: true }) })
    await row.getByRole('button', { name: '撤销本次操作' }).click()
    await click('确认撤销')
    await expect(row).toContainText('已撤销')
  }
  await expect(p.locator('.win-notes .path')).toContainText('收件箱/DNS.md')
  await expect(p.getByLabel('选择 DNS.md')).toBeVisible()
  await expect(p.getByLabel('选择 本周')).toHaveCount(0)
  const after = await manifest(p)
  expect(after.filter((f) => f.digest !== 'dir')).toEqual(before.filter((f) => f.digest !== 'dir'))
  expect(after.map((f) => f.path)).toEqual(before.map((f) => f.path))
})
