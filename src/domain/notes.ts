import { basename, join, parent, relativePath, validPath, type DocumentData } from './files'
import { makeProposal, type Operation, type Proposal } from './protocol'
import type { WorkspaceAPI } from '../adapters/api'

export type Note = {
  path: string
  version: string
  title: string
  point: string
  question: string
  summary: string
}
export function extract(doc: DocumentData): Note {
  const lines = doc.text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  const title =
    lines.find((s) => /^#\s/.test(s))?.replace(/^#\s+/, '') || basename(doc.path).replace(/\.[^.]+$/, '')
  const plain = lines
    .filter((l) => !l.startsWith('#'))
    .map((l) =>
      l
        .replace(/[*_`]/g, '')
        .replace(/^[-+>]\s*/, '')
        .trim(),
    )
  const knowledge = /^(知识点|要点|重点|摘要|核心概念)\s*[:：]\s*/
  const ask = /^(自测题|自测|问题|练习题)\s*[:：]\s*/
  const summary = plain.find((s) => !knowledge.test(s) && !ask.test(s)) ?? ''
  const point = plain.find((s) => knowledge.test(s))?.replace(knowledge, '') || summary || title
  return {
    path: doc.path,
    version: doc.version,
    title: title.slice(0, 160),
    point: point.slice(0, 400),
    summary: summary.slice(0, 600),
    question:
      plain
        .find((s) => ask.test(s))
        ?.replace(ask, '')
        .slice(0, 300) ?? '',
  }
}
export function escapeMD(s: string) {
  return s.replace(/[\\`*_[\]<>#~|!]/g, '\\$&')
}
export function indexText(notes: Note[], output: string, questions = false) {
  return (
    '# 复习索引\n\n' +
    notes
      .map((n, i) => {
        const link = '[' + escapeMD(n.title) + '](' + relativePath(output, n.path) + ')'
        const ask = questions
          ? '\n\n   自测：' + escapeMD(n.question || '如何解释「' + n.title + '」？')
          : ''
        return i + 1 + '. ' + link + ' — ' + escapeMD(n.point) + ask
      })
      .join('\n\n') +
    '\n'
  )
}
export async function ensureFolders(api: WorkspaceAPI, dest: string) {
  const ops: Operation[] = []
  let path = ''
  if (!dest) return ops
  validPath(dest)
  for (const name of dest.split('/')) {
    const next = join(path, name)
    const found = !ops.length && (await api.list(path)).find((f) => f.path === next)
    if (!found) ops.push({ kind: 'mkdir', target: next })
    else if (found.kind !== 'dir') throw Error(next + ' 不是目录')
    path = next
  }
  return ops
}
export type IndexRequest = {
  goal: string
  notes: Note[]
  dest: string
  move: boolean
  index: boolean
  skipped: string[]
  output?: string
  questions?: boolean
}
export async function buildIndex(api: WorkspaceAPI, r: IndexRequest) {
  if (!r.notes.length) throw Error('请至少选择一篇笔记')
  if (r.notes.length > 50) throw Error('最多处理 50 篇笔记，请缩小范围')
  const steps = await ensureFolders(api, r.dest)
  const output = r.output ?? join(r.dest, '复习索引.md')
  const mapped = r.notes.map((n) => {
    const target = join(r.dest, basename(n.path))
    if (r.move && n.path !== target) {
      steps.push({ kind: 'move', source: n.path, target, version: n.version })
      return { ...n, path: target }
    }
    return n
  })
  if (r.index)
    steps.push({ kind: 'create', target: output, text: indexText(mapped, output, r.questions) })
  if (!steps.length) throw Error('所选文件已在目标目录，无需移动')
  const p = makeProposal(r.goal, steps, r.move ? 'archive' : 'index')
  p.guards = r.notes.map(({ path, version }) => ({ path, version }))
  p.skipped = r.skipped
  return p
}
export function noteDestination(p: Proposal) {
  const output = p.steps.find((o) => o.kind === 'create')?.target
  const target = output ?? p.steps.find((o) => o.kind === 'move')?.target
  return { output, dest: parent(target ?? '') }
}
export async function reviseIndex(
  api: WorkspaceAPI,
  original: Proposal,
  included: string[],
  limit: number,
  alternate?: string,
) {
  if (!['archive', 'index', 'workflow'].includes(original.category)) throw Error('此任务不能自动重算')
  const { dest, output } = noteDestination(original)
  const old = original.steps.find((o) => o.kind === 'create')
  const notes: Note[] = []
  for (const path of included) notes.push(extract(await api.read(path, limit)))
  const p = await buildIndex(api, {
    goal: original.goal,
    notes,
    dest,
    move: original.category === 'archive',
    index: !!output,
    output: alternate ?? output,
    questions: old?.kind === 'create' && old.text.includes('\n   自测：'),
    skipped: [
      ...new Set([
        ...original.skipped,
        ...original.guards.map((g) => g.path).filter((path) => !included.includes(path)),
      ]),
    ],
  })
  const fresh = p.steps.find((o) => o.kind === 'create')
  if (original.category === 'workflow' && fresh && old)
    fresh.text = fresh.text.replace(/^# .*/, () => old.text.split('\n')[0])
  p.category = original.category
  p.roles = original.roles.map((role) =>
    role.role === '提取标题' ? { ...role, summary: notes.map((n) => n.title).join('、') } : role,
  )
  return p
}
