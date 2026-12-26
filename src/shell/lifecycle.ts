import { api, host } from '../adapters'
import { desk, notify, promptUser, saveDoc, closeApp } from './store'
import { chat } from './chat'
import { useTasks } from './taskStore'
import type { AppId } from './registry'

function running() {
  return !!chat().running || useTasks.getState().busy
}
const dirty = () => desk().tabs.filter((t) => t.saved !== t.value)
let reloading = false
let changing = false
export async function changeWorkspace(action: () => Promise<unknown>, revokeId?: string) {
  if (changing || reloading) return
  if (running()) throw Error('请先停止正在进行的任务，或等待完成后再切换工作区')
  const files = dirty()
  if (revokeId === desk().workspace.id && files.length)
    throw Error('请先保存或放弃当前工作区的文档草稿，再撤回授权')
  changing = true
  try {
    // Confirm dirty drafts are durable before leaving an external workspace.
    if (host) {
      for (const file of files)
        await api.put('draft:' + file.path, { version: file.version, value: file.value })
    }
    if (await action()) {
      reloading = true
      location.reload()
    }
  } finally {
    changing = false
  }
}
export async function requestClose(id: AppId) {
  if (
    running() &&
    desk().windows.length === 1 &&
    !(await promptUser({
      title: '关闭最后一个窗口？',
      description: '生成或文件任务会继续在后台运行。你可以从 Dock 恢复助手或任务中心。',
      confirm: '后台继续',
    }))
  )
    return
  await closeApp(id)
}
export async function protectExit() {
  const native = host
  if (!native) {
    window.addEventListener('beforeunload', (e) => {
      if (!reloading && (running() || dirty().length)) {
        e.preventDefault()
        e.returnValue = true
      }
    })
    return
  }
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  let closing = false
  await getCurrentWindow().onCloseRequested(async (e) => {
    if (closing || changing || desk().dialog) {
      e.preventDefault()
      return
    }
    closing = true
    try {
      if (running()) {
        e.preventDefault()
        const stop = await promptUser({
          title: '有任务正在进行',
          description: '退出会中断工作。可以留在桌面，或停止任务并等待已写入的步骤回滚，然后再退出。',
          confirm: '停止并留在桌面',
        })
        if (stop) {
          chat().running?.abort()
          await Promise.all(
            useTasks
              .getState()
              .tasks.filter((t) => t.status === 'queued' || t.status === 'running')
              .map((t) => api.stop(t.id)),
          )
        }
        return
      }
      const files = dirty()
      if (!files.length) return await native.flush()
      const result = await promptUser({
        title: '保存未完成的编辑？',
        description: files.map((f) => f.path).join('\n') + '\n放弃将清除这些本地草稿。',
        confirm: '全部保存',
        alternate: '放弃',
      })
      if (!result) {
        e.preventDefault()
        return
      }
      for (const f of files) {
        if (result === '放弃') await api.put('draft:' + f.path, null)
        else if (!(await saveDoc(f.path))) {
          e.preventDefault()
          return
        }
      }
      await native.flush()
    } catch {
      e.preventDefault()
      notify('无法安全退出，请检查未保存的文档或任务')
    } finally {
      closing = false
    }
  })
}
