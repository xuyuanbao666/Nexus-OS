import 'fake-indexeddb/auto'
import { test, expect, vi } from 'vitest'
import { Browser } from '../src/adapters/browser'
import { uid } from '../src/domain/files'
import { defaultLimits, quiz, verifyPairs } from '../src/domain/quiz'
import { template, validateWorkflow, trial } from '../src/domain/workflow'
import { relevantMemories } from '../src/domain/memory'
const selected = ['收件箱/TCP.md', '收件箱/DNS.md', '收件箱/DHCP.md']
const input = () => ({
  paths: selected,
  count: 5,
  dest: '学习',
  limit: 1024,
  limits: defaultLimits,
  goal: '自测',
  signal: new AbortController().signal,
})
test('T12 A 偏好限于工作区、可停用、可删除', () => {
  const m = {
    workspace: 'A',
    source: '助手',
    content: '每条知识点附自测题',
    id: uid(),
    enabled: true,
    updated: Date.now(),
  }
  expect(relevantMemories([m], 'A')).toHaveLength(1)
  expect(relevantMemories([m], 'B')).toHaveLength(0)
  expect(relevantMemories([{ ...m, enabled: false }], 'A')).toHaveLength(0)
  expect(relevantMemories([], 'A')).toHaveLength(0)
})
test('T12 B 真实来源、题号、数量与确认后生成', async () => {
  const db = new Browser(uid())
  await db.start()
  const p = await quiz(db, input(), () => {})
  expect(p.roles.map((r) => r.role)).toEqual(['规划者', '资料员', '撰写者', '校对者'])
  expect(p.roles.every((r) => r.status === 'done')).toBe(true)
  expect(p.steps).toHaveLength(2)
  expect(await db.list('学习')).toHaveLength(1)
  const t = await db.plan(p)
  expect((await db.transition(t, 'execute')).status).toBe('done')
  for (const path of ['学习/自测题.md', '学习/答案与来源.md']) {
    const file = await db.read(path, 4096)
    expect(file.text.match(/^\d+\./gm)).toEqual(['1.', '2.', '3.', '4.', '5.'])
    if (path.includes('答案')) expect(file.text.match(/来源：/g)).toHaveLength(5)
  }
  expect(() =>
    verifyPairs([{ number: 1, question: 'q', answer: 'a', source: 'x' }], 1, selected),
  ).toThrow('来源')
  await expect(quiz(db, { ...input(), paths: ['缺失.md'] }, () => {})).rejects.toThrow('缺失')
  await expect(
    quiz(db, { ...input(), limits: { ...defaultLimits, calls: 1 } }, () => {}),
  ).rejects.toThrow('上限')
})
test('T12 B 暂停读取后停止角色任务，控制并发', async () => {
  const db = new Browser(uid())
  await db.start()
  const ctrl = new AbortController()
  const read = vi.spyOn(db, 'read').mockImplementation(() => new Promise(() => {}))
  const result = quiz(
    db,
    { ...input(), limits: { ...defaultLimits, concurrency: 2 }, signal: ctrl.signal },
    () => {},
  )
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  ctrl.abort()
  await expect(result).rejects.toThrow()
  expect(await db.tasks()).toHaveLength(0)
})
test('T12 C 循环、类型、缺失输入阻断，试运行无计划，可重新执行', async () => {
  const f = template()
  const n = f.nodes
  expect(() => validateWorkflow({ ...f, edges: [...f.edges, { from: n[6].id, to: n[0].id }] })).toThrow(
    '循环',
  )
  expect(() => validateWorkflow({ ...f, edges: f.edges.slice(1) })).toThrow('缺少输入')
  expect(() => validateWorkflow({ ...f, edges: [{ from: n[0].id, to: n[4].id }] })).toThrow('类型')
  const name = uid(),
    db = new Browser(name)
  await db.start()
  const first = await trial(db, f, [], 1024)
  expect(first.guards).toHaveLength(3)
  expect(await db.tasks()).toHaveLength(0)
  expect(await db.list('学习')).toHaveLength(1)
  const t = await db.plan(first)
  await db.transition(t, 'execute')
  await expect(trial(db, f, [], 1024)).rejects.toThrow('已存在')
  await db.transition(t, 'undo')
  await db.put('workflows', [f])
  const next = new Browser(name)
  await next.start()
  const [restored] = (await next.get<(typeof f)[]>('workflows'))!
  expect((await trial(next, restored, [], 1024)).steps).toEqual(first.steps)
})

test('T12 C 拒绝空编号、悬空连线、重复节点和超过角色日志容量的工作流', () => {
  const flow = template()
  const nodes = flow.nodes
  expect(() =>
    validateWorkflow({ ...flow, nodes: [{ ...nodes[0], id: '' }, ...nodes.slice(1)] }),
  ).toThrow('格式无效')
  expect(() => validateWorkflow({ ...flow, edges: [{ from: nodes[0].id, to: '已删除' }] })).toThrow(
    '节点不存在',
  )
  expect(() => validateWorkflow({ ...flow, nodes: [...nodes, nodes[0]] })).toThrow('编号重复')
  expect(() =>
    validateWorkflow({ ...flow, nodes: Array.from({ length: 17 }, () => ({ ...nodes[0], id: uid() })) }),
  ).toThrow('格式无效')
})
