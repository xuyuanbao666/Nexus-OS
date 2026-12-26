import { create } from 'zustand'
import { api } from '../adapters'
import { uid } from '../domain/files'
import { allowed, catalog, parseManifest, type InstallState, type PluginId } from '../domain/plugins'
interface Audit {
  at: number
  id: string
  message: string
  status: 'failed' | 'done'
}
type Plugins = { installed: InstallState; until: number; audit: Audit[] }
export const usePlugins = create<Plugins>(() => ({ installed: {}, until: 0, audit: [] }))
export const plugins = usePlugins.getState
let alarm: ReturnType<typeof setTimeout> | undefined
export async function initPlugins(notify: (msg: string) => void) {
  const persisted = await api.get<Plugins>('plugins')
  if (persisted) usePlugins.setState(persisted)
  function schedule(until: number) {
    clearTimeout(alarm)
    if (!until) return
    alarm = setTimeout(
      () => {
        if (plugins().installed.focus !== 'enabled') return
        usePlugins.setState({ until: 0 })
        audit('专注计时结束')
        notify('专注时间结束，休息一下吧')
      },
      Math.max(0, until - Date.now()),
    )
  }
  schedule(plugins().until)
  usePlugins.subscribe((next, old) => {
    if (next.until !== old.until) schedule(next.until)
    void api.put('plugins', next).catch(() => notify('插件状态存储失败'))
  })
}
export function audit(message: string, status: 'failed' | 'done' = 'done') {
  const entry = { at: Date.now(), id: uid(), message, status }
  usePlugins.setState({ audit: [entry, ...plugins().audit].slice(0, 100) })
}
export function setPlugin(id: PluginId, action: '安装' | '启用' | '停用' | '卸载') {
  const manifest = parseManifest(catalog.find((item) => item.id === id))
  const installed = { ...plugins().installed }
  if (action !== '安装' && !installed[id]) throw Error('应用尚未安装')
  if (action === '卸载') delete installed[id]
  else installed[id] = action === '停用' ? 'disabled' : 'enabled'
  usePlugins.setState({ installed, until: installed.focus === 'enabled' ? plugins().until : 0 })
  audit(action + ' · ' + manifest.name + ' ' + manifest.version)
}
export function setTimer(seconds: number) {
  allowed(plugins().installed, 'focus', 'timer.countdown')
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 7200) throw Error('计时范围为 1–7200 秒')
  usePlugins.setState({ until: seconds ? Date.now() + seconds * 1000 : 0 })
  audit(seconds ? '开始专注 · ' + seconds + ' 秒' : '停止专注计时')
}
