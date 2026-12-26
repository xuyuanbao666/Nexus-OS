import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { openDB } from 'idb'
import { Browser } from '../src/adapters/browser'
import { uid } from '../src/domain/files'
import { makeProposal, readTask } from '../src/domain/protocol'
import { demo, offline } from '../src/domain/offline'

async function fixture() {
  const name = uid(),
    api = new Browser(name)
  await api.start()
  const result = await offline(api, demo, {
    folder: '收件箱',
    selected: [],
    maxBytes: 1024,
    signal: new AbortController().signal,
  })
  return { name, api, proposal: result.proposal!, db: await openDB(name) }
}

test('T05 不移除用户后来新建的同名空目录', async () => {
  const { api } = await fixture()
  const first = await api.plan(makeProposal('新建空目录', [{ kind: 'mkdir', target: '资料' }]))
  await api.transition(first, 'execute')
  const version = (await api.list('')).find((i) => i.path === '资料')!.version
  const second = await api.plan(
    makeProposal('移动旧目录', [
      { kind: 'move', source: '资料', version, target: '资料旧版' },
      { kind: 'mkdir', target: '其他目录' },
    ]),
  )
  await api.transition(second, 'execute')
  const third = await api.plan(makeProposal('新建另一目录', [{ kind: 'mkdir', target: '资料' }]))
  await api.transition(third, 'execute')
  const before = await api.list('')
  expect((await api.transition(first, 'undo')).error).toContain('资料')
  expect(await api.list('')).toEqual(before)
})

test('T07 只通过测试数据库注入第三步文件版本冲突，前两步回滚', async () => {
  const { api, proposal, db } = await fixture()
  const t = await api.plan(proposal)
  const third = t.proposal.steps[2]
  if (third.kind !== 'move') throw Error('没有第三步移动')
  const original = await db.get('nodes', third.source)
  let injected = false
  api.onTask((event) => {
    if (!injected && event.status === 'running' && event.logs[1]?.completed) {
      injected = true
      const tx = db.transaction(['bodies', 'nodes'], 'readwrite')
      void tx.objectStore('nodes').put({ ...original, version: uid() })
      void tx.objectStore('bodies').put('外部变动', third.source)
    }
  })
  const failed = await api.transition(t, 'execute')
  expect(injected).toBe(true)
  expect(failed.status).toBe('failed')
  expect(readTask(failed).errorCode).toBe('CHANGED')
  expect(() => readTask({ ...failed, logs: [{ index: 9, started: 1 }] })).toThrow('日志格式无效')
  expect(failed.logs.filter((l) => l.restored)).toHaveLength(2)
  expect(failed.logs[2]?.error).toContain(third.source)
  expect((await api.read(third.source, 1024)).text).toBe('外部变动')
  expect(await api.list('学习/计算机网络')).toHaveLength(0)
  db.close()
})

test('T07 模拟持久化两步后崩溃，重新打开时不重放且可显式恢复', async () => {
  const { api, name, proposal, db } = await fixture()
  const before = await api.list('收件箱')
  const two = await api.plan({ ...proposal, steps: proposal.steps.slice(0, 2) })
  const prefix = await api.transition(two, 'execute')
  // Persist the state that follows the second completed transaction of the four-step task.
  await db.put('tasks', { ...prefix, proposal, status: 'running' })
  db.close()
  const reopened = new Browser(name)
  await reopened.start()
  const [interrupted] = await reopened.tasks()
  expect(interrupted.status).toBe('recovery')
  expect(await reopened.list('学习/计算机网络')).toHaveLength(2)
  expect((await reopened.transition(interrupted, 'recover')).status).toBe('undone')
  expect(await reopened.list('收件箱')).toEqual(before)
  expect(await reopened.list('学习/计算机网络')).toEqual([])
})

test('T07 收到步骤开始事件后取消，当前步骤不落盘', async () => {
  const { api, proposal } = await fixture()
  const plan = await api.plan(proposal)
  api.onTask((t) => {
    if (t.status === 'running' && t.logs.length === 3 && !t.logs[2].completed) void api.stop(t.id)
  })
  const stopped = await api.transition(plan, 'execute')
  expect(stopped.status).toBe('cancelled')
  expect(stopped.logs.filter((l) => l.completed)).toHaveLength(2)
  expect(await api.list('收件箱')).toHaveLength(4)
})

test('T07 最后一步后外部更改结果，保留更改并明确进入恢复状态', async () => {
  const { api, db, proposal } = await fixture()
  const task = await api.plan(proposal)
  const path = '学习/计算机网络/复习索引.md'
  let injected = false
  api.onTask((t) => {
    if (!injected && t.status === 'running' && t.logs[3]?.completed) {
      injected = true
      const tx = db.transaction(['nodes', 'bodies'], 'readwrite')
      const nodes = tx.objectStore('nodes')
      void nodes.get(path).then((f) => nodes.put({ ...f, version: uid() }))
      void tx.objectStore('bodies').put('用户改动', path)
    }
  })
  const result = await api.transition(task, 'execute')
  expect(injected).toBe(true)
  expect(result.status).toBe('recovery')
  expect(result.error).toContain(path)
  expect((await api.read(path, 4096)).text).toBe('用户改动')
  expect((await api.transition(result, 'recover')).status).toBe('recovery')
  expect((await api.read(path, 4096)).text).toBe('用户改动')
  db.close()
})

test('T07 在最后一次进度通知中停止，未报告完成，全部补偿', async () => {
  const { api, db, proposal } = await fixture()
  const task = await api.plan(proposal)
  const before = await api.list('收件箱')
  api.onTask((t) => {
    if (t.status === 'running' && t.logs[3]?.completed) void api.stop(t.id)
  })
  const result = await api.transition(task, 'execute')
  expect(result.status).toBe('cancelled')
  expect(result.logs.filter((l) => l.restored)).toHaveLength(4)
  expect(await api.list('收件箱')).toEqual(before)
  expect(await api.list('学习/计算机网络')).toHaveLength(0)
  db.close()
})
