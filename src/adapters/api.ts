import type { Workspace, DocumentRef, DocumentData } from '../domain/files'
import type { Proposal, Ticket, Task, Command } from '../domain/protocol'
export interface WorkspaceAPI {
  readonly native: boolean
  start(): Promise<Workspace>
  list(folder: string): Promise<DocumentRef[]>
  read(path: string, maxBytes: number): Promise<DocumentData>
  save(path: string, text: string, version: string): Promise<DocumentData>
  get<T>(key: string): Promise<T | undefined>
  put<T>(key: string, value: T): Promise<void>
  reset(): Promise<Workspace>
  plan(p: Proposal, replace?: Ticket): Promise<Task>
  tasks(): Promise<Task[]>
  transition(key: Ticket, command: Command): Promise<Task>
  stop(id: string): Promise<void>
  onTask(fn: (task: Task) => void): () => void
}
