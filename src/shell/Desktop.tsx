import { useShallow } from 'zustand/react/shallow'
import { usePlugins } from './plugins'
import { useTasks } from './taskStore'
import { useChat } from './chat'
import { labels } from '../domain/models'
import { useModels, useModelStatus } from '../shell/models'
import { lazy, memo, Suspense, useState, useEffect, type ComponentType } from 'react'
import { Bell, Search, HardDrive, Globe2, CheckCheck, ChevronDown } from 'lucide-react'
import { api } from '../adapters'
import { Files } from '../apps/Files'
import { Notes } from '../apps/Notes'
import { Settings } from '../apps/Settings'
import { Assistant } from '../apps/Assistant'
import { Tasks, TaskDialog } from '../apps/Tasks'
import { Wallpaper, AppIcon } from '../ui/Artwork'
import { IconButton, Prompt, Modal } from '../ui/common'
import { registry, enabled, appInfo, type AppId } from './registry'
import { active, openApp, patch, useDesk, desk, saveDoc } from './store'
import { screenSize } from './geometry'
import { Commands } from './Commands'
import { Window } from './Window'

const Background = memo(Wallpaper)
const Workflow = lazy(() => import('../apps/Workflow').then((m) => ({ default: m.Workflow })))
const Workbench = lazy(() => import('../apps/Workbench').then((m) => ({ default: m.Workbench })))
const Center = lazy(() => import('../apps/Center').then((m) => ({ default: m.Center })))
const Focus = lazy(() => import('../apps/Center').then((m) => ({ default: m.Focus })))
const Stats = lazy(() => import('../apps/Center').then((m) => ({ default: m.Stats })))
const apps: Record<AppId, ComponentType> = {
  files: memo(Files),
  assistant: memo(Assistant),
  settings: memo(Settings),
  tasks: memo(Tasks),
  notes: memo(Notes),
  workflow: Workflow,
  code: Workbench,
  center: Center,
  focus: Focus,
  stats: Stats,
}
function Clock() {
  const locale = useDesk((s) => s.prefs.locale)
  const [date, set] = useState(() => new Date())
  useEffect(() => {
    const i = setInterval(() => set(new Date()), 10000)
    return () => clearInterval(i)
  }, [])
  return (
    <time>
      <span>{date.toLocaleDateString(locale, { month: 'long', day: 'numeric', weekday: 'short' })}</span>
      {date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false })}
    </time>
  )
}
function Top() {
  const mode = useModels((s) => s.mode)
  const health = useModelStatus()
  const pending = useTasks((s) => s.tasks.filter((t) => t.status === 'pending').length)
  const busy = useTasks((s) => s.busy)
  const running = useChat((s) => s.running)
  const { workspace, windows, notifications } = useDesk(
      useShallow(({ workspace, windows, notifications }) => ({ workspace, windows, notifications })),
    ),
    current = active(windows)
  return (
    <header className="top">
      <button className="brand" onClick={() => patch({ overlay: 'launcher' })}>
        <img src="/nexus.svg" alt="" />
        Nexus OS
      </button>
      <span className="active-app">{current ? appInfo(current).title : '桌面'}</span>
      <button className="workspace" title={workspace.root} onClick={() => openApp('settings')}>
        <HardDrive />
        {workspace.name}
        <ChevronDown />
      </button>
      {!api.native && (
        <span className="sandbox">
          <Globe2 />
          浏览器预览 · 沙盒文件
        </span>
      )}
      <span className="grow" />
      {(busy || running || pending > 0) && (
        <button className="mode live" onClick={() => openApp('tasks')}>
          {busy ? '执行中' : running ? '生成中' : pending + ' 项待确认'}
        </button>
      )}
      <button
        className="cmd"
        aria-label="命令面板"
        title="命令面板"
        onClick={() => patch({ overlay: 'commands' })}
      >
        <Search />
        <kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'} K</kbd>
      </button>
      <button className="mode" onClick={() => openApp('settings')}>
        <span className="dot" data-health={health} />
        {labels[mode]}
        {health && ' · ' + health}
      </button>
      <IconButton label="通知" onClick={() => patch({ overlay: 'notifications' })}>
        <Bell />
        {notifications.length > 0 && <i />}
      </IconButton>
      <Clock />
    </header>
  )
}
function Dock() {
  const screen = screenSize()
  const windows = useDesk((s) => s.windows)
  return (
    <nav className="dock" aria-label="Dock">
      <button aria-label="启动器" onClick={() => patch({ overlay: 'launcher' })}>
        <span className="tooltip">启动器</span>
        <AppIcon id="launcher" />
      </button>
      <div />
      {registry
        .filter(
          (a) => enabled(a.id) && (a.dock || (screen.w >= 960 && windows.some((w) => w.id === a.id))),
        )
        .map((a) => (
          <button
            key={a.id}
            aria-label={a.title}
            className={active(windows) === a.id ? 'current' : ''}
            onClick={() => openApp(a.id)}
          >
            <span className="tooltip">
              {a.title} {a.shortcut}
            </span>
            <AppIcon id={a.id} />
            {windows.some((w) => w.id === a.id) && <i />}
          </button>
        ))}
    </nav>
  )
}
export function Desktop() {
  usePlugins((s) => s.installed)
  const { prefs, windows, dialog, overlay, toast, notifications, loading, error } = useDesk(
    useShallow(({ prefs, windows, dialog, overlay, toast, notifications, loading, error }) => ({
      prefs,
      windows,
      dialog,
      overlay,
      toast,
      notifications,
      loading,
      error,
    })),
  )
  const [screen, setScreen] = useState(screenSize)
  const [light, setLight] = useState(matchMedia('(prefers-color-scheme: light)').matches)
  useEffect(() => {
    const m = matchMedia('(prefers-color-scheme: light)')
    const update = () => setLight(m.matches)
    m.addEventListener('change', update)
    return () => m.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    const resize = () => setScreen(screenSize())
    function keys(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        document.querySelector('dialog[open]')
      )
        return
      const key = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        if (key === 'k') {
          e.preventDefault()
          patch({ overlay: 'commands' })
        }
        if (key === 's') {
          const id = active(desk().windows)
          if (id === 'notes' && desk().activeDoc) {
            e.preventDefault()
            void saveDoc()
          } else if (id === 'workflow' || id === 'code') {
            const save = document.querySelector<HTMLButtonElement>(
              `.win-${id} button[data-save]:enabled`,
            )
            if (save) {
              e.preventDefault()
              if (!e.repeat) save.click()
            }
          }
        }
      } else if (e.altKey && !e.metaKey && !e.ctrlKey && /^[1-5]$/.test(key)) {
        e.preventDefault()
        openApp(registry[Number(key) - 1].id)
      } else if (key === 'escape') {
        if (
          !desk().overlay &&
          !desk().toast &&
          window.innerWidth < 960 &&
          active(desk().windows) === 'assistant'
        )
          patch({
            windows: desk().windows.map((w) => (w.id === 'assistant' ? { ...w, minimized: true } : w)),
          })
        patch({ overlay: undefined, toast: '' })
      }
    }
    window.addEventListener('resize', resize)
    window.addEventListener('keydown', keys)
    return () => {
      window.removeEventListener('resize', resize)
      window.removeEventListener('keydown', keys)
    }
  }, [])
  function dismiss() {
    patch({ overlay: undefined })
  }
  return (
    <div
      className={prefs.theme === 'system' && light ? 'desktop system-light' : 'desktop'}
      data-theme={prefs.theme}
      data-reduce={prefs.reduced}
      lang={prefs.locale}
    >
      <Background />
      {loading ? (
        <div className="empty">
          {error || '正在打开工作区…'}
          {error && (
            <button className="btn" onClick={() => location.reload()}>
              重试
            </button>
          )}
        </div>
      ) : (
        <>
          <Top />
          {registry.map(({ id }) => {
            const frame = windows.find((f) => f.id === id)
            if (!frame || !enabled(id)) return null
            const index = windows.indexOf(frame)
            const App = apps[frame.id]
            return (
              <Window key={frame.id} frame={frame} screen={screen} index={index}>
                <Suspense fallback={<div className="empty">载入应用…</div>}>
                  <App />
                </Suspense>
              </Window>
            )
          })}
          <Dock />
          {overlay === 'commands' && <Commands />}
          {overlay === 'launcher' && (
            <Modal title="启动器" close={dismiss} wide>
              <div className="launcher-grid">
                {registry
                  .filter((app) => enabled(app.id))
                  .map((app) => (
                    <button key={app.id} onClick={() => openApp(app.id)}>
                      <AppIcon id={app.id} />
                      {app.title}
                    </button>
                  ))}
              </div>
            </Modal>
          )}
          {overlay === 'notifications' && (
            <Modal title="通知" close={dismiss}>
              {notifications.length ? (
                <>
                  <button className="link" onClick={() => patch({ notifications: [] })}>
                    <CheckCheck />
                    清空通知
                  </button>
                  {notifications.map((n, i) => (
                    <p className="desc" key={i}>
                      {n}
                    </p>
                  ))}
                </>
              ) : (
                <p className="desc">暂无通知</p>
              )}
            </Modal>
          )}
          {toast && (
            <button className="toast" role="status" onClick={() => patch({ toast: '' })}>
              {toast}
            </button>
          )}
          <TaskDialog />
          {dialog && <Prompt key={dialog.title} />}
        </>
      )}
    </div>
  )
}
