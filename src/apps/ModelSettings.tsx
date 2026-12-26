import { useRef, useState } from 'react'
import { Plug, LockKeyhole, Trash2 } from 'lucide-react'
import { host } from '../adapters'
import { labels, type Mode } from '../domain/models'
import { configure, checkService, recordStatus, useModels } from '../shell/models'
import { errorText } from '../domain/files'
import { promptUser, attempt } from '../shell/store'
import { clearConversations, useChat } from '../shell/chat'

function Connection({ kind }: { kind: 'local' | 'cloud' }) {
  const cfg = useModels()
  const [service, set] = useState(cfg[kind]),
    [remember, setRemember] = useState(cfg.remember)
  const [text, status] = useState(''),
    [list, setList] = useState<string[]>([]),
    [busy, wait] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  async function connection(test = false) {
    wait(true)
    status('')
    try {
      checkService(service)
      if (!test && !service.model.trim()) throw Error('请先选择或输入模型名')
      let stored = cfg.remember,
        msg = ''
      if (kind === 'cloud' && input.current?.value) {
        stored = await host!.modelKey(service, input.current.value, remember)
        input.current.value = ''
        msg = stored ? '密钥已存入系统凭据库。' : '密钥仅在当前进程保留。'
        if (remember && !stored) msg = '系统凭据存储不可用，' + msg
        setRemember(stored)
      }
      if (test) {
        recordStatus(service, '请求中')
        const names = await host!.modelList(service, stored)
        setList(names)
        const tested = { ...service, model: names.includes(service.model) ? service.model : names[0] }
        set(tested)
        recordStatus(tested, '上次成功')
        status(msg + '连接成功，发现 ' + names.length + ' 个模型。请选择后应用。')
      } else {
        configure({ [kind]: service, mode: kind, ...(kind === 'cloud' ? { remember: stored } : {}) })
        status(msg + '默认模型已保存。')
      }
      if (kind === 'cloud' && stored !== cfg.remember) configure({ remember: stored })
    } catch (e) {
      if (test) recordStatus(service, '上次失败')
      status(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <div className="connection">
      <label className="field">
        {kind === 'cloud' ? 'OpenAI 兼容服务根地址（包含版本）' : 'Ollama 服务根地址'}
        <input
          type="text"
          autoCapitalize="off"
          spellCheck={false}
          placeholder={kind === 'local' ? 'http://127.0.0.1:11434' : 'https://api.openai.com/v1'}
          autoComplete="off"
          value={service.endpoint}
          onBlur={() => set({ ...service, endpoint: service.endpoint.trim() })}
          onChange={(e) => {
            set({ ...service, endpoint: e.target.value })
            setList([])
            status('')
          }}
        />
      </label>
      {kind === 'cloud' && (
        <>
          <label className="field">
            API 密钥
            <input
              type="password"
              ref={input}
              autoComplete="new-password"
              placeholder="留空以复用此端点的已保存凭据"
            />
          </label>
          <label className="check">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            将新密钥存入系统凭据库，不可用时仅本次保留
          </label>
          <button
            className="link danger-text"
            onClick={() =>
              attempt(async () => {
                if (
                  !(await promptUser({
                    title: '移除当前服务的密钥？',
                    confirm: '清除密钥',
                    danger: true,
                  }))
                )
                  return
                await host!.modelKey(service, null, false)
                configure({ remember: false })
                setRemember(false)
                status('密钥已移除')
              })
            }
          >
            <Trash2 />
            移除当前服务凭据
          </button>
        </>
      )}
      <div className="row">
        <label className="field grow">
          模型名称
          <input
            list="available-models"
            value={service.model}
            onChange={(e) => set({ ...service, model: e.target.value })}
          />
        </label>
        <datalist id="available-models">
          {list.map((s) => (
            <option value={s} key={s} />
          ))}
        </datalist>
        <label className="field">
          超时（秒）
          <input
            type="number"
            min="1"
            max="180"
            value={service.timeout}
            onChange={(e) => set({ ...service, timeout: Number(e.target.value) })}
          />
        </label>
      </div>
      <div className="row">
        <button className="btn" disabled={busy} onClick={() => void connection(true)}>
          <Plug />
          测试连接
        </button>
        <button className="btn primary" disabled={busy} onClick={() => void connection()}>
          应用为默认模型
        </button>
      </div>
      {(busy || text) && (
        <p className="desc" role="status">
          {busy ? '正在处理…' : text}
        </p>
      )}
    </div>
  )
}
export function ModelSettings() {
  const { mode, defaultDisclosure } = useModels()
  const [tab, select] = useState<Mode>(mode)
  const running = useChat((s) => s.running)
  return (
    <>
      <h3 id="models">模型服务 · 当前使用{labels[mode]}</h3>
      {host ? (
        <>
          <div className="row">
            {(['offline', 'local', 'cloud'] as const).map((key) => (
              <button
                className={'btn ' + (tab === key ? 'chosen' : '')}
                key={key}
                onClick={() => {
                  select(key)
                  if (key === 'offline') configure({ mode: key })
                }}
              >
                {labels[key]}
              </button>
            ))}
          </div>
          {tab === 'offline' ? (
            <p className="desc">
              规则在本机解析，不连接模型服务。可以按名称查找或打开文件、归档、生成索引和查询任务。
            </p>
          ) : (
            <Connection key={tab} kind={tab} />
          )}
        </>
      ) : (
        <p className="desc">
          浏览器沙盒仅使用离线规则。如需连接 Ollama 或 OpenAI 兼容服务，请启动桌面端。
        </p>
      )}
      <h3>
        <LockKeyhole /> 隐私与会话
      </h3>
      {host && (
        <label className="check">
          <input
            type="checkbox"
            checked={defaultDisclosure}
            onChange={(e) => configure({ defaultDisclosure: e.target.checked })}
          />
          发送资料时预选文件名与相对路径，仍须每次确认
        </label>
      )}
      <p className="desc">会话保存在当前工作区的应用存储。清除会话不会移除任务记录或工作区文件。</p>
      <button
        className="btn danger-text"
        disabled={!!running}
        onClick={() =>
          attempt(async () => {
            if (
              await promptUser({ title: '清除此工作区的所有会话？', confirm: '清除会话', danger: true })
            )
              await clearConversations()
          })
        }
      >
        <Trash2 />
        清除会话
      </button>
    </>
  )
}
