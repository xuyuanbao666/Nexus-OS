import { create } from 'zustand'
import { api } from '../adapters'
import { errorText, parent, type Workspace, type DocumentData, type DocumentRef } from '../domain/files'
import { initialFrame, screenSize, type Frame } from './geometry'
import { registry, enabled, type AppId } from './registry'

export type Theme = 'dark' | 'light' | 'system'
export type Tab = {
  path: string
  version: string
  value: string
  saved: string
  preview: boolean
  stale?: boolean
}
export type Preferences = { theme: Theme; maxKiB: number; reduced: boolean; locale: 'zh-CN' | 'zh-TW' }
export type Persisted = {
  windows: Frame[]
  lastFrames: Partial<Record<AppId, Frame>>
  folder: string
  recent: string[]
  stars: string[]
  prefs: Preferences
  opened: string[]
  activeDoc: string
  view: 'list' | 'grid'
}
export type DialogSpec = {
  title: string
  description?: string
  field?: string
  initial?: string
  choices?: string[]
  confirm?: string
  danger?: boolean
  alternate?: string
}
type DialogRequest = DialogSpec & { finish: (value: string | null) => void }
type State = Persisted & {
  workspace: Workspace
  entries: DocumentRef[]
  selected: string[]
  tabs: Tab[]
  revision: number
  toast: string
  dialog?: DialogRequest
  overlay?: 'launcher' | 'commands' | 'notifications'
  notifications: string[]
  input: string
  contextualText: string
  loading: boolean
  error: string
}
const defaults = (): Persisted => ({
  lastFrames: {},
  windows: [initialFrame('assistant', screenSize()), initialFrame('files', screenSize())],
  folder: '收件箱',
  recent: [],
  stars: [],
  prefs: { theme: 'dark', maxKiB: 512, reduced: false, locale: 'zh-CN' },
  opened: [],
  activeDoc: '',
  view: 'list',
})
export const useDesk = create<State>(() => ({
  ...defaults(),
  workspace: { id: '', epoch: '', name: '', root: '', sample: true },
  entries: [],
  selected: [],
  tabs: [],
  revision: 0,
  toast: '',
  input: '',
  contextualText: '',
  loading: true,
  error: '',
  notifications: [],
}))
export const patch = useDesk.setState
export const desk = useDesk.getState
export function active(windows: Frame[]) {
  return windows.filter((w) => !w.minimized).at(-1)?.id
}
export function openApp(id: AppId) {
  const windows = desk().windows,
    frame = windows.find((w) => w.id === id) ?? desk().lastFrames[id] ?? initialFrame(id, screenSize())
  if (!registry.some((a) => a.id === id) || !enabled(id)) return notify('应用已停用或不可用')
  patch({
    windows: [...windows.filter((w) => w.id !== id), { ...frame, minimized: false }],
    overlay: undefined,
  })
}
export function updateFrame(id: AppId, change: Partial<Frame>) {
  patch({ windows: desk().windows.map((w) => (w.id === id ? { ...w, ...change } : w)) })
}
export function promptUser(options: DialogSpec) {
  return new Promise<string | null>((finish) => {
    desk().dialog?.finish(null)
    patch({
      dialog: {
        ...options,
        finish: (value) => {
          patch({ dialog: undefined })
          finish(value)
        },
      },
    })
  })
}
let toastTimer: ReturnType<typeof setTimeout>
export function notify(toast: string) {
  clearTimeout(toastTimer)
  patch({ toast, notifications: [toast, ...desk().notifications].slice(0, 24) })
  toastTimer = setTimeout(() => patch({ toast: '' }), 4000)
}
export function attempt(action: () => Promise<unknown>) {
  void action().catch((e) => notify(errorText(e)))
}
let sequence = 0
export async function navigate(folder: string, clear = true) {
  const n = ++sequence
  try {
    const entries = await api.list(folder)
    if (n === sequence)
      patch({
        folder,
        entries,
        contextualText:
          clear || !entries.some((f) => f.path === desk().selected[0]) ? '' : desk().contextualText,
        selected: clear ? [] : desk().selected.filter((x) => entries.some((f) => f.path === x)),
        revision: desk().revision + 1,
        error: '',
      })
  } catch (e) {
    if (n === sequence) patch({ error: errorText(e) })
    throw e
  }
}
export const maxBytes = () => desk().prefs.maxKiB * 1024
export async function openDoc(path: string, preview = true, focus = true) {
  let tab = desk().tabs.find((t) => t.path === path)
  if (!tab) {
    const draft = await api.get<{ version: string; value: string }>('draft:' + path)
    let file: DocumentData | undefined
    try {
      file = await api.read(path, maxBytes())
    } catch (e) {
      if (!draft) throw e
    }
    tab = {
      path,
      version: draft?.version ?? file!.version,
      value: draft?.value ?? file!.text,
      saved: file?.text ?? '',
      preview: preview && !draft,
      stale: !!draft && draft.version !== file?.version,
    }
    if (draft) notify('已恢复本地草稿 · ' + path)
  }
  const tabs = desk().tabs.some((t) => t.path === path) ? desk().tabs : [...desk().tabs, tab]
  patch({
    activeDoc: path,
    tabs,
    opened: tabs.map((t) => t.path),
    recent: [path, ...desk().recent.filter((p) => p !== path)].slice(0, 15),
  })
  if (focus) openApp('notes')
}
export function editTab(path: string, change: Partial<Tab>) {
  patch({ tabs: desk().tabs.map((t) => (t.path === path ? { ...t, ...change } : t)) })
}
export async function saveDoc(path = desk().activeDoc) {
  const tab = desk().tabs.find((t) => t.path === path)
  if (!tab || tab.value === tab.saved) return true
  if (new TextEncoder().encode(tab.value).length > maxBytes()) {
    notify('内容超过读取上限，请在设置中调整后保存')
    return false
  }
  try {
    const file = await api.save(path, tab.value, tab.version)
    const current = desk().tabs.find((t) => t.path === path)
    await api.put(
      'draft:' + path,
      current && current.value !== file.text ? { version: file.version, value: current.value } : null,
    )
    editTab(path, { version: file.version, saved: file.text, stale: false })
    await navigate(desk().folder, false)
    notify('已保存 · ' + path)
    return true
  } catch (e) {
    notify(errorText(e))
    editTab(path, { stale: true })
    return false
  }
}
export async function closeDoc(path: string) {
  const t = desk().tabs.find((t) => t.path === path)
  if (t && t.value !== t.saved) {
    const choice = await promptUser({
      title: '保存对 ' + path + ' 的修改？',
      description: '放弃将清除此文档的本地草稿。',
      alternate: '放弃',
      confirm: '保存',
    })
    if (!choice || (choice === '保存' && !(await saveDoc(path)))) return false
    if (choice === '放弃') await api.put('draft:' + path, null)
  }
  const tabs = desk().tabs.filter((t) => t.path !== path)
  patch({
    tabs,
    opened: tabs.map((t) => t.path),
    activeDoc: desk().activeDoc === path ? (tabs.at(-1)?.path ?? '') : desk().activeDoc,
  })
  return true
}
export async function closeApp(id: AppId) {
  if (id === 'notes') for (const t of desk().tabs) if (!(await closeDoc(t.path))) return
  patch({
    lastFrames: { ...desk().lastFrames, [id]: desk().windows.find((w) => w.id === id) },
    windows: desk().windows.filter((w) => w.id !== id),
  })
}
export async function bootstrap() {
  const workspace = await api.start()
  const saved = await api.get<Persisted>('desktop')
  const state = { ...defaults(), ...(workspace.sample ? {} : { folder: '' }), ...saved }
  patch({
    ...state,
    workspace,
    windows: state.windows.filter((w) => registry.some((a) => a.id === w.id)),
  })
  try {
    await navigate(state.folder)
  } catch {
    await navigate('')
  }
  for (const path of state.opened) {
    try {
      await openDoc(path, true, false)
    } catch {
      notify('无法恢复文件：' + path)
    }
  }
  if (desk().tabs.some((t) => t.path === state.activeDoc)) patch({ activeDoc: state.activeDoc })

  useDesk.subscribe((s, prev) => {
    const { windows, lastFrames, folder, prefs, recent, stars, opened, activeDoc, view } = s
    const next: Persisted = {
      windows,
      lastFrames,
      folder,
      prefs,
      recent,
      stars,
      opened,
      activeDoc,
      view,
    }
    if ((Object.keys(next) as (keyof Persisted)[]).some((k) => next[k] !== prev[k]))
      void api.put('desktop', next).catch(() => {
        if (!desk().toast) notify('布局存储失败，请检查可用空间')
      })
  })
}
export async function showPath(path: string) {
  await navigate(parent(path))
  patch({ selected: [path], contextualText: '' })
  openApp('files')
}
