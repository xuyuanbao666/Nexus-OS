import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { Browser } from '../src/adapters/browser'
import { makeProposal, validate } from '../src/domain/protocol'
import { uid, validPath, relativeLink } from '../src/domain/files'
import { demo, offline } from '../src/domain/offline'
import { reviseIndex } from '../src/domain/notes'

const ctx = { folder: '收件箱', selected: [], maxBytes: 1024, signal: new AbortController().signal }
async function fixture() {
  const api = new Browser(uid())
  await api.start()
  const { proposal } = await offline(api, demo, ctx)
  const plan = await api.plan(proposal!)
  return { api, plan }
}
test('T04 另一组路径、文件名、数量及标题，只移动用户选择的文本', async () => {
  const api = new Browser(uid())
  await api.start()
  const paths = ['资料/设计 系统.md', '资料/调研.txt']
  const initial = await api.plan(
    makeProposal('添加其他测试样例', [
      { kind: 'mkdir', target: '资料' },
      { kind: 'create', target: paths[0], text: '# 界面设计\n重点：留白的价值' },
      { kind: 'create', target: paths[1], text: '访谈应避免诱导性问题' },
      { kind: 'create', target: '资料/其他.md', text: '不选' },
    ]),
  )
  await api.transition(initial, 'execute')
  const result = await offline(api, '把选中的笔记放到「课程/设计」并生成索引', {
    ...ctx,
    selected: paths,
  })
  const plan = await api.plan(result.proposal!)
  const reduced = await api.plan(await reviseIndex(api, plan.proposal, [paths[1]], 1024), plan)
  expect(reduced.proposal.steps.filter((s) => s.kind === 'move')).toHaveLength(1)
  await expect(api.transition(plan, 'execute')).rejects.toThrow('失效')
  const t = await api.plan(await reviseIndex(api, plan.proposal, paths, 1024), reduced)
  expect((await api.transition(t, 'execute')).status).toBe('done')
  const doc = await api.read('课程/设计/复习索引.md', 1024)
  expect(doc.text).toContain('留白的价值')
  expect(doc.text).toContain('访谈应避免')
  expect(doc.text).not.toContain('不选')
  expect(doc.text).toContain('%20')
  expect((await api.list('资料')).map((f) => f.path)).toEqual(['资料/其他.md'])
  expect((await api.transition(t, 'undo')).status).toBe('undone')
  expect(await api.list('资料')).toHaveLength(3)
})
test('T06 占用目标、伪造授权、双击确认', async () => {
  const { api, plan } = await fixture()
  await expect(api.transition({ ...plan, epoch: 'forged' }, 'execute')).rejects.toThrow('失效')
  const conflict = await api.plan(
    makeProposal('已有索引', [{ kind: 'create', target: '学习/计算机网络/复习索引.md', text: '保留' }]),
  )
  await api.transition(conflict, 'execute')
  const refused = await api.transition(plan, 'execute')
  expect(refused.status).toBe('failed')
  expect(refused.errorCode).toBe('OCCUPIED')
  expect(refused.error).toContain('复习索引.md')
  expect(await api.list('收件箱')).toHaveLength(4)
  await api.transition(conflict, 'undo')
  const next = await api.plan(plan.proposal, plan)
  const attempts = await Promise.allSettled([
    api.transition(next, 'execute'),
    api.transition(next, 'execute'),
  ])
  expect(attempts.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
})
test('T07 第二步完成后停止，已执行步骤倒序恢复', async () => {
  const { api, plan } = await fixture()
  api.onTask((t) => {
    if (t.status === 'running' && t.logs[1]?.completed) void api.stop(t.id)
  })
  const t = await api.transition(plan, 'execute')
  expect(t.status).toBe('cancelled')
  expect(t.logs.filter((l) => l.restored)).toHaveLength(2)
  expect(await api.list('收件箱')).toHaveLength(4)
  expect(await api.list('学习/计算机网络')).toEqual([])
})
test('T08 只接受工作区相对路径和已知操作', () => {
  for (const path of [
    '../a',
    'C:/temp',
    '//x',
    '/a',
    'dir/..',
    'a\\b',
    'a/./c',
    'NUL.txt',
    'a:b',
    'x/../foo',
  ])
    expect(() => validPath(path)).toThrow()
  expect(relativeLink('a.md', '%2e%2e/other.md')).toBeUndefined()
  expect(relativeLink('a/b.md', '../other.md')).toBe('other.md')
  expect(() => validate({ ...makeProposal('test', []), steps: [{ kind: 'unknown' }] })).toThrow()
  expect(() =>
    validate(
      makeProposal(
        'test',
        Array.from({ length: 51 }, (_, i) => ({ kind: 'mkdir', target: 'n' + i })),
      ),
    ),
  ).toThrow()
})
