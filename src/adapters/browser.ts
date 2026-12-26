import { WorkspaceError } from '../domain/errors'
import { openDB, type DBSchema, type IDBPTransaction } from 'idb'
import sample from '../../shared/sample.json'
import {
  parent,
  uid,
  validPath,
  byteLength,
  errorText,
  type Workspace,
  type DocumentRef,
} from '../domain/files'
import {
  checkTicket,
  readTask,
  validate,
  type Command,
  type Operation,
  type Proposal,
  type Task,
  type Ticket,
} from '../domain/protocol'
import type { WorkspaceAPI } from './api'

interface NodeEntry extends DocumentRef {
  folder: string
  // Birth ID survives changes to children and renames. Old rows fall back to the version.
  origin?: string
}
interface NexusDB extends DBSchema {
  nodes: { key: string; value: NodeEntry; indexes: { folder: string } }
  bodies: { key: string; value: string }
  state: { key: string; value: unknown }
  tasks: { key: string; value: Task }
}
type Tx = IDBPTransaction<NexusDB, ('state' | 'nodes' | 'tasks' | 'bodies')[], 'readwrite'>
function entry(path: string, text?: string): NodeEntry {
  const version = uid()
  return {
    ...(text === undefined ? { origin: version } : {}),
    path: validPath(path),
    folder: parent(path),
    kind: text === undefined ? 'dir' : 'file',
    size: byteLength(text ?? ''),
    modified: Date.now(),
    version,
  }
}
async function children(tx: Tx, path: string) {
  return tx.objectStore('nodes').index('folder').getAll(path)
}
async function move(tx: Tx, path: string, target: string) {
  const nodes = tx.objectStore('nodes'),
    bodies = tx.objectStore('bodies')
  validPath(target)
  const item = await nodes.get(path)
  if (!item || (await nodes.get(target))) throw Error('路径冲突：' + target)
  if (item.kind === 'dir') {
    for (const sub of await children(tx, path))
      await move(tx, sub.path, target + sub.path.slice(path.length))
  } else {
    const text = await bodies.get(path)
    if (text === undefined) throw Error('文档正文缺失：' + path)
    await bodies.add(text, target)
    await bodies.delete(path)
  }
  await nodes.add({ ...item, path: target, folder: parent(target) })
  await nodes.delete(path)
  return item.version
}
async function touchParents(tx: Tx, path: string) {
  const nodes = tx.objectStore('nodes')
  for (let p = parent(path); p; p = parent(p)) {
    const dir = await nodes.get(p)
    if (dir) await nodes.put({ ...dir, modified: Date.now(), version: uid() })
  }
}
async function preflight(tx: Tx, p: Pick<Proposal, 'steps' | 'guards'>) {
  const nodes = tx.objectStore('nodes'),
    dirs = new Set<string>()
  for (const { path, version } of p.guards)
    if ((await nodes.get(path))?.version !== version)
      throw new WorkspaceError('CHANGED', path + ' 已变化或被移动', path)
  for (const op of p.steps) {
    if (op.kind === 'move' && (await nodes.get(op.source))?.version !== op.version)
      throw new WorkspaceError('CHANGED', op.source + ' 已变化或被移动', op.source)
    if (await nodes.get(op.target))
      throw new WorkspaceError('OCCUPIED', op.target + ' 已存在，请改名或选择其他目录', op.target)
    const dir = parent(op.target)
    if (dir && !dirs.has(dir) && (await nodes.get(dir))?.kind !== 'dir')
      throw Error('目录不存在：' + dir)
    if (op.kind === 'mkdir') dirs.add(op.target)
  }
}
async function apply(tx: Tx, op: Operation) {
  await preflight(tx, { steps: [op], guards: [] })
  if (op.kind === 'move') {
    const version = await move(tx, op.source, op.target)
    await touchParents(tx, op.source)
    await touchParents(tx, op.target)
    return version
  }
  const node = entry(op.target, op.kind === 'create' ? op.text : undefined)
  await tx.objectStore('nodes').add(node)
  if (op.kind === 'create') await tx.objectStore('bodies').add(op.text, op.target)
  await touchParents(tx, op.target)
  return node.version
}
async function checkResults(tx: Tx, task: Task) {
  const nodes = tx.objectStore('nodes')
  const logs = task.logs.filter((l) => l.completed && !l.restored).reverse()
  const owned = new Set(logs.map((l) => task.proposal.steps[l.index].target))
  const errors: string[] = []
  for (const log of logs) {
    const op = task.proposal.steps[log.index],
      f = await nodes.get(op.target)
    if (
      !f ||
      (op.kind === 'mkdir'
        ? f.kind !== 'dir' ||
          (f.origin ?? f.version) !== log.after ||
          (await children(tx, op.target)).some((c) => !owned.has(c.path))
        : f.version !== log.after)
    )
      errors.push(op.target + ' 已更改或不在原位置')
    if (op.kind === 'move' && (await nodes.get(op.source))) errors.push(op.source + ' 已被占用')
    if (op.kind === 'move' && parent(op.source) && (await nodes.get(parent(op.source)))?.kind !== 'dir')
      errors.push(parent(op.source) + ' 目录已移动')
  }
  if (errors.length) throw new WorkspaceError('UNDO_CONFLICT', '需人工处理：' + errors.join('；'))
  return logs
}
async function reverse(tx: Tx, task: Task) {
  const nodes = tx.objectStore('nodes')
  const logs = await checkResults(tx, task)
  for (const log of logs) {
    const op = task.proposal.steps[log.index]
    if (op.kind === 'move') {
      await move(tx, op.target, op.source)
      await touchParents(tx, op.source)
    } else {
      await nodes.delete(op.target)
      await tx.objectStore('bodies').delete(op.target)
    }
    await touchParents(tx, op.target)
    log.restored = Date.now()
  }
}

