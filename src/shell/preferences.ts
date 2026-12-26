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
type Stored = Pick<Preferences, 'memories' | 'limits'>
export async function initPreferences() {
  const saved = await api.get<Stored>('preferences')
  if (saved) setPreferences(saved)
}

// Load the last committed value inside the queue. A rejected write cannot
// erase an earlier preference or let a subsequent edit resurrect a deletion.
let pending = Promise.resolve()
export function savePreferences(update: (current: Stored) => Partial<Stored>) {
  const job = pending.then(async () => {
    const { memories, limits } = preferences()
    const current = { memories, limits }
    const next = { ...current, ...update(current) }
    try {
      await api.put('preferences', next)
    } catch {
      throw Error('偏好保存失败，已保留原设置。请检查存储空间后重试。')
    }
    setPreferences(next)
  })
  pending = job.catch(() => {})
  return job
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
  await savePreferences(({ memories }) => ({
    memories: [memory, ...memories.filter((m) => m.id !== memory.id)],
  }))
  notify('已保存工作区偏好')
}
