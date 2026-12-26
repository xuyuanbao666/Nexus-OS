import { create } from 'zustand'
import { api, host } from '../adapters'
import { type Service, type Mode, type Prompt, disclose, interpret, labels } from '../domain/models'
import { type Reply } from '../domain/offline'
import { maxBytes, promptUser, notify } from './store'

type Config = {
  mode: Mode
  local: Service
  cloud: Service
  remember: boolean
  defaultDisclosure: boolean
}
const defaults: Config = {
  mode: 'offline',
  local: { kind: 'local', endpoint: 'http://127.0.0.1:11434', model: '', timeout: 60 },
  cloud: { kind: 'cloud', endpoint: '', model: '', timeout: 60 },
  remember: false,
  defaultDisclosure: false,
}
export const useModels = create<Config>(() => defaults)
export const models = useModels.getState
export async function initModels() {
  const saved = await api.get<Config>('models')
  if (host && saved) useModels.setState(saved)
}
export function configure(change: Partial<Config>) {
  const c = { ...models(), ...change }
  useModels.setState(c)
  void api.put('models', c).catch(() => notify('无法保存模型设置'))
}
export function checkService(s: Service) {
  let url: URL
  try {
    url = new URL(s.endpoint)
  } catch {
    throw Error('请填写完整的模型服务地址')
  }
  if (url.username || url.password || url.search || url.hash) throw Error('地址不能包含凭据、查询或片段')
  const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
  if (s.kind === 'cloud' && (url.protocol !== 'https:' || loopback))
    throw Error('云端服务必须使用 HTTPS 地址')
  if (s.kind === 'local' && (!loopback || !['http:', 'https:'].includes(url.protocol)))
    throw Error('本地模型只支持本机回环地址')
  if (!Number.isInteger(s.timeout) || s.timeout < 1 || s.timeout > 180) throw Error('超时应为 1–180 秒')
}
export async function online(
  q: string,
  paths: string[],
  selection: string,
  signal: AbortSignal,
  onData: (chunk: string) => void,
  purpose?: Prompt['purpose'],
): Promise<Reply> {
  const cfg = models(),
    mode = cfg.mode
  if (!host || mode === 'offline') throw Error('请在原生端设置在线模型')
  const service = cfg[mode]
  checkService(service)
  if (!service.model) throw Error('请在设置中选择模型')
  const kind = purpose ?? (/归档|移动|移到|整理|索引|移入/.test(q) ? 'plan' : 'chat')
  let access: 'none' | 'text' | 'names' = 'none'
  if (paths.length) {
    const choices = [
      '仅发送问题',
      '问题与文件名、相对路径',
      selection ? '问题、路径与选区文本' : '问题、路径与所选文件正文',
    ]
    const chosen = await promptUser({
      title: '允许发送哪些资料？',
      description:
        labels[mode] +
        ' · ' +
        service.endpoint +
        ' · ' +
        service.model +
        '\n本次涉及 ' +
        paths.length +
        ' 个项目：\n' +
        paths.join('\n') +
        '\n仅适用于此次请求。发送许可不会确认文件改动。',
      field: '发送范围',
      choices,
      initial: choices[cfg.defaultDisclosure ? 1 : 0],
      confirm: '同意并发送',
    })
    if (!chosen) throw Error('已取消发送，未连接模型')
    access = chosen === choices[2] ? 'text' : chosen === choices[1] ? 'names' : 'none'
  }
  const files = await disclose(api, paths, selection, access, maxBytes())
  signal.throwIfAborted()
  let text = ''
  await host.stream(service, cfg.remember, { purpose: kind, question: q, files }, signal, (chunk) => {
    text += chunk
    if (kind !== 'plan') onData(text)
  })
  signal.throwIfAborted()
  return kind === 'plan'
    ? interpret(
        api,
        text,
        files.map((f) => f.path),
        maxBytes(),
      )
    : { text }
}
