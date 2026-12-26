import { create } from 'zustand'
import { api } from '../adapters'
import { WorkspaceError } from '../domain/errors'
import { reviseIndex, noteDestination } from '../domain/notes'
import { basename, errorText, parent, join, validPath } from '../domain/files'
import { type Proposal, type Task, type Command, ticket, type Operation } from '../domain/protocol'
import { desk, navigate, notify, openDoc, patch, openApp, maxBytes, promptUser } from './store'
interface State {
  tasks: Task[]
  reviewId?: string
  busy: boolean
  problem: string
}
export const useTasks = create<State>(() => ({ tasks: [], busy: false, problem: '' }))
export const updateTasks = useTasks.setState
export function receive(t: Task) {
  updateTasks(({ tasks }) => ({ tasks: [t, ...tasks.filter((task) => task.id !== t.id)] }))
}
export async function initTasks() {
  api.onTask(receive)
  updateTasks({ tasks: await api.tasks() })
}
export function review(t: Task) {
  receive(t)
  updateTasks({ reviewId: t.id, problem: '' })
}
export async function propose(p: Proposal, replace?: Task) {
  let candidate = p
  for (;;) {
    try {
      const t = await api.plan(candidate, replace && ticket(replace))
      review(t)
      return t
    } catch (e) {
      if (replace || !(e instanceof WorkspaceError) || e.code !== 'OCCUPIED' || !e.path) throw e
      const target = e.path
      const index =
        ['archive', 'index'].includes(candidate.category) && noteDestination(candidate).output === target
      if (!index && !['files', 'code'].includes(candidate.category)) throw e
      const name = await promptUser({
        title: '目标已存在',
        description: target + ' 已被占用，原文件会保留。请更改新项目的名称，或取消本次操作。',
        field: index ? '索引文件名' : '新名称',
        initial: basename(target),
        confirm: '重新生成预览',
      })
      if (!name) throw Error('已取消，没有写入文件。')
      if (
        name.includes('/') ||
        (index && !/\.md$/i.test(name)) ||
        (candidate.category === 'code' && !/\.js$/i.test(name))
      )
        throw Error('请保留文件扩展名并输入有效名称')
      const next = validPath(join(parent(target), name))
      candidate = index
        ? await reviseIndex(
            api,
            candidate,
            candidate.guards.map((g) => g.path),
            maxBytes(),
            next,
          )
        : {
            ...candidate,
            steps: candidate.steps.map((op) => (op.target === target ? { ...op, target: next } : op)),
          }
    }
  }
}
function moved(path: string, ops: Operation[], undo: boolean) {
  for (const op of ops)
    if (op.kind === 'move') {
      const from = undo ? op.target : op.source,
        to = undo ? op.source : op.target
      if (path === from || path.startsWith(from + '/')) return to + path.slice(from.length)
    }
  return path
}
async function syncFiles(t: Task) {
  const { steps, category } = t.proposal,
    undo = t.status === 'undone'
  const { tabs, stars, recent, folder, activeDoc } = desk()
  const removed = steps.filter((o) => undo && o.kind === 'create').map((o) => o.target)
  const migrate = (p: string) => moved(p, steps, undo)
  const remap = (paths: string[]) => paths.filter((p) => !removed.includes(p)).map(migrate)
  const next = tabs
    .filter((tab) => !removed.includes(tab.path))
    .map((tab) => ({ ...tab, path: migrate(tab.path) }))
  const active = removed.includes(activeDoc) ? (next.at(-1)?.path ?? '') : migrate(activeDoc)
  patch({
    tabs: next,
    activeDoc: active,
    opened: next.map((tab) => tab.path),
    stars: remap(stars),
    recent: remap(recent),
    contextualText: '',
  })
  const generated = steps.find((o) => o.kind === 'create')
  const target = undo ? steps.find((o) => o.kind === 'move')?.source : generated?.target
  const dest = target ? parent(target) : migrate(folder)
  try {
    await navigate(dest)
  } catch {
    await navigate('')
  }
  if (!undo && generated) {
    await openDoc(generated.target, category !== 'files' || !!generated.text)
  } else if (undo) {
    openApp('files')
  }
}
export async function runTask(t: Task, command: Command) {
  if (useTasks.getState().busy) return
  updateTasks({ busy: true, problem: '' })
  try {
    const dirty = desk().tabs.find(
      (tab) =>
        tab.value !== tab.saved &&
        ((command === 'execute' && t.proposal.guards.some((g) => g.path === tab.path)) ||
          t.proposal.steps.some(
            (op) =>
              tab.path === op.target ||
              (op.kind === 'move' &&
                (tab.path === op.source ||
                  tab.path.startsWith(op.source + '/') ||
                  tab.path.startsWith(op.target + '/'))),
          )),
    )
    if (dirty && command !== 'cancel') throw Error('请先保存或放弃 ' + basename(dirty.path) + ' 的草稿')
    const result = await api.transition(ticket(t), command)
    receive(result)
    if (result.error && result.status !== 'cancelled') {
      updateTasks({ problem: result.error, reviewId: result.id })
      return result
    }
    updateTasks({ reviewId: undefined })
    if (['done', 'undone'].includes(result.status)) {
      try {
        await syncFiles(result)
      } catch (e) {
        notify('文件已变更，刷新失败：' + errorText(e))
        return result
      }
      const message = result.proposal.roles.find((r) => r.role === '通知')?.summary
      notify(
        result.status === 'undone'
          ? '已完全撤销 · ' + result.proposal.goal
          : (message ?? '已完成 · ' + result.proposal.steps.length + ' 项变更'),
      )
    } else if (result.status === 'cancelled') notify(result.error || '已取消，没有写入文件')
    return result
  } catch (e) {
    updateTasks({ problem: errorText(e), reviewId: t.id })
  } finally {
    updateTasks({ busy: false })
  }
}
