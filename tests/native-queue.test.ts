import { expect, test, vi } from 'vitest'
import { Native } from '../src/adapters/native'
import { invoke } from '@tauri-apps/api/core'
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }))

test('T02 原生 IPC 按输入顺序持久化，关闭或切换时不留下已删除的草稿', async () => {
  const bridge = vi.mocked(invoke).mockReset()
  const host = new Native()
  let finish!: () => void
  const stalled = new Promise<void>((resolve) => {
    finish = resolve
  })
  bridge.mockResolvedValue(undefined).mockReturnValueOnce(stalled)
  const key = 'draft:收件箱/中文.md'
  const one = host.put(key, '第一')
  const two = host.put(key, '第二')
  const cleared = host.put(key, null)
  const switchTab = host.select('别的工作区')
  await Promise.resolve()
  expect(bridge).toHaveBeenCalledTimes(1)
  finish()
  await Promise.all([one, two, cleared, switchTab])
  expect(bridge.mock.calls.map(([cmd, args]) => [cmd, (args as { value?: string }).value])).toEqual([
    ['put_state', '第一'],
    ['put_state', '第二'],
    ['put_state', null],
    ['switch_workspace', undefined],
  ])
})

test('T02 单次 IPC 写入拒绝会提示错误，队列继续处理后续保存与读取', async () => {
  const bridge = vi.mocked(invoke).mockReset()
  bridge
    .mockRejectedValueOnce({ code: 'IO', message: '存储空间不足' })
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce('新草稿')
  const host = new Native()
  const first = host.put('draft:笔记.md', '旧草稿')
  const second = host.put('draft:笔记.md', '新草稿')
  const read = host.get('draft:笔记.md')
  await expect(first).rejects.toThrow('存储空间不足')
  await second
  await expect(read).resolves.toBe('新草稿')
  expect(bridge.mock.calls.map(([cmd]) => cmd)).toEqual(['put_state', 'put_state', 'get_state'])
})
