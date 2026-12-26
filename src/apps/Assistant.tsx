import { useShallow } from 'zustand/react/shallow'
import { remember, usePreferences, setPreferences, relevantMemories } from '../shell/preferences'
import { BookmarkPlus, Brain } from 'lucide-react'
import { labels, previousExchange, purposeOf } from '../domain/models'
import { useModels, configure, useModelStatus } from '../shell/models'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  ChevronRight,
  FolderInput,
  Search,
  ListChecks,
  HardDrive,
  ChevronDown,
  Paperclip,
  X,
  Cpu,
  History,
  MessageSquarePlus,
  Square,
  FileText,
} from 'lucide-react'
import { basename } from '../domain/files'
import { demo } from '../domain/offline'
import { statusLabels } from '../domain/protocol'
import { patch, useDesk, openApp, attempt, openDoc } from '../shell/store'
import { send, setChat, newConversation, useChat, type Message } from '../shell/chat'
import { review, useTasks } from '../shell/taskStore'
import { Aura } from '../ui/Artwork'
import { IconButton, Modal } from '../ui/common'
import { TaskActions } from './Tasks'
import { SafeMarkdown } from './Notes'

function Bubble({ message: m }: { message: Message }) {
  const t = useTasks((s) => s.tasks.find((t) => t.id === m.taskId))
  if (m.role === 'user')
    return (
      <div className="bubble question">
        {m.text}
        {!!m.context?.length && <small>{m.context.join('、')}</small>}
      </div>
    )
  return (
    <div className="bubble">
      <small>
        {m.mode}
        {m.disclosure && ' · ' + m.disclosure}
      </small>
      {m.failed ? <p className="warning">{m.text}</p> : <SafeMarkdown value={m.text} />}
      {m.memories?.map((note) => (
        <small key={note}>
          <Brain /> 已采用偏好 · {note}
        </small>
      ))}
      {m.failed && (
        <div className="row">
          <button className="link" onClick={() => void send()}>
            重试输入
          </button>
          <button className="link" onClick={() => configure({ mode: 'offline' })}>
            切换离线规则
          </button>
        </div>
      )}
      {m.tasks && (
        <button className="link" onClick={() => openApp('tasks')}>
          打开任务中心
        </button>
      )}
      {m.files?.map((path) => (
        <button key={path} className="link" onClick={() => attempt(() => openDoc(path))}>
          <FileText />
          {path}
        </button>
      ))}
      {t && (
        <details open>
          <summary>
            {statusLabels[t.status]} · {t.logs.filter((l) => l.completed).length}/
            {t.proposal.steps.length} 步
          </summary>
          <div className="path">{t.proposal.steps.map((o) => basename(o.target)).join(' · ')}</div>
          {t.error && <p className="warning">{t.error}</p>}
          {t.status === 'failed' && (
            <button className="link" onClick={() => review(t)}>
              检查冲突
            </button>
          )}
          <TaskActions task={t} />
        </details>
      )}
    </div>
  )
}
export function Assistant() {
  const cfg = useModels()
  const health = useModelStatus()
  const mode = cfg.mode
  const { workspace, input, selected, contextualText } = useDesk(
    useShallow(({ workspace, input, selected, contextualText }) => ({
      workspace,
      input,
      selected,
      contextualText,
    })),
  )
  const { threads, current, running, stream, progress, quoteId } = useChat()
  const messages = threads.find((c) => c.id === current)?.messages
  const previous =
    mode !== 'offline' &&
    messages?.length &&
    !running &&
    purposeOf(input) === 'chat' &&
    previousExchange(messages, cfg[mode])
  const { memories, ignore } = usePreferences()
  const applied = relevantMemories(memories, workspace.id)
  const box = useRef<HTMLTextAreaElement>(null),
    end = useRef<HTMLDivElement>(null)
  const [history, toggleHistory] = useState(false)
  useEffect(() => {
    if (box.current) {
      box.current.style.height = 'auto'
      box.current.style.height = box.current.scrollHeight + 'px'
    }
  }, [input])
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [messages, stream, progress])
  function fill(text: string) {
    patch({ input: text })
    box.current?.focus()
  }
  return (
    <div className="assistant-body fill column">
      <div className="context-bar row">
        <button onClick={() => openApp('settings')}>
          <span className="dot" data-health={health} />
          {labels[mode]}
          {health && ' · ' + health} <ChevronDown />
        </button>
        <span className="scope grow">
          <HardDrive />
          {workspace.name}
        </span>
        <IconButton label="切换会话" onClick={() => toggleHistory(true)}>
          <History />
        </IconButton>
        <IconButton label="新建会话" disabled={!!running} onClick={() => newConversation()}>
          <MessageSquarePlus />
        </IconButton>
      </div>
      <div className="grow scroll conversation">
        {messages?.length ? (
          <>
            {messages.map((m) => (
              <Bubble key={m.id} message={m} />
            ))}
            {running && (
              <div className="bubble" role="status">
                {stream || progress}
              </div>
            )}
            <div ref={end} />
          </>
        ) : (
          <div className="welcome">
            <Aura />
            <h2>今天想做点什么？</h2>
            <p>我可以帮你整理文件、查找笔记和管理任务</p>
            <div className="suggestions">
              {(
                [
                  [FolderInput, '归档网络笔记并生成索引', demo],
                  [Search, '查找工作区中的文件', '查找 '],
                  [ListChecks, '查看最近的任务', '查看最近任务'],
                ] as const
              ).map(([Icon, title, text]) => (
                <button key={title} onClick={() => fill(text)}>
                  <Icon />
                  <span>{title}</span>
                  <ChevronRight />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="composer">
        {!!previous && (
          <label className="check memory-toggle">
            <input
              type="checkbox"
              checked={!!quoteId && quoteId === messages?.at(-1)?.id}
              onChange={(e) => setChat({ quoteId: e.target.checked ? messages?.at(-1)?.id : undefined })}
            />
            本次引用上轮问答 · 发送前核对
          </label>
        )}
        {mode === 'offline' && !!applied.length && (
          <label className="check memory-toggle" title={applied.map((m) => m.content).join('、')}>
            <input
              type="checkbox"
              checked={ignore}
              onChange={(e) => setPreferences({ ignore: e.target.checked })}
            />
            本次忽略偏好 · 索引附自测题
          </label>
        )}
        {!!selected.length && (
          <div className="chips">
            {selected.map((p) => (
              <button
                key={p}
                title={'移除 ' + p}
                onClick={() => patch({ selected: selected.filter((f) => f !== p), contextualText: '' })}
              >
                {contextualText ? '选区 · ' : ''}
                {basename(p)}
                <X />
              </button>
            ))}
          </div>
        )}
        <textarea
          ref={box}
          rows={1}
          value={input}
          placeholder="描述任务，或输入问题…"
          aria-label="助手输入"
          onChange={(e) => patch({ input: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <div className="row">
          <IconButton label="选择文件" onClick={() => openApp('files')}>
            <Paperclip />
          </IconButton>
          <IconButton
            label="记住这条偏好"
            onClick={() =>
              attempt(() => remember(input.replace(/^记住(?:这条偏好)?[：:]?/, ''), '助手'))
            }
          >
            <BookmarkPlus />
          </IconButton>
          {!!selected.length && (
            <button
              className="link"
              onClick={() => fill('把选中的笔记整理成 5 道自测题，答案和来源单独保存')}
            >
              生成自测题
            </button>
          )}
          <span className="grow" />
          <small>
            <Cpu /> {mode === 'offline' ? '本地运行' : labels[mode]}
          </small>
          {running ? (
            <IconButton className="send" label="停止生成" onClick={() => running.abort()}>
              <Square />
            </IconButton>
          ) : (
            <IconButton
              className="send"
              label="发送"
              disabled={!input.trim()}
              onClick={() => void send()}
            >
              <ArrowUp />
            </IconButton>
          )}
        </div>
      </div>
      {history && (
        <Modal title="切换会话" close={() => toggleHistory(false)}>
          {threads.map((c) => (
            <button
              key={c.id}
              className={'thread ' + (c.id === current ? 'sel' : '')}
              disabled={!!running}
              onClick={() => {
                setChat({ current: c.id, quoteId: undefined })
                toggleHistory(false)
                if (c.id !== current) patch({ input: '', contextualText: '', selected: [] })
              }}
            >
              {c.title}
            </button>
          ))}
        </Modal>
      )}
    </div>
  )
}
