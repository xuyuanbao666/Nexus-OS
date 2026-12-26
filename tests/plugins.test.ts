import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { Browser } from '../src/adapters/browser'
import { parseManifest, catalog, documentCounts, allowed } from '../src/domain/plugins'
import { uid } from '../src/domain/files'
test('T12 E 拒绝未知能力、已知但未授权能力和脚本', () => {
  expect(() => parseManifest({ ...catalog[0], permissions: ['writeEverything'] })).toThrow('未知权限')
  expect(() => parseManifest({ ...catalog[0], permissions: ['readSelected'] })).toThrow('超出')
  expect(() => parseManifest({ ...catalog[0], url: 'https://example.invalid' })).toThrow('清单')
  expect(() => allowed({ focus: 'enabled' }, 'focus', 'files.readText')).toThrow('没有此权限')
  expect(() => allowed({ focus: 'disabled' }, 'focus', 'timer.countdown')).toThrow('停用')
})
test('T12 E 禁用后阻止实际读取调用，文档不变', async () => {
  const api = new Browser(uid())
  await api.start()
  const read = vi.spyOn(api, 'read')
  const paths = ['收件箱/DNS.md']
  const initial = await api.list('收件箱')
  await expect(documentCounts(api, () => ({ stats: 'disabled' }), paths, 2000)).rejects.toThrow('停用')
  expect(read).not.toHaveBeenCalled()
  const result = await documentCounts(api, () => ({ stats: 'enabled' }), paths, 2000)
  expect(result[0].chars).toBeGreaterThan(0)
  expect(read).toHaveBeenCalledTimes(1)
  expect(await api.list('收件箱')).toEqual(initial)
})
