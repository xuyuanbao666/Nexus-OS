import { type Memory } from '../domain/memory'
export { relevantMemories } from '../domain/memory'
import { create } from 'zustand'
import { api } from '../adapters'
import { uid } from '../domain/files'
import { defaultLimits, type Limits } from '../domain/quiz'
import { desk, notify, promptUser } from './store'
interface Preferences {
  memories: Memory[]
  ignore: boolean
  limits: Limits
}
export const usePreferences = create<Preferences>(() => ({
  memories: [],
  ignore: false,
  limits: defaultLimits,
}))
export const preferences = usePreferences.getState
export const setPreferences = usePreferences.setState
export async function initPreferences() {
  const saved = await api.get<Pick<Preferences, 'memories' | 'limits'>>('preferences')
  if (saved) setPreferences(saved)
  usePreferences.subscribe(({ memories, limits }, prev) => {
    if (memories !== prev.memories || limits !== prev.limits)
      void api
        .put('preferences', { memories, limits })
        .catch(() => notify('偏好保存失败，请检查可用空间'))
  })
}
export async function remember(initial: string, source: string, existing?: Memory) {
  const content = (
    await promptUser({
      title: existing ? '编辑偏好' : '记住这条偏好',
      field: '偏好内容（不包含敏感信息）',
      description: '仅用于「' + desk().workspace.name + '」。离线索引支持为每条知识点附自测题。',
      initial,
      confirm: '保存偏好',
    })
  )?.trim()
  if (!content) return
  if (content.length > 180 || /api.?key|密码|密钥|令牌|password|bearer |sk-[\w-]{8,}/i.test(content))
    throw Error('仅接受 180 字以内的非敏感偏好')
  const memory = {
    id: existing?.id ?? uid(),
    content,
    source,
    workspace: desk().workspace.id,
    enabled: existing?.enabled ?? true,
    updated: Date.now(),
  }
  setPreferences({ memories: [memory, ...preferences().memories.filter((m) => m.id !== memory.id)] })
  notify('已保存工作区偏好')
}