export class Browser implements WorkspaceAPI {
  readonly native = false
  private db
  workspace!: Workspace
  private listeners = new Set<(task: Task) => void>()
  private stopped = new Set<string>()
  private queue = Promise.resolve<unknown>(undefined)
  constructor(private name = 'nexus-os.preview.v1') {
    this.db = openDB<NexusDB>(name, 2, {
      upgrade(db, old, _version, tx) {
        if (old < 1) {
          db.createObjectStore('nodes', { keyPath: 'path' }).createIndex('folder', 'folder')
          db.createObjectStore('state')
        }
        if (old < 2) {
          db.createObjectStore('tasks', { keyPath: 'id' })
          const bodies = db.createObjectStore('bodies')
          // v1 stored text alongside metadata. Split it so listing never loads bodies.
          if (old === 1)
            void (async () => {
              let cursor = await tx.objectStore('nodes').openCursor()
              while (cursor) {
                const { text, ...metadata } = cursor.value as NodeEntry & { text?: string }
                if (text !== undefined) await bodies.add(text, metadata.path)
                await cursor.update(metadata)
                cursor = await cursor.continue()
              }
            })()
        }
      },
    })
  }
  private async exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (globalThis.navigator?.locks) return await navigator.locks.request(this.name, work)
    const next = this.queue.then(work, work)
    this.queue = next.catch(() => {})
    return next
  }
  private async atomic<T>(work: (tx: Tx) => Promise<T>, init = false) {
    const tx = (await this.db).transaction(['state', 'nodes', 'bodies', 'tasks'], 'readwrite')
    try {
      const ws = (await tx.objectStore('state').get('workspace')) as Workspace | undefined
      if (!init && (!ws || ws.epoch !== this.workspace.epoch))
        throw new WorkspaceError('SCOPE', '工作区已重置，请刷新')
      const result = await work(tx)
      await tx.done
      return result
    } catch (e) {
      try {
        tx.abort()
      } catch {
        /* already aborted */
      }
      await tx.done.catch(() => {})
      throw e
    }
  }
  start(reset = false) {
    return this.exclusive(() =>
      this.atomic(async (tx) => {
        const state = tx.objectStore('state'),
          tasks = tx.objectStore('tasks')
        let ws = (await state.get('workspace')) as Workspace | undefined
        if (reset && (!ws || ws.epoch !== this.workspace?.epoch))
          throw new WorkspaceError('SCOPE', '工作区已重置，请刷新')
        if (!ws || reset) {
          await state.clear()
          await tasks.clear()
          const nodes = tx.objectStore('nodes'),
            bodies = tx.objectStore('bodies')
          await nodes.clear()
          await bodies.clear()
          for (const f of sample) {
            await nodes.add(entry(f.path, f.text))
            if (f.text !== undefined) await bodies.add(f.text, f.path)
          }
          ws = { id: 'preview', epoch: uid(), name: '示例工作区', root: '沙盒文件', sample: true }
          await state.put(ws, 'workspace')
        } else {
          for (const raw of await tasks.getAll()) {
            const t = readTask(raw)
            checkTicket(t, t, ws)
            if (['queued', 'running', 'undoing'].includes(t.status)) {
              t.status = 'recovery'
              t.errorCode = 'INTERRUPTED'
              t.error = '上次执行中断。请检查已完成的步骤，可撤回这些改动。'
              await tasks.put(t)
            }
          }
        }
        this.workspace = ws
        return ws
      }, true),
    )
  }
  reset() {
    return this.start(true)
  }
  // Read the epoch and data from one snapshot. Another tab may reset the sandbox.
  private async snapshot() {
    const tx = (await this.db).transaction(['state', 'nodes', 'bodies', 'tasks'])
    const ws = (await tx.objectStore('state').get('workspace')) as Workspace | undefined
    if (!ws || ws.epoch !== this.workspace.epoch)
      throw new WorkspaceError('SCOPE', '工作区已重置，请刷新')
    return tx
  }
  async get<T>(key: string) {
    return (await (await this.snapshot()).objectStore('state').get('ui:' + key)) as T | undefined
  }
  async put<T>(key: string, value: T) {
    await this.atomic(async (tx) => {
      if (value === null) await tx.objectStore('state').delete('ui:' + key)
      else await tx.objectStore('state').put(value, 'ui:' + key)
    })
  }
  async list(folder: string) {
    validPath(folder, true)
    const nodes = (await this.snapshot()).objectStore('nodes')
    if (folder && (await nodes.get(folder))?.kind !== 'dir') throw Error('目录不存在：' + folder)
    const rows = await nodes.index('folder').getAll(folder, 2001)
    if (rows.length > 2000) throw Error('目录超过 2000 项的安全上限')
    return rows
  }
  async read(path: string, maxBytes: number) {
    const tx = await this.snapshot()
    const f = await tx.objectStore('nodes').get(validPath(path))
    if (f?.kind !== 'file') throw Error('文件不存在：' + path)
    if (f.size > Math.min(maxBytes, 2097152)) throw Error('文件超过读取限制，请在设置中调整')
    const text = await tx.objectStore('bodies').get(path)
    if (text === undefined) throw Error('正文缺失：' + path)
    return { ...f, text }
  }
  save(path: string, text: string, version: string) {
    return this.exclusive(() =>
      this.atomic(async (tx) => {
        const nodes = tx.objectStore('nodes'),
          old = await nodes.get(validPath(path))
        if (old?.kind !== 'file' || old.version !== version)
          throw new WorkspaceError('CHANGED', path + ' 已变化，草稿已保留。请重新打开或另存。', path)
        const updated = entry(path, text)
        if (updated.size > 2097152) throw Error('文件超过 2 MiB，草稿已保留')
        await nodes.put(updated)
        await tx.objectStore('bodies').put(text, path)
        await touchParents(tx, path)
        return { ...updated, text }
      }),
    )
  }
  onTask(fn: (task: Task) => void) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  private emit(t: Task) {
    this.listeners.forEach((fn) => fn(structuredClone(t)))
    return t
  }
  async tasks() {
    return (await (await this.snapshot()).objectStore('tasks').getAll())
      .map(readTask)
      .sort((a, b) => b.updated - a.updated)
  }
  plan(p: Proposal, replace?: Ticket) {
    return this.exclusive(async () => {
      const data = validate(p)
      const task = await this.atomic(async (tx) => {
        const tasks = tx.objectStore('tasks'),
          ts = Date.now()
        if (replace) {
          const previous = await tasks.get(replace.id)
          checkTicket(previous, replace, this.workspace)
          if (previous.status !== 'pending' && previous.status !== 'failed')
            throw Error('任务状态已更改')
        }
        await preflight(tx, data)
        const t: Task = {
          proposal: data,
          id: replace?.id ?? uid(),
          version: (replace?.version ?? 0) + 1,
          epoch: this.workspace.epoch,
          workspace: this.workspace.id,
          status: 'pending',
          created: ts,
          updated: ts,
          logs: [],
        }
        await tasks.put(t)
        return t
      })
      return this.emit(task)
    })
  }
  private async record(key: Ticket, fn: (t: Task, tx: Tx) => Promise<void>) {
    const task = await this.atomic(async (tx) => {
      const tasks = tx.objectStore('tasks'),
        t = await tasks.get(key.id)
      checkTicket(t, key, this.workspace)
      readTask(t)
      await fn(t, tx)
      t.updated = Date.now()
      await tasks.put(t)
      return t
    })
    return this.emit(task)
  }
  async stop(id: string) {
    this.stopped.add(id)
  }
  transition(key: Ticket, command: Command) {
    return this.exclusive(async () => {
      if (command === 'cancel')
        return this.record(key, async (t) => {
          if (t.status !== 'pending') throw Error('只可取消待确认计划')
          t.status = 'cancelled'
        })
      if (command === 'undo' || command === 'recover') {
        try {
          return await this.record(key, async (t, tx) => {
            if (t.status !== (command === 'undo' ? 'done' : 'recovery')) throw Error('任务不可撤销')
            await reverse(tx, t)
            t.status = 'undone'
            delete t.error
            delete t.errorCode
          })
        } catch (e) {
          if (!(e instanceof WorkspaceError && e.code === 'UNDO_CONFLICT')) throw e
          return this.record(key, async (t) => {
            t.errorCode = e.code
            t.error = errorText(e)
          })
        }
      }
      if (command !== 'execute') throw Error('不支持的任务操作')
      const plan = await this.record(key, async (t) => {
        validate(t.proposal)
        if (t.status !== 'pending') throw Error('该确认已使用或失效')
        t.status = 'queued'
      })
      try {
        await this.record(key, async (t, tx) => {
          await preflight(tx, t.proposal)
          t.status = 'running'
        })
        for (const [index, op] of plan.proposal.steps.entries()) {
          if (this.stopped.has(key.id)) throw Error('用户停止了任务')
          await this.record(key, async (t) => {
            t.logs.push({ index, started: Date.now() })
          })
          await this.record(key, async (t, tx) => {
            if (this.stopped.has(key.id)) throw Error('用户停止了任务')
            const after = await apply(tx, op)
            Object.assign(t.logs[index], { completed: Date.now(), after })
          })
        }
        return await this.record(key, async (t, tx) => {
          if (this.stopped.has(key.id)) throw Error('用户停止了任务')
          await checkResults(tx, t)
          const guards = t.proposal.guards.filter(
            (g) =>
              !t.proposal.steps.some(
                (op) =>
                  op.kind === 'move' && (op.source === g.path || g.path.startsWith(op.source + '/')),
              ),
          )
          await preflight(tx, { steps: [], guards })
          t.status = 'done'
        })
      } catch (e) {
        try {
          return await this.record(key, async (t, tx) => {
            const last = t.logs.at(-1)
            if (last && !last.completed) last.error = errorText(e)
            await reverse(tx, t)
            t.status = this.stopped.has(key.id) ? 'cancelled' : 'failed'
            t.errorCode = t.status === 'cancelled' ? 'CANCELLED' : WorkspaceError.from(e).code
            t.error = errorText(e) + (t.logs.some((l) => l.restored) ? ' · 已回滚' : '')
          })
        } catch (err) {
          return this.record(key, async (t) => {
            t.status = 'recovery'
            t.errorCode = WorkspaceError.from(err).code
            t.error = errorText(err)
          })
        }
      } finally {
        this.stopped.delete(key.id)
      }
    })
  }
}
