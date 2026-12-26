import { useState } from 'react'
import { FilePlus2, FolderPlus, FolderInput, Pencil, Plus, ChevronDown } from 'lucide-react'
import { api } from '../adapters'
import { basename, join, parent, validPath } from '../domain/files'
import { makeProposal, type Operation } from '../domain/protocol'
import { attempt, desk, promptUser, useDesk, notify } from '../shell/store'
import { propose } from '../shell/taskStore'
import { IconButton } from '../ui/common'

export async function createFile(dir = false, value = '') {
  const { folder } = desk()
  const action = dir ? '新建目录' : value ? '另存为' : '新建文件'
  const name = await promptUser({
    title: action,
    description: '位置 · ' + (folder || '根目录'),
    field: dir ? '目录名' : '文件名',
    initial: dir ? '新目录' : '未命名.md',
    confirm: '预览改动',
  })
  if (!name) return
  if (name.includes('/')) throw Error('名称不能包含 /')
  const target = validPath(join(folder, name))
  await propose(
    makeProposal(action + ' · ' + name, [
      dir ? { kind: 'mkdir', target } : { kind: 'create', target, text: value },
    ]),
  )
}
export async function changePath(rename: boolean) {
  const { selected, entries } = desk()
  const picked = selected.map((p) => entries.find((f) => f.path === p))
  if (!picked.length || picked.some((f) => !f)) return notify('请在当前目录中选择项目')
  const src = picked[0]!.path
  const value = await promptUser(
    rename
      ? { title: '重命名', field: '新名称', initial: basename(src), confirm: '预览改动' }
      : {
          title: '移动 ' + picked.length + ' 项',
          description: '填写工作区内已有目录的相对路径，根目录用 /。',
          field: '目标目录',
          initial: parent(src) || '/',
          confirm: '预览改动',
        },
  )
  if (!value) return
  if (rename && value.includes('/')) throw Error('名称不能包含 /')
  const dest = value === '/' ? '' : value
  if (!rename) await api.list(dest)
  const ops: Operation[] = picked.map((f) => ({
    kind: 'move',
    source: f!.path,
    version: f!.version,
    target: rename ? join(parent(src), value) : join(dest, basename(f!.path)),
  }))
  await propose(makeProposal(rename ? '重命名 ' + basename(src) : '移动 ' + ops.length + ' 项', ops))
}
export function FileActions() {
  const selected = useDesk((s) => s.selected)
  const [menu, toggle] = useState(false)
  return (
    <>
      {selected.length > 0 && (
        <>
          <IconButton label="移动" onClick={() => attempt(() => changePath(false))}>
            <FolderInput />
          </IconButton>
          {selected.length === 1 && (
            <IconButton label="重命名" onClick={() => attempt(() => changePath(true))}>
              <Pencil />
            </IconButton>
          )}
        </>
      )}
      <div
        className="new-wrap"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) toggle(false)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') toggle(false)
        }}
      >
        <button className="btn" aria-expanded={menu} onClick={() => toggle(!menu)}>
          <Plus />
          新建
          <ChevronDown />
        </button>
        {menu && (
          <div className="pop new-menu">
            <button
              onClick={() => {
                toggle(false)
                attempt(() => createFile())
              }}
            >
              <FilePlus2 />
              新建文件
            </button>
            <button
              onClick={() => {
                toggle(false)
                attempt(() => createFile(true))
              }}
            >
              <FolderPlus />
              新建目录
            </button>
          </div>
        )}
      </div>
    </>
  )
}
