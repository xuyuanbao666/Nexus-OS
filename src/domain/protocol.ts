import { WorkspaceError, code, type ErrorCode } from './errors'
import { z } from 'zod'
import { byteLength, parent, validPath } from './files'

export const tools = {
  'files.list': {
    permission: 'list',
    cancel: false,
    undo: false,
    limit: 2000,
    input: 'folder',
    output: 'DocumentRef[]',
  },
  'files.search': {
    permission: 'list',
    cancel: true,
    undo: false,
    limit: 50,
    input: 'query',
    output: 'DocumentRef[]',
  },
  'files.readText': {
    permission: 'read',
    cancel: true,
    undo: false,
    limit: 2097152,
    input: 'path',
    output: 'DocumentData',
  },
  'tasks.get': {
    permission: 'history',
    cancel: false,
    undo: false,
    limit: 100,
    input: 'id',
    output: 'Task',
  },
  'apps.open': {
    permission: 'ui',
    cancel: false,
    undo: false,
    limit: 1,
    input: 'appId',
    output: 'window',
  },
  'editor.openDocument': {
    permission: 'ui',
    cancel: false,
    undo: false,
    limit: 1,
    input: 'path',
    output: 'tab',
  },
  'files.createDirectory': {
    permission: 'write',
    cancel: true,
    undo: true,
    limit: 50,
    input: 'target',
    output: 'DocumentRef',
  },
  'files.move': {
    permission: 'write',
    cancel: true,
    undo: true,
    limit: 50,
    input: 'sources,destination',
    output: 'DocumentRef[]',
  },
  'files.createText': {
    permission: 'write',
    cancel: true,
    undo: true,
    limit: 2097152,
    input: 'path,text',
    output: 'DocumentRef',
  },
  'notes.createIndex': {
    permission: 'write',
    cancel: true,
    undo: true,
    limit: 50,
    input: 'inputs,output',
    output: 'DocumentRef',
  },
} as const

const str = z.string().min(1)
export const operation = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('move'), source: str, version: str, target: str }),
  z.strictObject({ kind: z.literal('create'), target: str, text: z.string() }),
  z.strictObject({ kind: z.literal('mkdir'), target: str }),
])
export const roleSummary = z.strictObject({
  role: str,
  summary: str,
  status: z.enum(['done', 'running', 'failed', 'cancelled', 'pending']),
})
export const proposal = z.strictObject({
  schemaVersion: z.literal(1),
  goal: str.max(4096),
  category: z.enum(['archive', 'files', 'index', 'quiz', 'workflow', 'code']),
  steps: z.array(operation).min(1).max(50, '最多允许 50 个变更，请缩小范围'),
  guards: z.array(z.strictObject({ path: str, version: str })).max(50),
  skipped: z.array(str).max(2000),
  roles: z.array(roleSummary).max(16),
})
export type Operation = z.infer<typeof operation>
export type Proposal = z.infer<typeof proposal>
export type RoleSummary = z.infer<typeof roleSummary>
export const statusLabels = {
  pending: '待确认',
  queued: '排队',
  running: '执行中',
  done: '已完成',
  cancelled: '已取消',
  failed: '失败',
  recovery: '待恢复',
  undone: '已撤销',
  undoing: '撤销中',
}
export type Status = keyof typeof statusLabels
export type Ticket = { id: string; version: number; workspace: string; epoch: string }
export type OperationLog = {
  index: number
  started: number
  completed?: number
  after?: string
  restored?: number
  error?: string
}
export type Task = Ticket & {
  proposal: Proposal
  status: Status
  created: number
  updated: number
  logs: OperationLog[]
  errorCode?: ErrorCode
  error?: string
}
// Rust Option values arrive as null. Browser rows omit those fields.
const optTime = z
  .number()
  .int()
  .nonnegative()
  .nullish()
  .transform((v) => v ?? undefined)
const optText = z
  .string()
  .nullish()
  .transform((v) => v ?? undefined)
const taskPayload = z
  .strictObject({
    id: str,
    epoch: str,
    workspace: str,
    version: z.int().positive(),
    proposal,
    status: z.enum(Object.keys(statusLabels) as [Status, ...Status[]]),
    created: z.int().nonnegative(),
    updated: z.int().nonnegative(),
    logs: z
      .array(
        z.strictObject({
          index: z.int().nonnegative(),
          started: z.int().nonnegative(),
          completed: optTime,
          restored: optTime,
          after: optText,
          error: optText,
        }),
      )
      .max(50),
    error: optText,
    errorCode: code.optional(),
  })
  .refine((t) =>
    t.logs.every(
      (log, i) =>
        log.index === i &&
        i < t.proposal.steps.length &&
        (!log.completed || !!log.after) &&
        (!log.restored || !!log.completed),
    ),
  )
export function readTask(value: unknown): Task {
  const result = taskPayload.safeParse(value)
  if (!result.success) throw new WorkspaceError('IO', '任务数据或日志格式无效，已拒绝载入')
  return result.data
}
export type Command = 'execute' | 'cancel' | 'undo' | 'recover'
export function makeProposal(
  goal: string,
  steps: Operation[],
  category: Proposal['category'] = 'files',
): Proposal {
  return { schemaVersion: 1, goal, category, steps, guards: [], skipped: [], roles: [] }
}
export function ticket({ id, version, workspace, epoch }: Ticket): Ticket {
  return { id, version, workspace, epoch }
}
export function validate(p: unknown) {
  const input = proposal.parse(p)
  const targets = new Set<string>(),
    sources = new Set<string>(),
    dirs = new Set<string>()
  let bytes = 0
  for (const op of input.steps) {
    validPath(op.target)
    const target = op.target.toLowerCase()
    if (targets.has(target) || sources.has(target)) throw Error('重复或冲突的目标：' + op.target)
    if (targets.has(parent(target)) && !dirs.has(parent(target))) throw Error('无效父目录：' + op.target)
    if (op.kind === 'move') {
      validPath(op.source)
      const source = op.source.toLowerCase()
      if (
        sources.has(source) ||
        targets.has(source) ||
        target === source ||
        target.startsWith(source + '/')
      )
        throw Error('移动路径冲突：' + op.source)
      sources.add(source)
    } else if (op.kind === 'mkdir') dirs.add(target)
    else bytes += byteLength(op.text)
    targets.add(target)
  }
  if (bytes > tools['files.createText'].limit) throw Error('单次生成内容不能超过 2 MiB')
  for (const path of [...sources, ...targets])
    for (const s of sources) if (path.startsWith(s + '/')) throw Error('不能同时移动父目录和子项')
  for (const guard of input.guards) validPath(guard.path)
  for (const path of input.skipped) validPath(path)
  return input
}
export function checkTicket(
  task: Task | undefined,
  key: Ticket,
  ws: { id: string; epoch: string },
): asserts task is Task {
  if (
    !task ||
    task.id !== key.id ||
    key.workspace !== ws.id ||
    task.workspace !== ws.id ||
    task.epoch !== ws.epoch ||
    key.epoch !== ws.epoch ||
    task.version !== key.version
  )
    throw new WorkspaceError('STALE_TICKET', '确认已失效，请重新生成预览')
}
