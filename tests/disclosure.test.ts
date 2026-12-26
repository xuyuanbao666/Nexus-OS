import { expect, test, vi, beforeEach } from 'vitest'
import { previousExchange, serviceId, type Service, type Prompt } from '../src/domain/models'
import { online, useModels } from '../src/shell/models'
const remote = vi.hoisted(() => ({ stream: vi.fn(), read: vi.fn(), permission: vi.fn() }))
vi.mock('../src/adapters', () => ({ api: { read: remote.read }, host: { stream: remote.stream } }))
vi.mock('../src/shell/store', () => ({
  promptUser: remote.permission,
  maxBytes: () => 2048,
  notify: vi.fn(),
}))
const service: Service = {
  kind: 'cloud',
  endpoint: 'https://example.invalid/v1',
  model: 'test-model',
  timeout: 5,
}
const previous = { question: 'DNS 是什么？', answer: '域名系统' }
const selected = ['收件箱/选中.md']
beforeEach(() => {
  vi.resetAllMocks()
  useModels.setState({ mode: 'cloud', cloud: service, defaultDisclosure: false })
  remote.read.mockResolvedValue({ text: '尚未授权的正文' })
  remote.stream.mockImplementation((_service, _remember, _prompt, _signal, send) => send('收到'))
})
function ask() {
  return online('再举例', selected, '', new AbortController().signal, () => {}, undefined, previous)
}
test('T09 只允许同一服务的上轮纯文本问答，失败、换模型或包含文件不引用', () => {
  const q = { role: 'user', text: previous.question }
  const a = { role: 'assistant', text: previous.answer, service: serviceId(service) }
  expect(previousExchange([q, a], service)).toEqual(previous)
  expect(previousExchange([q, a], { ...service, model: 'changed' })).toBeUndefined()
  expect(previousExchange([q, a], { ...service, endpoint: 'https://other.invalid' })).toBeUndefined()
  for (const answer of [
    { ...a, failed: true },
    { ...a, taskId: '归档' },
    { ...a, text: '大'.repeat(4096) },
  ]) {
    expect(previousExchange([q, answer], service)).toBeUndefined()
  }
  expect(previousExchange([{ ...q, context: selected }, a], service)).toBeUndefined()
  expect(previousExchange([q], service)).toBeUndefined()
})
test('T09 选择仅提问时去掉上轮问答和文件字段，拒绝发送时不发起模型请求', async () => {
  remote.permission.mockResolvedValueOnce(null)
  await expect(ask()).rejects.toThrow('已取消发送')
  expect(remote.stream).not.toHaveBeenCalled()
  remote.permission.mockResolvedValueOnce('仅发送问题')
  expect((await ask()).disclosure).toBe('仅发送问题')
  const prompt: Prompt = remote.stream.mock.calls[0][2]
  expect(JSON.parse(JSON.stringify(prompt))).toEqual({ question: '再举例', purpose: 'chat', files: [] })
  expect(remote.read).not.toHaveBeenCalled()
})
test('T09 引用上轮问答与允许发送路径都不读取正文', async () => {
  remote.permission.mockResolvedValueOnce('问题与文件名、相对路径与上轮问答')
  await ask()
  const request = remote.permission.mock.calls[0][0]
  for (const part of [service.endpoint, service.model, ...selected, previous.question, previous.answer])
    expect(request.description).toContain(part)
  const prompt: Prompt = remote.stream.mock.calls[0][2]
  expect(prompt.previous).toEqual(previous)
  expect(prompt.files).toEqual([{ path: selected[0] }])
  expect(remote.read).not.toHaveBeenCalled()
})
