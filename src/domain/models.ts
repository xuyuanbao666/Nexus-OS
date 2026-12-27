import { z } from 'zod'
import type { WorkspaceAPI } from '../adapters/api'
import { basename, byteLength, isNote, join, parent, validPath } from './files'
import { buildIndex, extract } from './notes'
import { noteActions, type Reply } from './offline'
export const labels = { offline: '离线规则', local: '本地模型', cloud: '云端模型' }
export type Mode = keyof typeof labels
export type Service = { kind: 'local' | 'cloud'; endpoint: string; model: string; timeout: number }
export type Exchange = { question: string; answer: string }
export function serviceId(service: Service) {
  return JSON.stringify([service.kind, service.endpoint, service.model])
}
export function purposeOf(question: string) {
  return /归档|移动|移到|整理|索引|移入/.test(question) ? 'plan' : 'chat'
}
type Entry = {
  role: string
  text: string
  service?: string
  failed?: boolean
  taskId?: string
  context?: string[]
}
// Never serialize an entire transcript. Only the immediately preceding plain
// exchange with this exact service is eligible for a one-time opt-in.
export function previousExchange(messages: Entry[], service: Service): Exchange | undefined {
  const q = messages.at(-2),
    a = messages.at(-1)
  if (
    q?.role !== 'user' ||
    a?.role !== 'assistant' ||
    a.service !== serviceId(service) ||
    q.context?.length ||
    a.taskId ||
    a.failed ||
    !a.text ||
    !q.text ||
    byteLength(q.text) + byteLength(a.text) > 8192
  )
    return
  return { question: q.text, answer: a.text }
}
export type Prompt = {
  previous?: Exchange
  purpose: 'chat' | 'plan' | 'code'
  question: string
  files: { path: string; text?: string }[]
}
export type Disclosure = 'none' | 'names' | 'text'
export async function disclose(
  api: WorkspaceAPI,
  paths: string[],
  selection: string,
  access: Disclosure,
  limit: number,
) {
  const files: Prompt['files'] = []
  if (access === 'none') return files
  if (selection && paths.length !== 1) throw Error('笔记选区已过期，请重新引用')
  if (paths.length > 50) throw Error('最多提供 50 份文件')
  let size = 0
  for (const path of paths) {
    validPath(path)
    if (access === 'names') {
      files.push({ path })
      continue
    }
    const text = selection && paths.length === 1 ? selection : (await api.read(path, limit)).text
    size += byteLength(text)
    if (size > 512 * 1024) throw Error('正文超过 512 KiB，请减少上下文')
    files.push({ path, text })
  }
  return files
}
const paths = z.array(z.string().min(1)).min(1).max(50)
const action = z.discriminatedUnion('tool', [
  z.strictObject({
    tool: z.literal('files.move'),
    args: z.strictObject({ sources: paths, destination: z.string().min(1) }),
  }),
  z.strictObject({
    tool: z.literal('notes.createIndex'),
    args: z.strictObject({ inputs: paths, output: z.string().min(1) }),
  }),
])
const response = z.union([
  z.strictObject({ clarify: z.string().min(1).max(1024) }),
  z.strictObject({
    schemaVersion: z.literal(1),
    goal: z.string().min(1).max(1024),
    actions: z.array(action).min(1).max(2),
  }),
])
export async function interpret(
  api: WorkspaceAPI,
  raw: string,
  allowed: string[],
  limit: number,
  question = '',
): Promise<Reply> {
  let data: unknown
  try {
    data = JSON.parse(raw.replace(/^\s*```(?:json)?\s*/, '').replace(/\s*```\s*$/, ''))
  } catch {
    throw Error('模型没有返回有效的 JSON 计划，未作任何更改')
  }
  const result = response.safeParse(data)
  if (!result.success) throw Error('计划包含未知工具、非法参数或不支持的版本，已拒绝')
  if ('clarify' in result.data) return { text: result.data.clarify }
  const { goal, actions } = result.data
  const move = actions.find((a) => a.tool === 'files.move')?.args
  const index = actions.find((a) => a.tool === 'notes.createIndex')?.args
  const constraints = noteActions(question)
  if (constraints.conflict || (move && constraints.forbidMove) || (index && constraints.forbidIndex))
    throw Error('模型建议与指定的操作范围冲突，未生成改动。请重新说明需要执行的操作。')
  if (actions.length !== Number(!!move) + Number(!!index) || (move && actions[0].tool !== 'files.move'))
    throw Error('计划步骤重复或顺序不正确')
  const selected = move?.sources ?? index!.inputs
  const dest = move ? validPath(move.destination) : parent(validPath(index!.output))
  if (
    new Set(selected).size !== selected.length ||
    selected.some((p) => !allowed.includes(p) || !isNote(p))
  )
    throw Error('模型引用了未授权或不支持的文档')
  if (index) {
    validPath(index.output)
    const projected = selected.map((p) => (move ? join(dest, basename(p)) : p))
    if (
      parent(index.output) !== dest ||
      !index.output.endsWith('.md') ||
      index.inputs.length !== projected.length ||
      !projected.every((path) => index.inputs.includes(path))
    )
      throw Error('索引路径与移动后的原文不一致')
  }
  const notes = []
  for (const path of selected) notes.push(extract(await api.read(path, limit)))
  const proposal = await buildIndex(api, {
    goal,
    notes,
    dest,
    index: !!index,
    move: !!move,
    skipped: allowed.filter((p) => !selected.includes(p)),
    output: index?.output,
  })
  return { text: '已核对模型建议与授权范围。请检查本地生成的预览。', proposal }
}
