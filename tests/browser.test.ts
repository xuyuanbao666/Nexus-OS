import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { Browser } from '../src/adapters/browser'
import { makeProposal } from '../src/domain/protocol'
import { uid } from '../src/domain/files'

test('T02/T10 沙盒元数据、中文读写和重启后不补样例', async () => {
  const name = uid(),
    api = new Browser(name)
  const ws = await api.start()
  expect((await api.list('收件箱')).every((f) => !('text' in f))).toBe(true)
  expect(await api.list('学习/计算机网络')).toHaveLength(0)
  const old = await api.read('收件箱/TCP.md', 1000)
  await api.save(old.path, '# 新的笔记', old.version)
  await expect(api.save(old.path, '我的过期草稿', old.version)).rejects.toThrow('已变化')
  const f = await api.read(old.path, 1000)
  const target = '收件箱/中文.md'
  const plan = await api.plan(
    makeProposal('重命名', [{ kind: 'move', source: old.path, version: f.version, target }]),
  )
  await api.transition(plan, 'execute')
  const second = new Browser(name)
  expect(await second.start()).toEqual(ws)
  await expect(second.read(old.path, 1000)).rejects.toThrow()
  expect((await second.read(target, 1000)).text).toBe('# 新的笔记')
  expect((await second.reset()).epoch).not.toBe(ws.epoch)
  await expect(api.put('desktop', {})).rejects.toThrow('已重置')
  expect((await second.read(old.path, 1000)).text).toBe(old.text)
})
