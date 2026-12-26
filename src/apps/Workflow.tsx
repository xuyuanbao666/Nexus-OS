import { useEffect, useState } from 'react'
import {
  FolderOpen,
  Filter,
  Heading,
  NotebookTabs,
  ShieldCheck,
  Save,
  Bell,
  Copy,
  Play,
  FlaskConical,
  Trash2,
  Unplug,
  GripVertical,
  Plus,
} from 'lucide-react'
import { api } from '../adapters'
import {
  ports,
  maxNodes,
  readWorkflow,
  trial,
  template,
  makeNode,
  nodeTypes,
  type Node,
  type NodeType,
  type Workflow as Flow,
} from '../domain/workflow'
import { errorText, uid } from '../domain/files'
import { type Proposal } from '../domain/protocol'
import { desk, attempt, notify, promptUser, maxBytes } from '../shell/store'
import { preferences, relevantMemories } from '../shell/preferences'
import { propose } from '../shell/taskStore'
import { IconButton, Modal } from '../ui/common'
import { SafeMarkdown } from './Notes'
import '../ui/flow.css'

const icons = {
  select: FolderOpen,
  filter: Filter,
  extract: Heading,
  index: NotebookTabs,
  confirm: ShieldCheck,
  write: Save,
  notify: Bell,
}
function Canvas({
  flow,
  set,
  selected,
  pick,
}: {
  flow: Flow
  set: (v: Flow) => void
  selected?: Node
  pick: (id: string) => void
}) {
  const [wiring, wire] = useState(''),
    [drag, dragging] = useState<{ x: number; y: number; node: Node }>()
  const width = Math.max(402, ...flow.nodes.map((n) => n.x + 224)),
    height = Math.max(414, ...flow.nodes.map((n) => n.y + 114))
  function connect(to: string) {
    if (!wiring || !flow.nodes.some((n) => n.id === wiring)) {
      wire('')
      return notify('先点击起始节点的输出端口')
    }
    if (wiring === to) return notify('不能连接自身')
    if (flow.edges.some((l) => l.from === wiring || l.to === to)) return notify('端口已连接，请先断开')
    set({ ...flow, edges: [...flow.edges, { from: wiring, to }] })
    wire('')
  }
  return (
    <div className="flow-canvas scroll grow">
      <div
        style={{ width, height, position: 'relative' }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const key = e.dataTransfer.getData('application/nexus-node') as NodeType
          if (!nodeTypes.includes(key)) return
          const box = e.currentTarget.getBoundingClientRect()
          const node = makeNode(
            key,
            Math.min(3000, Math.max(0, e.clientX - box.left - 94)),
            Math.min(3000, Math.max(12, e.clientY - box.top - 34)),
          )
          set({ ...flow, nodes: [...flow.nodes, node] })
          pick(node.id)
        }}
      >
        <svg width={width} height={height} className="wires" aria-hidden="true">
          {flow.edges.map((edge) => {
            const a = flow.nodes.find((n) => n.id === edge.from),
              b = flow.nodes.find((n) => n.id === edge.to)
            if (!a || !b) return null
            const x = a.x + 98,
              y = a.y + 70,
              xx = b.x + 98,
              yy = b.y
            return (
              <path
                key={edge.from}
                d={`M${x} ${y} C${x} ${y + 36} ${xx} ${yy - 36} ${xx} ${yy}`}
                stroke="currentColor"
                fill="none"
                strokeWidth="2"
              />
            )
          })}
        </svg>
        {flow.nodes.map((node) => {
          const Type = icons[node.type],
            meta = ports[node.type]
          return (
            <div
              key={node.id}
              style={{ left: node.x, top: node.y }}
              className={'flow-node ' + (node === selected ? 'chosen' : '')}
            >
              {meta.from && (
                <button
                  className="port inlet"
                  aria-label={meta.label + ' 输入'}
                  onClick={() => connect(node.id)}
                />
              )}
              <button
                className="flow-card"
                onClick={() => pick(node.id)}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  dragging({ x: e.clientX, y: e.clientY, node })
                  pick(node.id)
                }}
                onPointerUp={() => dragging(undefined)}
                onPointerCancel={() => dragging(undefined)}
                onPointerMove={(e) => {
                  if (drag?.node.id !== node.id) return
                  const x = Math.min(3000, Math.max(4, e.clientX - drag.x + drag.node.x)),
                    y = Math.min(3000, Math.max(12, e.clientY - drag.y + drag.node.y))
                  set({ ...flow, nodes: flow.nodes.map((n) => (n === node ? { ...node, x, y } : n)) })
                }}
              >
                <span className="row">
                  <Type />
                  {meta.label}
                  <GripVertical />
                </span>
                <small className="truncate">{node.value || meta.from + ' → ' + meta.to}</small>
              </button>
              {meta.to && (
                <button
                  className={'port outlet ' + (wiring === node.id ? 'wiring' : '')}
                  aria-label={meta.label + ' 输出'}
                  onClick={() => wire(wiring === node.id ? '' : node.id)}
                />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
export function Workflow() {
  const [flow, edit] = useState<Flow>(template),
    [saved, remember] = useState<Flow[]>([]),
    [id, pick] = useState('')
  const [preview, show] = useState<Proposal>(),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [ready, loaded] = useState(false),
    [dirty, mark] = useState(false)
  useEffect(() => {
    attempt(async () => {
      try {
        const savedFlows = (await api.get<Flow[]>('workflows')) ?? []
        const stored = savedFlows.map(readWorkflow)
        remember(stored)
        if (stored.length) edit(stored[0])
        const draft = await api.get<Flow>('workflowDraft')
        if (draft) {
          edit(readWorkflow(draft))
          mark(true)
        }
      } catch (e) {
        fail(errorText(e))
      } finally {
        loaded(true)
      }
    })
  }, [])
  const selected = flow.nodes.find((n) => n.id === id)
  function set(next: Flow, modified = true) {
    if (next.nodes.length > maxNodes) return fail('每个工作流最多 ' + maxNodes + ' 个节点')
    edit(next)
    mark(modified)
    fail('')
    attempt(() =>
      api.put('workflowDraft', modified ? { ...next, name: next.name.trim() || '未命名工作流' } : null),
    )
  }
  async function switchFlow(key: string) {
    if (
      dirty &&
      !(await promptUser({
        title: '切换工作流？',
        description: '尚未保存的流程修改将丢失。',
        confirm: '放弃修改',
        danger: true,
      }))
    )
      return
    set(
      saved.find((f) => f.id === key) ??
        (key === 'new' ? { name: '新工作流', id: uid(), nodes: [], edges: [] } : template()),
      false,
    )
    pick('')
  }
  function add(type: NodeType) {
    const node = makeNode(type, 36, Math.min(3000, Math.max(25, ...flow.nodes.map((n) => n.y + 106))))
    set({ ...flow, nodes: [...flow.nodes, node] })
    pick(node.id)
    requestAnimationFrame(() =>
      document.querySelector('.flow-node.chosen')?.scrollIntoView({ block: 'nearest' }),
    )
  }
  function disconnect(remove = false) {
    set({
      ...flow,
      nodes: flow.nodes.filter((n) => !remove || n.id !== id),
      edges: flow.edges.filter((e) => e.from !== id && e.to !== id),
    })
    if (remove) pick('')
  }
  async function save(copy = false) {
    if (!flow.name.trim()) throw Error('请输入流程名称')
    const next = readWorkflow(
      copy ? { ...flow, id: uid(), name: flow.name.slice(0, 57) + ' 副本' } : flow,
    )
    const list = [next, ...saved.filter((s) => s.id !== next.id)]
    await api.put('workflows', list)
    remember(list)
    set(next, false)
    notify('工作流已保存')
  }
  async function run(write: boolean) {
    wait(true)
    fail('')
    try {
      const questions = relevantMemories(preferences().memories, desk().workspace.id).length > 0
      const p = await trial(api, flow, desk().selected, maxBytes(), questions)
      if (write) await propose(p)
      else show(p)
    } catch (e) {
      fail(errorText(e))
    } finally {
      wait(false)
    }
  }
  if (!ready) return <div className="empty">正在载入工作流…</div>
  return (
    <div className="fill column flows">
      <div className="bar">
        <select
          aria-label="工作流列表"
          value={saved.some((f) => f.id === flow.id) ? flow.id : ''}
          onChange={(e) => {
            const key = e.target.value
            attempt(() => switchFlow(key))
          }}
        >
          <option value="" disabled>
            未保存
          </option>
          <option value="template">每周学习模板</option>
          <option value="new">空白流程</option>
          {saved.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        <input
          className="grow"
          aria-label="工作流名称"
          value={flow.name}
          maxLength={60}
          onChange={(e) => set({ ...flow, name: e.target.value })}
        />
        <IconButton
          label="保存工作流"
          data-save=""
          aria-keyshortcuts="Control+S Meta+S"
          onClick={() => attempt(() => save())}
        >
          <Save className={dirty ? 'dirty-save' : undefined} />
        </IconButton>
        <IconButton label="复制工作流" onClick={() => attempt(() => save(true))}>
          <Copy />
        </IconButton>
        <button className="btn" disabled={busy} onClick={() => void run(false)}>
          <FlaskConical />
          试运行
        </button>
        <button className="btn primary" disabled={busy} onClick={() => void run(true)}>
          <Play />
          执行
        </button>
      </div>
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      <div className="flow-work grow">
        <aside className="scroll">
          {selected && (
            <div className="inspector">
              <b>{ports[selected.type].label}</b>
              {ports[selected.type].field && (
                <label className="field">
                  {ports[selected.type].field}
                  <input
                    value={selected.value}
                    maxLength={500}
                    onChange={(e) =>
                      set({
                        ...flow,
                        nodes: flow.nodes.map((n) =>
                          n === selected ? { ...n, value: e.target.value } : n,
                        ),
                      })
                    }
                  />
                </label>
              )}
              <div className="row">
                <button className="link" onClick={() => disconnect()}>
                  <Unplug />
                  断开
                </button>
                <button
                  className="link danger-text"
                  onClick={() =>
                    attempt(async () => {
                      if (
                        await promptUser({
                          title: '删除节点和相关连线？',
                          confirm: '删除',
                          danger: true,
                        })
                      )
                        disconnect(true)
                    })
                  }
                >
                  <Trash2 />
                  删除
                </button>
              </div>
              <hr />
            </div>
          )}
          <h4>拖入或点选节点</h4>
          {nodeTypes.map((type) => {
            const Icon = icons[type]
            return (
              <button
                draggable
                onDragStart={(e) => e.dataTransfer.setData('application/nexus-node', type)}
                key={type}
                onClick={() => add(type)}
              >
                <Icon />
                {ports[type].label}
                <Plus />
              </button>
            )
          })}
          <p className="desc">从节点下方的输出点连接到下一个节点的输入点。试运行不写文件。</p>
        </aside>
        <Canvas key={flow.id} flow={flow} set={set} selected={selected} pick={pick} />
      </div>
      {preview && (
        <Modal title="试运行 · 尚未写入" close={() => show(undefined)} wide>
          <p className="desc">
            {preview.guards.length} 份来源 · 跳过 {preview.skipped.length} 项
          </p>
          {preview.steps.map((op) => (
            <div key={op.target}>
              <p className="path">新建 · {op.target}</p>
              {op.kind === 'create' && <SafeMarkdown value={op.text} />}
            </div>
          ))}
          <footer className="actions">
            <button className="btn" onClick={() => show(undefined)}>
              结束试运行
            </button>
          </footer>
        </Modal>
      )}
    </div>
  )
}
