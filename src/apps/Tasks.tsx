import { useChat } from '../shell/chat'
import { usePlugins } from '../shell/plugins'
import { useJobs } from '../shell/jobs'
import { type RoleSummary } from '../domain/protocol'
import { reviseIndex, noteDestination } from '../domain/notes'
import { useState } from 'react'
import {
  ListChecks,
  ArrowRight,
  FilePlus2,
  FolderInput,
  FolderPlus,
  Undo2,
  Check,
  ChevronRight,
  OctagonX,
} from 'lucide-react'
import { api } from '../adapters'
import { stamp, basename, errorText, join } from '../domain/files'
import { type Task, statusLabels } from '../domain/protocol'
import { maxBytes, attempt, openDoc, promptUser, useDesk } from '../shell/store'
import { propose, review, runTask, updateTasks, useTasks } from '../shell/taskStore'
import { Modal } from '../ui/common'
import { SafeMarkdown } from './Notes'
export function ChangeList({ task, detail = false }: { task: Task; detail?: boolean }) {
  const { steps, skipped } = task.proposal
  return (
    <div className="changes">
      {steps.map((op, i) => {
        const Icon = op.kind === 'move' ? FolderInput : op.kind === 'mkdir' ? FolderPlus : FilePlus2,
          log = task.logs[i]
        return (
          <div className="change" key={op.target}>
            <div className="row">
              <Icon />
              <b>{op.kind === 'move' ? '移动' : op.kind === 'mkdir' ? '新建目录' : '新建文件'}</b>
              <span className="truncate grow">{basename(op.target)}</span>
              {log && (
                <small>
                  {log.restored ? '已恢复' : log.error ? '失败' : log.completed ? '完成' : '开始'}
                </small>
              )}
            </div>
            <div className="path">
              {op.kind === 'move' && (
                <>
                  {op.source} <ArrowRight />{' '}
                </>
              )}
              {op.target}
            </div>
            {detail && log && (
              <small>
                {new Date(log.started).toLocaleTimeString()}{' '}
                {log.error ||
                  (log.completed ? ' → ' + new Date(log.completed).toLocaleTimeString() : '')}
              </small>
            )}
          </div>
        )
      })}
      {skipped.map((path) => (
        <div className="change skip path" key={path}>
          跳过 · {path}
        </div>
      ))}
    </div>
  )
}
export async function undo(t: Task) {
  if (
    await promptUser({
      title: t.status === 'recovery' ? '恢复中断的任务？' : '撤销此次更改？',
      description:
        t.proposal.goal +
        '\n' +
        t.proposal.steps
          .map((op) =>
            op.kind === 'move' ? op.target + ' → ' + op.source : '移除本次新建的 ' + op.target,
          )
          .join('\n'),
      confirm: '确认撤销',
      danger: true,
    })
  )
    await runTask(t, t.status === 'recovery' ? 'recover' : 'undo')
}
export function TaskActions({ task: t }: { task: Task }) {
  const busy = useTasks((s) => s.busy)
  return (
    <div className="row task-actions">
      {t.status === 'failed' && (
        <button className="link" onClick={() => review(t)}>
          检查失败步骤
        </button>
      )}
      {t.status === 'pending' && (
        <button className="btn chosen" onClick={() => review(t)}>
          查看预览
          <ChevronRight />
        </button>
      )}
      {['running', 'queued'].includes(t.status) && (
        <button className="btn danger-text" onClick={() => attempt(() => api.stop(t.id))}>
          <OctagonX />
          停止
        </button>
      )}
      {t.status === 'done' &&
        t.proposal.steps
          .filter((o) => o.kind === 'create')
          .map((o) => (
            <button className="link" key={o.target} onClick={() => attempt(() => openDoc(o.target))}>
              打开 {basename(o.target)}
            </button>
          ))}
      {['done', 'recovery'].includes(t.status) && (
        <button className="btn" disabled={busy} onClick={() => attempt(() => undo(t))}>
          <Undo2 />
          {t.status === 'recovery'
            ? '检查并恢复'
            : t.proposal.category === 'archive'
              ? '撤销本次归档'
              : '撤销本次操作'}
        </button>
      )}
    </div>
  )
}
function Roles({ roles }: { roles: RoleSummary[] }) {
  return (
    <div>
      {roles.map((r, i) => (
        <p className="desc" key={i}>
          <strong>{r.role}</strong> · {statusLabels[r.status]} · {r.summary}
        </p>
      ))}
    </div>
  )
}
export function Tasks() {
  const { jobs, controller } = useJobs()
  const audit = usePlugins((s) => s.audit)
  const tasks = useTasks((s) => s.tasks)
  const [filter, setFilter] = useState('')
  if (!tasks.length && !jobs.length && !audit.length)
    return (
      <div className="empty">
        <ListChecks />
        还没有任务
      </div>
    )
  return (
    <div className="scroll fill tasks-body">
      <div className="row">
        <b className="grow">任务记录</b>
        <select aria-label="任务状态" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">全部状态</option>
          {Object.entries(statusLabels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {jobs
        .filter((j) => !filter || filter === j.status)
        .map((j) => (
          <article className="task-item" key={j.id}>
            <small>离线协作 · {statusLabels[j.status]}</small>
            <h3>{j.goal}</h3>
            <Roles roles={j.roles} />
            {j.error && <p className="warning">{j.error}</p>}
            {j.status === 'running' && (
              <button className="btn" onClick={() => controller?.abort()}>
                停止协作
              </button>
            )}
          </article>
        ))}
      {tasks
        .filter((t) => !filter || t.status === filter)
        .map((t) => (
          <article key={t.id} className="task-item">
            <div className="row">
              <span className="badge">{statusLabels[t.status]}</span>
              <small className="grow">{stamp(t.updated)}</small>
              <small>
                {t.logs.filter((l) => l.completed).length} / {t.proposal.steps.length} 步
              </small>
            </div>
            <h3>{t.proposal.goal}</h3>
            {t.error && <p className="warning">{t.error}</p>}
            <Roles
              roles={t.proposal.roles.map((r) =>
                r.status === 'pending' && t.status !== 'pending'
                  ? {
                      ...r,
                      status:
                        t.status === 'done' || t.status === 'undone'
                          ? 'done'
                          : t.status === 'cancelled'
                            ? 'cancelled'
                            : t.status === 'failed'
                              ? 'failed'
                              : 'running',
                    }
                  : r,
              )}
            />
            <details>
              <summary>
                操作记录 · {t.id.slice(0, 8)} · v{t.version}
              </summary>
              <ChangeList task={t} detail />
            </details>
            <TaskActions task={t} />
          </article>
        ))}
      {audit
        .filter((row) => !filter || row.status === filter)
        .map((row) => (
          <article key={row.id} className="task-item">
            <small>
              插件 · {stamp(row.at)} · {statusLabels[row.status]}
            </small>
            <p>{row.message}</p>
          </article>
        ))}
      {filter &&
        !audit.some((r) => r.status === filter) &&
        !tasks.some((t) => t.status === filter) &&
        !jobs.some((j) => j.status === filter) && <p className="desc">此状态下暂无任务</p>}
    </div>
  )
}
export function TaskDialog() {
  const { reviewId, tasks } = useTasks(),
    t = tasks.find((t) => t.id === reviewId)
  return t ? <Review key={t.id} task={t} /> : null
}
function Review({ task: t }: { task: Task }) {
  const { busy, problem } = useTasks()
  const origin = useChat(
    (s) =>
      s.threads.flatMap((c) => c.messages).find((m) => m.taskId === t.id && m.role === 'assistant')
        ?.mode,
  )
  const [original] = useState(t.proposal)
  const [revising, setRevising] = useState(false)
  const [checked, setChecked] = useState(() => t.proposal.guards.map((g) => g.path))
  const canRevise = ['archive', 'index', 'workflow'].includes(t.proposal.category)
  async function redo(paths: string[], alternate?: string) {
    if (!paths.length || busy || revising) return
    setChecked(paths)
    setRevising(true)
    try {
      const current = noteDestination(t.proposal)
      const p = await reviseIndex(api, original, paths, maxBytes(), alternate ?? current.output)
      await propose(p, t)
    } catch (e) {
      setChecked(t.proposal.guards.map((g) => g.path))
      updateTasks({ problem: errorText(e) })
    } finally {
      setRevising(false)
    }
  }
  async function renameIndex() {
    const { output, dest } = noteDestination(t.proposal)
    if (!output) return
    const name = await promptUser({
      title: '修改索引文件名',
      field: '文件名',
      initial: basename(output),
      confirm: '重新生成预览',
    })
    if (name && !name.includes('/') && name.endsWith('.md')) await redo(checked, join(dest, name))
    else if (name) updateTasks({ problem: '请填写以 .md 结尾的文件名' })
  }
  const ws = useDesk((s) => s.workspace)

  const { steps, skipped } = t.proposal,
    moves = steps.filter((o) => o.kind === 'move'),
    generated = steps.filter((o) => o.kind === 'create' && o.text)
  const close = () => updateTasks({ reviewId: undefined, problem: '' })
  return (
    <Modal title="改动预览" close={close} wide>
      <div className="plan-body scroll">
        <small>
          {origin && origin + ' · '}
          {ws.name} · {ws.sample && api.native ? '应用数据目录' : ws.root} · {statusLabels[t.status]} · v
          {t.version}
        </small>
        <h3>{t.proposal.goal}</h3>
        <div className="counts row">
          {!!moves.length && <span>移动 {moves.length} 份文件</span>}
          {steps.some((o) => o.kind === 'mkdir') && (
            <span>新建 {steps.filter((o) => o.kind === 'mkdir').length} 个目录</span>
          )}
          {steps.some((o) => o.kind === 'create') && (
            <span>
              新建 {steps.filter((o) => o.kind === 'create').length} 份
              {['archive', 'index', 'workflow'].includes(t.proposal.category) ? '索引' : '文件'}
            </span>
          )}
          {!!skipped.length && <span>跳过 {skipped.length} 份文件</span>}
          {!!generated.length && (
            <button
              className="link"
              onClick={() =>
                document.querySelector('dialog .generated')?.scrollIntoView({ block: 'nearest' })
              }
            >
              查看全文
            </button>
          )}
        </div>
        {canRevise && t.status === 'pending' && (
          <div className="include">
            {original.guards.map((g) => (
              <label className="check" key={g.path} title={g.path}>
                <input
                  type="checkbox"
                  checked={checked.includes(g.path)}
                  disabled={busy || revising || (checked.length === 1 && checked.includes(g.path))}
                  onChange={(e) => {
                    const selected = e.target.checked
                      ? [...checked, g.path]
                      : checked.filter((p) => p !== g.path)
                    void redo(
                      original.guards.map((item) => item.path).filter((path) => selected.includes(path)),
                    )
                  }}
                />
                {basename(g.path)}
              </label>
            ))}
          </div>
        )}
        <Roles
          roles={t.proposal.roles.map((r) =>
            r.status === 'pending' && t.status !== 'pending'
              ? {
                  ...r,
                  status:
                    t.status === 'done' || t.status === 'undone'
                      ? 'done'
                      : t.status === 'cancelled'
                        ? 'cancelled'
                        : t.status === 'failed'
                          ? 'failed'
                          : 'running',
                }
              : r,
          )}
        />
        <ChangeList task={t} />
        {generated.map(
          (o) =>
            o.kind === 'create' && (
              <details className="generated" open key={o.target}>
                <summary>预览全文 · {basename(o.target)}</summary>
                {/\.md$/i.test(o.target) ? <SafeMarkdown value={o.text} /> : <pre>{o.text}</pre>}
              </details>
            ),
        )}
      </div>
      {(problem || t.error) && (
        <p role="alert" className="warning">
          {problem || t.error}
        </p>
      )}
      <footer className="actions">
        {(t.status === 'failed' || (t.status === 'pending' && problem)) && canRevise && (
          <>
            <button className="btn" disabled={revising} onClick={() => void redo(checked)}>
              重新生成预览
            </button>
            {noteDestination(t.proposal).output && (
              <button className="link" onClick={() => void renameIndex()}>
                更改索引名
              </button>
            )}
          </>
        )}
        {t.status === 'failed' && (
          <button className="btn" onClick={close}>
            取消
          </button>
        )}
        {t.status === 'pending' && !busy ? (
          <>
            <button className="btn" onClick={() => void runTask(t, 'cancel')}>
              取消
            </button>
            <button
              disabled={revising || !!problem}
              className="btn primary"
              onClick={() => void runTask(t, 'execute')}
            >
              <Check />
              确认执行
            </button>
          </>
        ) : (
          <>
            {t.status !== 'failed' && (
              <button className="btn" onClick={close}>
                关闭
              </button>
            )}
            {t.status !== 'failed' && t.status !== 'pending' && <TaskActions task={t} />}
          </>
        )}
      </footer>
    </Modal>
  )
}
