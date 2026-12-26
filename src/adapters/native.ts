import type { Prompt, Service } from '../domain/models'
import { WorkspaceError } from '../domain/errors'
import { Channel, invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { DocumentData, DocumentRef, Workspace } from '../domain/files'
import {
  ticket,
  readTask,
  validate,
  type Command,
  type Proposal,
  type Task,
  type Ticket,
} from '../domain/protocol'
import type { WorkspaceAPI } from './api'

export class Native implements WorkspaceAPI {
  readonly native = true
  private epoch = ''
  private call<T>(cmd: string, args: Record<string, unknown> = {}) {
    return invoke<T>(cmd, { ...args, epoch: this.epoch }).catch((e) => {
      throw WorkspaceError.from(e)
    })
  }
  async start() {
    const workspace = await this.call<Workspace>('current_workspace')
    this.epoch = workspace.epoch
    return workspace
  }
  list(folder: string) {
    return this.call<DocumentRef[]>('list_files', { folder })
  }
  read(path: string, maxBytes: number) {
    return this.call<DocumentData>('read_text', { path, maxBytes })
  }
  save(path: string, text: string, version: string) {
    return this.call<DocumentData>('save_text', { path, text, version })
  }
  async get<T>(key: string) {
    return (await this.call<T | null>('get_state', { key })) ?? undefined
  }
  put<T>(key: string, value: T) {
    return this.call<void>('put_state', { key, value })
  }
  reset() {
    return this.call<Workspace>('reset_sample')
  }
  plan(p: Proposal, replace?: Ticket) {
    return this.call<Task>('plan_changes', {
      proposal: validate(p),
      replace: replace ? ticket(replace) : null,
    }).then(readTask)
  }
  tasks() {
    return this.call<Task[]>('task_list').then((rows) => rows.map(readTask))
  }
  transition(key: Ticket, command: Command) {
    return this.call<Task>('task_action', { key: ticket(key), command }).then(readTask)
  }
  stop(id: string) {
    return this.call<void>('stop_task', { id })
  }
  onTask(fn: (task: Task) => void) {
    const off = listen<Task>('task-update', (event) => {
      const task = readTask(event.payload)
      if (task.epoch === this.epoch) fn(task)
    })
    return () => {
      void off.then((f) => f())
    }
  }
  modelKey(service: Service, key: string | null, remember: boolean) {
    return this.call<boolean>('model_key', { service, key, remember })
  }
  modelList(service: Service, remember: boolean) {
    return this.call<string[]>('model_list', { service, remember })
  }
  async stream(
    service: Service,
    remember: boolean,
    prompt: Prompt,
    signal: AbortSignal,
    onData: (chunk: string) => void,
  ) {
    signal.throwIfAborted()
    const channel = new Channel<string>(),
      requestId = crypto.randomUUID()
    channel.onmessage = (chunk) => {
      if (!signal.aborted) onData(chunk)
    }
    const stop = () => void this.call('model_cancel', { requestId }).catch(() => {})
    signal.addEventListener('abort', stop)
    try {
      await this.call('model_stream', { request: { service, remember, prompt, requestId }, channel })
    } finally {
      signal.removeEventListener('abort', stop)
    }
  }
  workspaces() {
    return this.call<Workspace[]>('workspace_list')
  }
  choose() {
    return this.call<Workspace | null>('choose_folder')
  }
  select(id: string) {
    return this.call<Workspace>('switch_workspace', { id })
  }
  revoke(id: string) {
    return this.call<Workspace>('revoke_workspace', { id })
  }
}
