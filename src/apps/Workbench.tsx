import { useEffect, useRef, useState } from 'react'
import { Braces, Files, Play, Square, Save, WandSparkles } from 'lucide-react'
import { api } from '../adapters'
import {
  countProgram,
  sourceOnly,
  programInput,
  executeProgram,
  lineDiff,
  type Output,
} from '../domain/program'
import { makeProposal } from '../domain/protocol'
import { errorText, join, validPath, byteLength } from '../domain/files'
import { labels } from '../domain/models'
import { online, useModels } from '../shell/models'
import { attempt, desk, maxBytes, promptUser, useDesk, openApp } from '../shell/store'
import { propose } from '../shell/taskStore'
import '../ui/workbench.css'
export function Workbench() {
  const [goal, setGoal] = useState('为所选笔记生成字数统计程序')
  const [source, setSource] = useState(''),
    [base, baseline] = useState('')
  const [input, copy] = useState('[]'),
    [diff, compare] = useState(false)
  const [out, output] = useState<Output>({ stdout: '', stderr: '' })
  const [busy, setBusy] = useState(''),
    controller = useRef<AbortController | null>(null)
  const mode = useModels((s) => s.mode),
    selected = useDesk((s) => s.selected)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    attempt(async () => {
      const s = await api.get<string>('codeDraft')
      if (s) {
        setSource(s)
        baseline(s)
      }
      setReady(true)
    })
    return () => controller.current?.abort()
  }, [])
  useEffect(() => {
    if (ready) attempt(() => api.put('codeDraft', source))
  }, [source, ready])
  async function act(label: string, fn: (signal: AbortSignal) => Promise<void>) {
    if (controller.current) return
    const ctrl = new AbortController()
    controller.current = ctrl
    output({ stdout: '', stderr: '' })
    setBusy(label)
    try {
      await fn(ctrl.signal)
    } catch (e) {
      output({ stdout: '', stderr: ctrl.signal.aborted ? '已停止' : errorText(e) })
    } finally {
      controller.current = null
      setBusy('')
    }
  }
  function replace(code: string) {
    baseline(source)
    setSource(code)
    compare(false)
  }
  async function generate(signal: AbortSignal) {
    if (mode === 'offline') {
      if (!/字数|统计|字符/.test(goal))
        throw Error('离线规则只提供字数统计模板。可编辑源码，或在桌面设置中接入模型。')
      replace(countProgram)
      return
    }
    const response = await online(goal, [], '', signal, () => {}, 'code')
    if (!signal.aborted) replace(sourceOnly(response.text))
  }
  async function collect(signal: AbortSignal) {
    const docs = []
    let bytes = 0
    if (!selected.length || selected.length > 50) throw Error('请先在文件中勾选 1–50 份文本')
    for (const path of selected) {
      signal.throwIfAborted()
      const { text } = await api.read(path, maxBytes())
      bytes += byteLength(text)
      if (bytes > 524288) throw Error('输入超过 512 KiB')
      docs.push({ path, text })
    }
    signal.throwIfAborted()
    copy(JSON.stringify(JSON.parse(programInput(JSON.stringify(docs))), null, 2))
  }
  async function save() {
    const name = await promptUser({
      title: '保存程序',
      field: '工作区相对路径',
      initial: join(desk().folder, '统计.js'),
      confirm: '查看预览',
    })
    if (!name) return
    if (!name.endsWith('.js')) throw Error('仅支持保存 .js 文件')
    await propose(
      makeProposal(
        '保存 JavaScript 程序',
        [{ kind: 'create', target: validPath(name), text: source }],
        'code',
      ),
    )
  }
  return (
    <div className="workbench fill scroll">
      <div className="row">
        <Braces />
        JavaScript · QuickJS / WebAssembly <span className="grow" />
        <small>{mode === 'offline' ? '离线模板' : labels[mode] + ' · 仅发送需求'}</small>
      </div>
      <div className="row">
        <input
          className="grow"
          aria-label="编程需求"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
        <button
          className="btn"
          disabled={!ready || !!busy || !goal}
          onClick={() => void act('生成中', generate)}
        >
          <WandSparkles />
          {mode === 'offline' ? '生成模板' : '生成程序'}
        </button>
      </div>
      <div className="panes">
        <div className="column">
          <div className="row">
            <b>源码</b>
            <span className="grow" />
            <button className="link" onClick={() => compare(!diff)}>
              {diff ? '返回编辑' : '查看差异'}
            </button>
            <button className="link" disabled={!!busy} onClick={() => replace('while (true) {}')}>
              超时示例
            </button>
          </div>
          {diff ? (
            <pre className="scroll">{lineDiff(base, source) || '暂无改动'}</pre>
          ) : (
            <textarea
              aria-label="程序源码"
              spellCheck={false}
              readOnly={!ready || !!busy}
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="生成程序，或在这里编写 JavaScript"
            />
          )}
        </div>
        <div className="column">
          <div className="row">
            <b>输入副本</b>
            <span className="grow" />
            <button
              className="link"
              disabled={!!busy}
              onClick={() => (selected.length ? void act('复制中', collect) : openApp('files'))}
            >
              <Files />
              {selected.length ? '复制所选 ' + selected.length + ' 份' : '选择文件'}
            </button>
          </div>
          <textarea
            aria-label="程序输入"
            spellCheck={false}
            value={input}
            onChange={(e) => copy(e.target.value)}
          />
        </div>
      </div>
      <div className="row">
        <button
          className="btn primary"
          disabled={!!busy || !source}
          onClick={() =>
            void act('运行中', async (signal) => output(await executeProgram(source, input, signal)))
          }
        >
          <Play />
          运行
        </button>
        {busy && (
          <button className="btn danger-text" onClick={() => controller.current?.abort()}>
            <Square />
            停止
          </button>
        )}
        <button
          className="btn"
          data-save=""
          aria-keyshortcuts="Control+S Meta+S"
          disabled={!!busy || !source}
          onClick={() => attempt(save)}
        >
          <Save />
          保存代码
        </button>
        <small>{busy || '1 秒 · 16 MiB · 输出各 16 Ki 字符'}</small>
      </div>
      <small>隔离运行，不可访问文件、网络或宿主接口。仅源码保留本地草稿，输入副本随窗口关闭清除。</small>
      <pre className="console scroll" aria-label="标准输出">
        {out.stdout || '标准输出'}
        {out.stderr && (
          <span role="alert" className="danger-text">
            {'\n' + out.stderr}
          </span>
        )}
      </pre>
    </div>
  )
}
