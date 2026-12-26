import { useState, useEffect } from 'react'
import { FileText, Search, Sparkles, RefreshCw, Folder, CornerDownLeft } from 'lucide-react'
import { Modal } from '../ui/common'
import { patch, openApp, desk, attempt, navigate, openDoc, notify } from './store'
import { registry, enabled } from './registry'
import { api } from '../adapters'
import { isText } from '../domain/files'

import { findFiles } from '../domain/offline'
export function Commands() {
  const [q, setQ] = useState(''),
    [index, setIndex] = useState(0),
    [matches, setMatches] = useState(desk().entries)
  const close = () => patch({ overlay: undefined })
  useEffect(() => {
    if (!q) {
      setMatches(desk().entries)
      return
    }
    const ctrl = new AbortController()
    const id = setTimeout(
      () =>
        attempt(async () => {
          const files = await findFiles(api, q, ctrl.signal)
          if (!ctrl.signal.aborted) setMatches(files)
        }),
      100,
    )
    return () => {
      clearTimeout(id)
      ctrl.abort()
    }
  }, [q])
  const results = [
    ...registry
      .filter((a) => enabled(a.id) && a.title.toLowerCase().includes(q.toLowerCase()))
      .map((a) => ({
        group: '应用',
        label: a.title,
        icon: a.icon,
        verb: '启动',
        run: () => openApp(a.id),
      })),
    ...matches
      .filter((f) => f.path.toLowerCase().includes(q.toLowerCase()))
      .map((f) => ({
        group: '文件',
        label: f.path,
        icon: f.kind === 'file' ? FileText : Folder,
        verb: '打开',
        run: () => {
          if (f.kind === 'dir') {
            attempt(() => navigate(f.path))
            openApp('files')
          } else if (isText(f.path)) attempt(() => openDoc(f.path))
          else notify('不支持预览此文件类型')
        },
      })),
    ...('刷新文件'.includes(q)
      ? [
          {
            group: '动作',
            label: '刷新文件',
            icon: RefreshCw,
            verb: '执行',
            run: () => attempt(() => navigate(desk().folder, false)),
          },
        ]
      : []),
    {
      group: '动作',
      label: q ? '交给助手：' + q : '打开助手',
      icon: Sparkles,
      verb: q ? '填入输入框' : '启动',
      run: () => {
        if (q) patch({ input: q })
        openApp('assistant')
      },
    },
  ]
  const selected = Math.min(index, results.length - 1)
  const choose = (i: number) => {
    close()
    results[i].run()
  }
  return (
    <Modal title="命令面板" close={close} wide>
      <div
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            const n = (selected + (e.key === 'ArrowUp' ? -1 : 1) + results.length) % results.length
            setIndex(n)
            document.getElementById('option-' + n)?.scrollIntoView({ block: 'nearest' })
          } else if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
            e.preventDefault()
            choose(selected)
          }
        }}
      >
        <label className="search palette">
          <Search />
          <input
            data-focus
            aria-label="搜索命令"
            value={q}
            placeholder="搜索应用、文件，或描述任务…"
            onChange={(e) => {
              setQ(e.target.value)
              setIndex(0)
            }}
          />
        </label>
        <div className="command-list scroll">
          {results.map(({ group, label, icon: Icon, verb }, i) => (
            <div key={group + label}>
              {results[i - 1]?.group !== group && <h4>{group}</h4>}
              <button
                id={'option-' + i}
                className={selected === i ? 'sel' : ''}
                onClick={() => choose(i)}
              >
                <Icon />
                <span className="truncate grow">{label}</span>
                <small>
                  {verb} <CornerDownLeft />
                </small>
              </button>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  )
}
