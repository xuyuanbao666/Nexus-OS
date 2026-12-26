import { preferences, setPreferences, relevantMemories } from './preferences'
import { prepareQuiz } from './jobs'
import { destination, readCount, type Reply, type FolderQuestion } from '../domain/offline'
import { models, online } from './models'
import { labels, serviceId, previousExchange, purposeOf } from '../domain/models'
import { create } from 'zustand'
import { api } from '../adapters'
import { uid, errorText } from '../domain/files'
import { offline } from '../domain/offline'
import { desk, patch, openDoc, maxBytes, notify } from './store'
import { propose } from './taskStore'

export interface Message {
  id: string
  role: 'user' | 'assistant'
  text: string
  at: number
  taskId?: string
  files?: string[]
  tasks?: boolean
  failed?: boolean
  context?: string[]
  mode?: string
  service?: string
  disclosure?: string
  askFolder?: FolderQuestion
  memories?: string[]
}
export interface Conversation {
  id: string
  title: string
  messages: Message[]
}
type History = { threads: Conversation[]; current: string }
type Chat = History & { quoteId?: string; running?: AbortController; progress: string; stream: string }
const blank = (): Conversation => ({ id: uid(), title: '新会话', messages: [] })
export const useChat = create<Chat>(() => ({ threads: [], current: '', progress: '', stream: '' }))
export const chat = useChat.getState
export const setChat = useChat.setState
export async function initChat() {
  const saved = await api.get<History>('chat')
  if (saved?.threads.length) setChat(saved)
  else newConversation()
  useChat.subscribe(({ threads, current }, prev) => {
    if (prev.threads !== threads || prev.current !== current)
      void api.put('chat', { threads, current }).catch(() => notify('会话存储失败'))
  })
}
export async function clearConversations() {
  if (chat().running) throw Error('请先停止生成')
  await api.put('chat', null)
  newConversation(true)
  notify('已清除当前工作区会话')
}
export function newConversation(clear = false) {
  const next = blank()
  setChat({ quoteId: undefined, current: next.id, threads: clear ? [next] : [next, ...chat().threads] })
  patch({ input: '', contextualText: '' })
}
function append(id: string, m: Message) {
  setChat({
    threads: chat().threads.map((c) =>
      c.id === id
        ? {
            ...c,
            title: c.messages.length ? c.title : m.text.slice(0, 28),
            messages: [...c.messages, m],
          }
        : c,
    ),
  })
}
export async function send() {
  const { input, folder, selected, contextualText } = desk()
  const q = input.trim(),
    { current } = chat()
  if (!q || chat().running || !current) return
  const config = models()
  const messages = chat().threads.find((c) => c.id === current)?.messages ?? []
  const service = config.mode === 'offline' ? undefined : config[config.mode]
  const previous =
    service && chat().quoteId && messages.at(-1)?.id === chat().quoteId && purposeOf(q) === 'chat'
      ? previousExchange(messages, service)
      : undefined
  const ctrl = new AbortController()
  setChat({ quoteId: undefined, running: ctrl, progress: '正在识别任务…', stream: '' })
  const user: Message = {
    id: uid(),
    role: 'user',
    text: q,
    at: Date.now(),
    context: contextualText ? ['笔记选区'] : selected,
  }
  append(current, user)
  patch({ input: '' })
  const reply: Message = {
    id: uid(),
    role: 'assistant',
    text: '',
    mode: labels[models().mode],
    at: Date.now(),
  }
  try {
    const { ignore, memories, limits } = preferences()
    const applicable = ignore ? [] : relevantMemories(memories, desk().workspace.id)
    setPreferences({ ignore: false })
    let result: Reply
    if (/自测题|练习题|测验题/.test(q) && !/索引/.test(q)) {
      const count = readCount(q.match(/(\d+|[零一二两三四五六七八九十]+)\s*道/)?.[1] ?? '5')
      reply.mode = '离线规则 · 四角色协作'
      const dest = destination(q) ?? folder
      result = await prepareQuiz(
        { goal: q, paths: selected, dest, count, limits, limit: maxBytes() },
        ctrl,
        (progress) => setChat({ progress }),
      )
    } else if (models().mode === 'offline') {
      result = await offline(api, q, {
        previous: messages.at(-1)?.askFolder,
        folder,
        selected,
        maxBytes: maxBytes(),
        signal: ctrl.signal,
        questions: applicable.length > 0 || /附.*自测/.test(q),
      })
      if (
        applicable.length &&
        result.proposal?.steps.some((o) => o.kind === 'create' && o.text.includes('自测：'))
      )
        reply.memories = applicable.map((m) => m.content)
    } else {
      result = await online(
        q,
        selected,
        contextualText,
        ctrl.signal,
        (stream) => setChat({ stream }),
        undefined,
        previous,
      )
      if (service && purposeOf(q) === 'chat') reply.service = serviceId(service)
      reply.disclosure = result.disclosure
    }
    ctrl.signal.throwIfAborted()
    reply.askFolder = result.askFolder
    reply.text = result.text
    reply.files = result.files
    reply.tasks = result.tasks
    reply.taskId = result.task?.id
    if (result.proposal) {
      setChat({ progress: '正在核对目标与文件版本…' })
      const t = await propose(result.proposal)
      reply.taskId = t.id
    }
    if (result.open) await openDoc(result.open)
  } catch (err) {
    reply.failed = true
    reply.text = ctrl.signal.aborted ? '生成已停止，没有确认任何写入。' : errorText(err)
    if (!desk().input) patch({ input })
  } finally {
    append(current, reply)
    setChat({ running: undefined, progress: '', stream: '' })
  }
}
