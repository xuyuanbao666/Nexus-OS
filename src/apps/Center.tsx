import { useEffect, useState } from 'react'
import { Timer, BookText, ShieldCheck, Play, Square, PackageOpen } from 'lucide-react'
import { catalog, documentCounts, type PluginId } from '../domain/plugins'
import { api } from '../adapters'
import { errorText, basename } from '../domain/files'
import { openApp, attempt, closeApp, notify, promptUser, useDesk, maxBytes } from '../shell/store'
import { plugins, usePlugins, setPlugin, audit, setTimer } from '../shell/plugins'
import '../ui/plugins.css'

export function Center() {
  const { installed } = usePlugins()
  const [id, pick] = useState<PluginId>('focus')
  const manifest = catalog.find((m) => m.id === id)!
  const status = installed[id]
  async function manage(action: '安装' | '启用' | '停用' | '卸载') {
    if (['安装', '卸载'].includes(action)) {
      const description =
        action === '安装'
          ? '允许以下权限：' + (id === 'stats' ? '只读你选中的文本' : '使用应用内计时器')
          : '将移除插件和运行状态。保留工作区文档和操作日志。'
      if (
        !(await promptUser({
          title: action + '「' + manifest.name + '」？',
          description,
          confirm: '确认' + action,
          danger: action === '卸载',
        }))
      )
        return
    }
    setPlugin(id, action)
    if (action === '停用' || action === '卸载') await closeApp(id)
    notify(manifest.name + '已' + action)
  }
  return (
    <div className="center-body scroll fill">
      <h3>
        <PackageOpen /> 本地应用目录
      </h3>
      <p className="desc">使用已注册的本地工具，无远程脚本。安装状态仅适用于当前工作区。</p>
      <div className="plugin-catalog">
        {catalog.map((m) => (
          <button key={m.id} className={id === m.id ? 'chosen' : ''} onClick={() => pick(m.id)}>
            {m.id === 'focus' ? <Timer /> : <BookText />}
            <span>
              {m.name}
              <small>
                {installed[m.id] ? (installed[m.id] === 'enabled' ? '已启用' : '已停用') : '未安装'}
              </small>
            </span>
          </button>
        ))}
      </div>
      <article>
        <h3>
          {manifest.name} <small>v{manifest.version}</small>
        </h3>
        <p className="desc">{manifest.description}</p>
        <p>
          <ShieldCheck /> {id === 'focus' ? '应用内计时，无文件权限' : '只读显式选中的文本，无写入权限'}
        </p>
        <pre>{manifest.tools.join(' → ')}</pre>
        <div className="row">
          {!status ? (
            <button className="btn primary" onClick={() => attempt(() => manage('安装'))}>
              安装
            </button>
          ) : (
            <>
              {status === 'enabled' && (
                <button className="btn primary" onClick={() => openApp(id)}>
                  打开应用
                </button>
              )}
              <button
                className="btn"
                onClick={() => attempt(() => manage(status === 'enabled' ? '停用' : '启用'))}
              >
                {status === 'enabled' ? '停用' : '启用'}
              </button>
              <button className="btn danger-text" onClick={() => attempt(() => manage('卸载'))}>
                卸载
              </button>
            </>
          )}
        </div>
      </article>
    </div>
  )
}
export function Focus() {
  const until = usePlugins((s) => s.until)
  const [seconds, set] = useState(1500),
    [now, tick] = useState(Date.now)
  useEffect(() => {
    if (!until) return
    const interval = setInterval(() => tick(Date.now()), 250)
    return () => clearInterval(interval)
  }, [until])
  const left = until ? Math.max(0, Math.ceil((until - now) / 1000)) : seconds
  return (
    <div className="empty timer">
      <Timer />
      <h3>{until ? '正在专注' : '专注计时器'}</h3>
      <time>
        {String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}
      </time>
      {until ? (
        <button className="btn" onClick={() => setTimer(0)}>
          <Square />
          停止计时
        </button>
      ) : (
        <>
          <label className="row">
            时长（秒）
            <input
              type="number"
              min={1}
              max={7200}
              value={seconds}
              onChange={(e) => set(Number(e.target.value))}
            />
          </label>
          <button
            className="btn primary"
            disabled={seconds < 1 || seconds > 7200 || !Number.isInteger(seconds)}
            onClick={() => {
              tick(Date.now())
              setTimer(seconds)
            }}
          >
            <Play />
            开始专注
          </button>
        </>
      )}
    </div>
  )
}
export function Stats() {
  const selected = useDesk((s) => s.selected)
  const [rows, update] = useState<Awaited<ReturnType<typeof documentCounts>>>([])
  const [busy, wait] = useState(false),
    [error, fail] = useState('')
  async function run() {
    wait(true)
    fail('')
    update([])
    try {
      const values = await documentCounts(api, () => plugins().installed, selected, maxBytes())
      update(values)
      audit('笔记字数统计 · 读取 ' + values.length + ' 份选中文本')
    } catch (e) {
      fail(errorText(e))
      audit('笔记字数统计 · 读取失败', 'failed')
    } finally {
      wait(false)
    }
  }
  return (
    <div className="center-body fill scroll">
      <h3>已选择 {selected.length} 项</h3>
      <p className="desc">按 Unicode 码点计数，忽略空白，保留 Markdown 标记。</p>
      <div className="row">
        <button className="btn" onClick={() => openApp('files')}>
          选择文件
        </button>
        <button className="btn primary" disabled={!selected.length || busy} onClick={() => void run()}>
          统计所选笔记
        </button>
      </div>
      {error && <div className="warning">{error}</div>}
      {rows.length > 0 && (
        <article>
          <h3>共 {rows.reduce((s, r) => s + r.chars, 0)} 字</h3>
          {rows.map((r) => (
            <div className="row" key={r.path}>
              <span className="grow truncate" title={r.path}>
                {basename(r.path)}
              </span>
              {r.chars} 字 · {r.lines} 行
            </div>
          ))}
        </article>
      )}
    </div>
  )
}
