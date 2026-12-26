import { type WorkspaceAPI } from '../adapters/api'
import { basename, isNote, join, relativePath } from './files'
import { extract, ensureFolders, escapeMD, type Note } from './notes'
import { makeProposal, type RoleSummary } from './protocol'

export type Limits = { concurrency: number; seconds: number; calls: number }
export const defaultLimits: Limits = { concurrency: 3, seconds: 30, calls: 24 }
export type Pair = { number: number; question: string; answer: string; source: string }
export function verifyPairs(pairs: Pair[], count: number, paths: string[]) {
  if (
    pairs.length !== count ||
    pairs.some((p, i) => p.number !== i + 1 || !p.question || !p.answer || !paths.includes(p.source))
  )
    throw Error('校对失败：题号、答案、数量或引用来源不完整')
}
function writePairs(notes: Note[], count: number): Pair[] {
  const items = notes.flatMap((_, i) => [i, notes.length + i]).sort((a, b) => a - b)
  if (items.length < count) throw Error('离线规则每份文档最多生成两道题，请增加资料或减少题量')
  return items.slice(0, count).map((i) => {
    const n = notes[i % notes.length],
      recall = i < notes.length
    return {
      number: i + 1,
      source: n.path,
      question: recall
        ? n.question || '「' + n.title + '」的核心知识点是什么？'
        : '用自己的话说明「' + n.title + '」中与「' + n.point + '」有关的原理。',
      answer: recall
        ? n.summary || n.point
        : n.point + (n.summary && n.summary !== n.point ? '。' + n.summary : ''),
    }
  })
}
export function buildDrafts(pairs: Pair[], paths: string[], count: number, output: string) {
  verifyPairs(pairs, count, paths)
  const questions =
    '# 自测题\n\n' + pairs.map((p) => p.number + '. ' + escapeMD(p.question)).join('\n\n') + '\n'
  const answers =
    '# 答案与来源\n\n' +
    pairs
      .map(
        (p) =>
          p.number +
          '. ' +
          escapeMD(p.answer) +
          '\n\n   来源：[' +
          escapeMD(basename(p.source)) +
          '](' +
          relativePath(output, p.source) +
          ')',
      )
      .join('\n\n') +
    '\n'
  return { questions, answers }
}
export type QuizInput = {
  goal: string
  paths: string[]
  dest: string
  count: number
  limit: number
  limits: Limits
  signal: AbortSignal
}
export async function quiz(api: WorkspaceAPI, job: QuizInput, report: (roles: RoleSummary[]) => void) {
  const { paths, count, dest, limits } = job
  if (
    limits.concurrency < 1 ||
    limits.concurrency > 8 ||
    limits.seconds < 1 ||
    limits.seconds > 180 ||
    limits.calls < 1 ||
    limits.calls > 100
  )
    throw Error('协作限制无效')
  const roles: RoleSummary[] = []
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(Error('协作任务超时')), limits.seconds * 1000)
  const signal = AbortSignal.any([job.signal, timeout.signal])
  const check = () => signal.throwIfAborted()
  let calls = 0
  function countCall() {
    check()
    if (++calls > limits.calls) throw Error('已达到本次协作的调用上限')
  }
  function role(name: string, summary: string) {
    check()
    roles.push({ role: name, summary, status: 'running' })
    report(structuredClone(roles))
  }
  function done(summary: string) {
    check()
    Object.assign(roles.at(-1)!, { summary, status: 'done' })
    report(structuredClone(roles))
  }
  try {
    role('规划者', '核对题量、范围和输出目录')
    countCall()
    if (!paths.length || paths.length > 50 || paths.some((p) => !isNote(p)))
      throw Error('请显式选中 1–50 份 Markdown 或纯文本资料')
    if (count < 1 || count > 50 || !Number.isInteger(count)) throw Error('题量必须为 1–50')
    if (new Set(paths).size !== paths.length) throw Error('来源重复，请重新选择')
    const steps = await ensureFolders(api, dest)
    done(paths.length + ' 份资料 → ' + count + ' 道题，题目与答案分开')
    role('资料员', '读取所选文档')
    const notes: Note[] = []
    let cursor = 0
    async function worker() {
      while (cursor < paths.length) {
        const i = cursor++,
          path = paths[i]
        countCall()
        const doc = await api.read(path, job.limit)
        check()
        if (!doc.text.replace(/^#.*$/gm, '').trim()) throw Error('缺失可引用的正文：' + path)
        notes[i] = extract(doc)
      }
    }
    await new Promise<void>((resolve, reject) => {
      const abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      Promise.all(Array.from({ length: Math.min(limits.concurrency, paths.length) }, worker))
        .then(() => resolve(), reject)
        .finally(() => signal.removeEventListener('abort', abort))
    })
    done('已提取 ' + notes.length + ' 份来源：' + notes.map((n) => n.title).join('、'))
    role('撰写者', '依据标题、知识点和原文自测题编写')
    countCall()
    const pairs = writePairs(notes, count)
    done('已编写 ' + pairs.length + ' 组题目和参考答案')
    role('校对者', '检查题号、数量和原文链接')
    countCall()
    const answerPath = join(dest, '答案与来源.md')
    const { questions, answers } = buildDrafts(pairs, paths, count, answerPath)
    done('题号 1–' + count + ' 一一对应，' + pairs.length + ' 条引用均在授权范围内')
    steps.push(
      { kind: 'create', target: join(dest, '自测题.md'), text: questions },
      { kind: 'create', target: answerPath, text: answers },
    )
    const p = makeProposal(job.goal, steps, 'quiz')
    p.guards = notes.map(({ path, version }) => ({ path, version }))
    p.roles = roles
    return p
  } catch (e) {
    if (roles.length) {
      Object.assign(roles.at(-1)!, { status: job.signal.aborted ? 'cancelled' : 'failed' })
      report(roles)
    }
    timeout.abort()
    throw e
  } finally {
    clearTimeout(timer)
  }
}
