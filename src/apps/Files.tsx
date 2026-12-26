import { useShallow } from 'zustand/react/shallow'
import { FileActions } from './FileActions'
import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Clock3,
  Folder,
  HardDrive,
  Inbox,
  LayoutGrid,
  List,
  RefreshCw,
  Search,
  Star,
  FolderOpen,
  Sparkles,
  ArrowUp,
  PanelLeft,
} from 'lucide-react'
import { api } from '../adapters'
import { basename, displaySize, parent, stamp, type DocumentRef, isText } from '../domain/files'
import { attempt, navigate, openDoc, openApp, patch, desk, useDesk, notify } from '../shell/store'
import { IconButton, FileIcon } from '../ui/common'
type Location = 'folder' | 'recent' | 'stars'
function Branch({ path, go, depth = 0 }: { path: string; go: (p: string) => void; depth?: number }) {
  const { folder, revision } = useDesk(useShallow(({ folder, revision }) => ({ folder, revision }))),
    [expanded, toggle] = useState(depth === 0 || folder.startsWith(path + '/') || path === '学习')
  const [children, set] = useState<string[]>([])
  useEffect(() => {
    if (!expanded) return
    let valid = true
    attempt(async () => {
      const rows = await api.list(path)
      if (valid) set(rows.filter((f) => f.kind === 'dir').map((f) => f.path))
    })
    return () => {
      valid = false
    }
  }, [expanded, path, revision])
  return (
    <>
      <div className={'tree-row ' + (folder === path ? 'sel' : '')} style={{ paddingLeft: depth * 12 }}>
        <IconButton
          label={(expanded ? '折叠' : '展开') + (path || '根目录')}
          onClick={() => toggle(!expanded)}
        >
          {expanded ? <ChevronDown /> : <ChevronRight />}
        </IconButton>
        <button
          onClick={() => {
            toggle(true)
            go(path)
          }}
        >
          {path ? path === '收件箱' ? <Inbox /> : <Folder /> : <HardDrive />}
          <span className="truncate">{basename(path) || '全部文件'}</span>
        </button>
      </div>
      {expanded && children.map((p) => <Branch key={p} path={p} go={go} depth={depth + 1} />)}
    </>
  )
}
export function Files() {
  const { folder, entries, selected, view, stars, recent, error } = useDesk(
    useShallow(({ folder, entries, selected, view, stars, recent, error }) => ({
      folder,
      entries,
      selected,
      view,
      stars,
      recent,
      error,
    })),
  )
  const [query, search] = useState(''),
    [section, setSection] = useState<Location>('folder')
  const [sort, setSort] = useState(''),
    [drawer, setDrawer] = useState(false)
  const [history, setHistory] = useState<string[]>([]),
    [future, setFuture] = useState<string[]>([])
  const [anchor, setAnchor] = useState('')
  const items =
    section === 'folder'
      ? entries
      : (section === 'recent' ? recent : stars).map(
          (path) => ({ path, kind: 'file', size: 0, modified: 0, version: '' }) as DocumentRef,
        )
  const rows = items.filter((f) => basename(f.path).toLowerCase().includes(query.toLowerCase()))
  if (sort)
    rows.sort(
      (a, b) =>
        (sort.startsWith('-') ? -1 : 1) *
        (sort.endsWith('name')
          ? basename(a.path).localeCompare(basename(b.path), 'zh-CN')
          : sort.endsWith('size')
            ? a.size - b.size
            : a.modified - b.modified),
    )
  function go(p: string, record = true) {
    if (record && p !== folder) {
      setHistory([...history, folder])
      setFuture([])
    }
    setDrawer(false)
    setSection('folder')
    search('')
    attempt(() => navigate(p))
  }
  function open(f: DocumentRef) {
    if (f.kind === 'dir') go(f.path)
    else if (isText(f.path)) attempt(() => openDoc(f.path))
    else notify('暂不支持此格式的预览 · ' + displaySize(f.size))
  }
  function select(path: string, range = false, single = false) {
    const a = rows.findIndex((r) => r.path === anchor),
      b = rows.findIndex((r) => r.path === path)
    if (range && a >= 0) {
      patch({
        contextualText: '',
        selected: rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.path),
      })
      return
    }
    setAnchor(path)
    patch({
      contextualText: '',
      selected: single
        ? [path]
        : selected.includes(path)
          ? selected.filter((p) => p !== path)
          : [...selected, path],
    })
  }
  const dirs = folder.split('/').filter(Boolean)
  const all = rows.length > 0 && rows.every((r) => selected.includes(r.path))
  const sortBy = (key: string) => setSort(sort === key ? '-' + key : key)
  const title =
    section === 'folder'
      ? basename(folder) || '全部文件'
      : section === 'recent'
        ? '最近打开'
        : '个人收藏'
  return (
    <div className="files-body fill column">
      <div className="nav">
        <IconButton className="tree-toggle" label="目录树" onClick={() => setDrawer(!drawer)}>
          <PanelLeft />
        </IconButton>
        <IconButton
          label="后退"
          disabled={!history.length}
          onClick={() => {
            setHistory(history.slice(0, -1))
            setFuture([...future, folder])
            go(history.at(-1)!, false)
          }}
        >
          <ArrowLeft />
        </IconButton>
        <IconButton
          label="前进"
          disabled={!future.length}
          onClick={() => {
            setFuture(future.slice(0, -1))
            setHistory([...history, folder])
            go(future.at(-1)!, false)
          }}
        >
          <ArrowRight />
        </IconButton>
        <IconButton label="上级目录" disabled={!folder} onClick={() => go(parent(folder))}>
          <ArrowUp />
        </IconButton>
        <div className="crumb grow">
          <button onClick={() => go('')}>
            <HardDrive />
            {desk().workspace.name}
          </button>
          {section === 'folder' ? (
            dirs.map((dir, i) => (
              <span key={i}>
                <ChevronRight />
                <button onClick={() => go(dirs.slice(0, i + 1).join('/'))}>{dir}</button>
              </span>
            ))
          ) : (
            <span>
              <ChevronRight />
              {title}
            </span>
          )}
          <IconButton label="刷新" onClick={() => attempt(() => navigate(folder, false))}>
            <RefreshCw />
          </IconButton>
        </div>
        <label className="search">
          <Search />
          <input
            aria-label="搜索文件"
            placeholder={'搜索' + title}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
      </div>
      <div className="explorer grow">
        <aside className={drawer ? 'shown' : ''}>
          <h4>快速访问</h4>
          {(
            [
              ['recent', '最近打开', Clock3],
              ['stars', '个人收藏', Star],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              className={section === key ? 'sel' : ''}
              key={key}
              onClick={() => {
                setSection(key)
                patch({ contextualText: '', selected: [] })
                setDrawer(false)
                search('')
              }}
            >
              <Icon />
              {label}
            </button>
          ))}
          <hr />
          <h4>工作区</h4>
          <div className={section === 'folder' ? '' : 'muted-tree'}>
            <Branch path="" go={go} />
          </div>
        </aside>
        {drawer && (
          <button className="tree-shade" aria-label="收起目录树" onClick={() => setDrawer(false)} />
        )}
        <main className="column grow">
          <div className="file-tools row">
            <b className="truncate">{title}</b>
            <span className="grow" />
            {section === 'folder' && <FileActions />}
            <div className="switch">
              <IconButton
                className={view === 'list' ? 'on' : ''}
                label="列表视图"
                onClick={() => patch({ view: 'list' })}
              >
                <List />
              </IconButton>
              <IconButton
                className={view === 'grid' ? 'on' : ''}
                label="网格视图"
                onClick={() => patch({ view: 'grid' })}
              >
                <LayoutGrid />
              </IconButton>
            </div>
          </div>
          {view === 'list' && (
            <div className="file-row heading">
              <input
                type="checkbox"
                aria-label="全选"
                checked={all}
                disabled={!rows.length}
                onChange={() =>
                  patch({ contextualText: '', selected: all ? [] : rows.map((r) => r.path) })
                }
              />
              <button onClick={() => sortBy('name')}>
                名称
                <ChevronsUpDown />
              </button>
              <button onClick={() => sortBy('modified')}>
                修改时间
                <ChevronsUpDown />
              </button>
              <button onClick={() => sortBy('size')}>
                大小
                <ChevronsUpDown />
              </button>
            </div>
          )}
          {error ? (
            <div className="empty">
              {error}
              <button className="btn" onClick={() => go('')}>
                返回根目录
              </button>
            </div>
          ) : !rows.length ? (
            <div className="empty">
              <FolderOpen />
              {query ? '没有匹配的文件' : section === 'folder' ? '此目录为空' : '暂无记录'}
              {query && (
                <button className="btn" onClick={() => search('')}>
                  清除搜索
                </button>
              )}
            </div>
          ) : (
            <div className={'scroll grow file-list ' + view}>
              {rows.map((f) => (
                <div
                  className={'file-row ' + (selected.includes(f.path) ? 'selected' : '')}
                  key={f.path}
                  onClick={(e) => select(f.path, e.shiftKey, !e.ctrlKey && !e.metaKey)}
                  onDoubleClick={() => open(f)}
                >
                  <input
                    type="checkbox"
                    aria-label={'选择 ' + basename(f.path)}
                    checked={selected.includes(f.path)}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => select(f.path)}
                  />
                  <button
                    className="name"
                    title={f.path}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation()
                      if (e.shiftKey || e.ctrlKey || e.metaKey) select(f.path, e.shiftKey)
                      else open(f)
                    }}
                  >
                    <FileIcon path={f.path} dir={f.kind === 'dir'} large={view === 'grid'} />
                    <span className="truncate">{basename(f.path)}</span>
                  </button>
                  {section === 'folder' ? (
                    <>
                      <span className="date">{stamp(f.modified)}</span>
                      <span className="bytes">{f.kind === 'dir' ? '—' : displaySize(f.size)}</span>
                    </>
                  ) : (
                    <small className="date truncate">{parent(f.path)}</small>
                  )}
                  {f.kind === 'file' && (
                    <IconButton
                      label={(stars.includes(f.path) ? '取消收藏 ' : '收藏 ') + f.path}
                      className={'star ' + (stars.includes(f.path) ? 'lit' : '')}
                      onClick={(e) => {
                        e.stopPropagation()
                        patch({
                          stars: stars.includes(f.path)
                            ? stars.filter((p) => p !== f.path)
                            : [...stars, f.path],
                        })
                      }}
                    >
                      <Star />
                    </IconButton>
                  )}
                </div>
              ))}
            </div>
          )}
        </main>
      </div>
      <footer className="status">
        <span>
          {rows.length} 个项目{selected.length ? '　·　已选择 ' + selected.length + ' 项' : ''}
        </span>
        {selected.length > 0 && (
          <button
            className="link"
            onClick={() => {
              patch({ contextualText: '' })
              openApp('assistant')
            }}
          >
            <Sparkles />
            交给助手
          </button>
        )}
      </footer>
    </div>
  )
}
