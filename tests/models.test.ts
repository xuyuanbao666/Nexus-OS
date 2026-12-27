import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { interpret, disclose } from '../src/domain/models'
import { Browser } from '../src/adapters/browser'
import { uid } from '../src/domain/files'

test('T09 仅问题、路径、选区与正文分别授权', async () => {
  const db = new Browser(uid())
  await db.start()
  const read = vi.spyOn(db, 'read')
  const paths = ['收件箱/TCP.md']
  expect(await disclose(db, paths, '', 'none', 1024)).toEqual([])
  expect(await disclose(db, paths, '', 'names', 1024)).toEqual([{ path: paths[0] }])
  expect(await disclose(db, paths, '只发这一行', 'text', 1024)).toEqual([
    { path: paths[0], text: '只发这一行' },
  ])
  await expect(disclose(db, [...paths, '收件箱/DNS.md'], '过期选区', 'text', 1024)).rejects.toThrow(
    '过期',
  )
  expect(read).not.toHaveBeenCalled()
  const [full] = await disclose(db, paths, '', 'text', 1024)
  expect(full.text).toContain('三次握手')
})
test('T09 模型只能提出授权范围内的建议，预览不会落盘', async () => {
  const db = new Browser(uid())
  await db.start()
  const paths = ['收件箱/TCP.md']
  const move = { tool: 'files.move', args: { sources: paths, destination: '学习' } }
  const index = { tool: 'notes.createIndex', args: { inputs: ['学习/TCP.md'], output: '学习/笔记.md' } }
  const plan = (...actions: unknown[]) => JSON.stringify({ schemaVersion: 1, goal: '整理', actions })
  await expect(interpret(db, plan(move), paths, 1024, '生成索引，不要移动原文件')).rejects.toThrow(
    '冲突',
  )
  await expect(interpret(db, plan(move, index), paths, 1024, '移到学习，不要生成索引')).rejects.toThrow(
    '冲突',
  )
  expect(
    (await interpret(db, plan(move), paths, 1024, '移到学习，不要生成索引')).proposal?.steps,
  ).toHaveLength(1)
  for (const raw of [
    'invalid',
    plan({ tool: 'process.run', args: {} }),
    plan({ ...move, args: { ...move.args, sources: ['收件箱/DNS.md'] } }),
    plan(index, move),
    plan({ ...move, args: { ...move.args, destination: '../other' } }),
    plan(move, { ...index, args: { ...index.args, inputs: ['收件箱/TCP.md'] } }),
  ]) {
    await expect(interpret(db, raw, paths, 1024)).rejects.toThrow()
  }
  const answer = await interpret(db, plan(move, index), paths, 1024)
  const task = await db.plan(answer.proposal!)
  expect(task.proposal.steps).toHaveLength(2)
  expect(task.status).toBe('pending')
  expect(await db.list('收件箱')).toHaveLength(4)
  expect(await db.list('学习')).toHaveLength(1)
})
