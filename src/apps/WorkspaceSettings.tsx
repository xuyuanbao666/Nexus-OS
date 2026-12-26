import { useEffect, useState } from 'react'
import { FolderPlus } from 'lucide-react'
import { host } from '../adapters'
import type { Workspace } from '../domain/files'
import { attempt, desk, promptUser } from '../shell/store'

export function WorkspaceSettings() {
  const [spaces, set] = useState<Workspace[]>([])
  useEffect(() => {
    if (host) attempt(async () => set(await host!.workspaces()))
  }, [])
  if (!host) return null
  function change(action: () => Promise<Workspace | null>, revoke = false) {
    attempt(async () => {
      if (
        !(await promptUser({
          title: revoke ? '撤回目录授权？' : '切换工作区？',
          description: revoke
            ? '此工作区的会话、任务和本地草稿将清除，目录内文件不会删除。'
            : '打开独立工作区，布局和草稿单独保留。授权的目录可读写，写入仍需确认。',
          confirm: revoke ? '撤回授权' : '继续',
          danger: revoke,
        }))
      )
        return
      if (await action()) location.reload()
    })
  }
  return (
    <>
      {spaces.map((w) => (
        <div key={w.id} className="row">
          <span className="path grow">
            {w.name} · {w.root}
          </span>
          {desk().workspace.id !== w.id && (
            <button className="btn" onClick={() => change(() => host!.select(w.id))}>
              切换
            </button>
          )}
          {!w.sample && (
            <button className="btn danger-text" onClick={() => change(() => host!.revoke(w.id), true)}>
              撤回授权
            </button>
          )}
        </div>
      ))}
      <button className="btn" onClick={() => change(() => host!.choose())}>
        <FolderPlus />
        授权本地目录
      </button>
    </>
  )
}
