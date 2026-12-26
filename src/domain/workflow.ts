import { z } from 'zod'
import { type WorkspaceAPI } from '../adapters/api'
import { isNote, join, uid, validPath } from './files'
import { extract, buildIndex, type Note } from './notes'

export const ports = {
  select: { label: '选择文件', from: '', to: '文件', field: '来源目录或 @选中', value: '收件箱' },
  filter: { label: '按条件过滤', from: '文件', to: '文件', field: '文件名包含', value: '.md' },
  extract: { label: '提取标题', from: '文件', to: '笔记', field: '', value: '' },
  index: { label: '生成索引', from: '笔记', to: '草稿', field: '索引标题', value: '每周学习笔记' },
  confirm: { label: '等待确认', from: '草稿', to: '确认', field: '', value: '' },
  write: {
    label: '写入文件',
    from: '确认',
    to: '结果',
    field: '输出相对路径',
    value: '学习/每周学习笔记.md',
  },
  notify: { label: '通知', from: '结果', to: '', field: '通知内容', value: '本周学习索引已生成' },
} as const
export type NodeType = keyof typeof ports
export const nodeTypes = Object.keys(ports) as NodeType[]
export const maxNodes = 16
const schema = z.strictObject({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(60),
  nodes: z
    .array(
      z.strictObject({
        id: z.string().min(1),
        type: z.enum(nodeTypes),
        x: z.number().min(0).max(3000),
        y: z.number().min(0).max(3000),
        value: z.string().max(500),
      }),
    )
    .max(maxNodes),
  edges: z.array(z.strictObject({ from: z.string().min(1), to: z.string().min(1) })).max(maxNodes),
})
export type Workflow = z.infer<typeof schema>
export type Node = Workflow['nodes'][number]
export function makeNode(type: NodeType, x: number, y: number): Node {
  return { id: uid(), type, x, y, value: ports[type].value }
}
export function template() {
  const nodes = nodeTypes.map((type, i) => makeNode(type, 36 + (i % 2) * 130, 25 + i * 106))
  return {
    id: uid(),
    name: '整理每周学习笔记',
    nodes,
    edges: nodes.slice(1).map((n, i) => ({ from: nodes[i].id, to: n.id })),
  }
}
// Saved drafts may be incomplete. Structural errors must still be rejected
// before drawing the canvas, including broken references and duplicate IDs.
export function readWorkflow(value: unknown): Workflow {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw Error('工作流格式无效，请检查名称、参数与节点数量')
  const { nodes, edges } = parsed.data
  const ids = new Set(nodes.map((n) => n.id))
  if (ids.size !== nodes.length) throw Error('节点编号重复')
  if (edges.some((e) => !ids.has(e.from) || !ids.has(e.to))) throw Error('连接的节点不存在')
  return parsed.data
}
export function validateWorkflow(flow: Workflow): Node[] {
  const { nodes, edges } = readWorkflow(flow)
  const lookup = new Map(nodes.map((n) => [n.id, n])),
    out = new Map<string, string>(),
    input = new Set<string>()
  for (const edge of edges) {
    if (out.has(edge.from) || input.has(edge.to)) throw Error('当前版本每个端口只能连接一次')
    out.set(edge.from, edge.to)
    input.add(edge.to)
  }
  for (const node of nodes) {
    const visited = new Set<string>()
    let id: string | undefined = node.id
    while (id) {
      if (visited.has(id)) throw Error('存在循环依赖，请断开回路')
      visited.add(id)
      id = out.get(id)
    }
  }
  for (const { from, to } of edges) {
    const a = ports[lookup.get(from)!.type],
      b = ports[lookup.get(to)!.type]
    if (!a.to || a.to !== b.from) throw Error(a.label + ' → ' + b.label + ' 类型不匹配')
  }
  if (nodes.some((n) => ports[n.type].from && !input.has(n.id))) throw Error('缺少输入，请连接所有节点')
  const ordered: Node[] = []
  let node = nodes.find((n) => n.type === 'select')
  while (node) {
    ordered.push(node)
    const next = out.get(node.id)
    node = next ? lookup.get(next) : undefined
  }
  if (!ordered.length || ordered.length !== nodes.length || !ordered.some((n) => n.type === 'write'))
    throw Error('需要一条完整路径，包括选择、提取、索引、确认和写入')
  for (const n of ordered)
    if (ports[n.type].field && n.type !== 'filter' && !n.value.trim())
      throw Error(ports[n.type].label + ' 缺少参数')
  return ordered
}
export async function trial(
  api: WorkspaceAPI,
  flow: Workflow,
  selection: string[],
  limit: number,
  questions = false,
) {
  const nodes = validateWorkflow(flow)
  const source = nodes[0].value
  const all =
    source === '@选中'
      ? selection
      : (await api.list(source === '/' ? '' : validPath(source)))
          .filter((f) => f.kind === 'file')
          .map((f) => f.path)
  const filters = nodes.filter((n) => n.type === 'filter')
  const paths = all.filter(
    (p) =>
      isNote(p) &&
      filters.every((f) => p.split('/').at(-1)!.toLowerCase().includes(f.value.toLowerCase())),
  )
  if (!paths.length || paths.length > 50) throw Error('过滤后需要 1–50 份文本，请调整来源或筛选条件')
  const notes: Note[] = []
  for (const path of paths) notes.push(extract(await api.read(path, limit)))
  const output = validPath(nodes.find((n) => n.type === 'write')!.value)
  if (!/\.md$/i.test(output)) throw Error('索引应使用 .md 文件名')
  const dest = join(...output.split('/').slice(0, -1))
  if ((await api.list(dest).catch(() => [])).some((f) => f.path === output))
    throw Error(output + ' 已存在，请更改输出路径')
  const title = nodes.find((n) => n.type === 'index')!.value
  if (title.includes('\n') || title.includes('\r')) throw Error('标题应为单行')
  const p = await buildIndex(api, {
    goal: flow.name,
    notes,
    dest,
    output,
    move: false,
    index: true,
    skipped: all.filter((f) => !paths.includes(f)),
    questions,
  })
  p.category = 'workflow'
  const create = p.steps.find((s) => s.kind === 'create')!
  create.text = create.text.replace('# 复习索引', () => '# ' + title)
  p.roles = nodes.map((n) => ({
    role: ports[n.type].label,
    summary: n.type === 'extract' ? notes.map((note) => note.title).join('、') : n.value || '确认后继续',
    status: ['confirm', 'write', 'notify'].includes(n.type) ? 'pending' : 'done',
  }))
  return p
}
