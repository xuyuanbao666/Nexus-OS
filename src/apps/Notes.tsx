import { useShallow } from 'zustand/react/shallow'
import { useEffect } from 'react'
import { createFile } from './FileActions'
import { desk, maxBytes, promptUser, active } from '../shell/store'
import Markdown from 'react-markdown'
import { Eye, PencilLine, Save, X, NotebookPen, MessageSquarePlus } from 'lucide-react'
import { basename, relativeLink } from '../domain/files'
import { api } from '../adapters'
import { attempt, closeDoc, editTab, openApp, openDoc, patch, saveDoc, useDesk } from '../shell/store'
import { IconButton } from '../ui/common'

export function SafeMarkdown({ value, path }: { value: string; path?: string }) {
  return (
    <div className="markdown">
      <Markdown
        skipHtml
        components={{
          img: ({ alt }) => <span>[图片已阻止 · {alt}]</span>,
          a: ({ href, children }) => {
            const target = path && href && relativeLink(path, href)
            return target ? (
              <button
                className="inline-link"
                title={target}
                onClick={() => attempt(() => openDoc(target))}
              >
                {children}
              </button>
            ) : (
              <span>{children}</span>
            )
          },
        }}
      >
        {value}
      </Markdown>
    </div>
  )
}
export function Notes() {
  const { tabs, activeDoc } = useDesk(useShallow(({ tabs, activeDoc }) => ({ tabs, activeDoc }))),
    t = tabs.find((x) => x.path === activeDoc)
  const focused = useDesk((s) => active(s.windows) === 'notes')
  useEffect(() => {
    const { path, version } = desk().tabs.find((x) => x.path === desk().activeDoc) ?? {}
    if (!focused || !path || !version) return
    let alive = true
    const verify = async () => {
      let same = false
      try {
        same = (await api.read(path, maxBytes())).version === version
      } catch {
        /* missing or inaccessible */
      }
      const tab = desk().tabs.find((x) => x.path === path)
      if (alive && tab && tab.version === version && !!tab.stale === same)
        editTab(path, { stale: !same })
    }
    void verify()
    const id = setInterval(verify, 6000)
    window.addEventListener('focus', verify)
    return () => {
      alive = false
      clearInterval(id)
      window.removeEventListener('focus', verify)
    }
  }, [focused, t?.path, t?.version])
  if (!t)
    return (
      <div className="empty">
        <NotebookPen />
        <b>还没有打开笔记</b>
        <button className="btn" onClick={() => openApp('files')}>
          从文件中选择
        </button>
      </div>
    )
  const { path, preview, value, saved } = t
  function change(next: string) {
    editTab(path, { value: next })
    attempt(() => api.put('draft:' + path, next === saved ? null : { version: t!.version, value: next }))
  }
  return (
    <div className="column fill notes-body">
      <div className="tabs">
        {tabs.map((d) => (
          <div className={d.path === path ? 'current' : ''} key={d.path}>
            <button title={d.path} onClick={() => patch({ activeDoc: d.path })}>
              {d.value !== d.saved ? '● ' : ''}
              {basename(d.path)}
            </button>
            <IconButton
              label={'关闭文档 ' + basename(d.path)}
              onClick={() => attempt(() => closeDoc(d.path))}
            >
              <X />
            </IconButton>
          </div>
        ))}
      </div>
      <div className="bar">
        <small className="path grow">{path}</small>
        <IconButton
          label="引用到助手"
          onClick={() => {
            const el = document.querySelector<HTMLTextAreaElement>('#note-editor')
            const clip = el?.value.slice(el.selectionStart, el.selectionEnd)
            patch({ selected: [path], contextualText: clip ?? '' })
            openApp('assistant')
          }}
        >
          <MessageSquarePlus />
        </IconButton>
        <button className="btn" onClick={() => editTab(path, { preview: !preview })}>
          {preview ? <PencilLine /> : <Eye />}
          {preview ? '编辑' : '预览'}
        </button>
        <IconButton label="保存 (Ctrl+S)" disabled={value === saved} onClick={() => void saveDoc()}>
          <Save />
        </IconButton>
      </div>
      {t.stale && (
        <div className="warning">
          文件已变化或无法访问。草稿仍在本地。
          <button
            className="link"
            onClick={() =>
              attempt(async () => {
                if (
                  value !== saved &&
                  !(await promptUser({
                    title: '放弃本地草稿并重新载入？',
                    confirm: '重新载入',
                    danger: true,
                  }))
                )
                  return
                const file = await api.read(path, maxBytes())
                await api.put('draft:' + path, null)
                editTab(path, {
                  saved: file.text,
                  value: file.text,
                  version: file.version,
                  stale: false,
                })
              })
            }
          >
            重新载入
          </button>
          <button className="link" onClick={() => attempt(() => createFile(false, value))}>
            另存为
          </button>
        </div>
      )}
      {preview ? (
        <div className="scroll grow article">
          {/\.md|\.markdown/i.test(path) ? (
            <SafeMarkdown value={value} path={path} />
          ) : (
            <pre>{value}</pre>
          )}
        </div>
      ) : (
        <textarea
          id="note-editor"
          className="grow"
          aria-label="笔记正文"
          value={value}
          onChange={(e) => change(e.target.value)}
          spellCheck={false}
        />
      )}
      <footer className="status">
        <span>{value === saved ? '已保存' : '未保存 · 本地草稿'}</span>
        <span>{[...value].length} 字符 · UTF-8</span>
      </footer>
    </div>
  )
}
