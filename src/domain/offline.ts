import type { WorkspaceAPI } from '../adapters/api'
import type { Task, Proposal } from './protocol'
import { basename, isNote, validPath, type DocumentRef } from './files'
import { buildIndex, extract, type Note } from './notes'

export const demo =
  '把收件箱里的三份网络笔记移到「学习/计算机网络」，生成一份带原文链接的复习索引，先给我看改动。'
export type FolderQuestion = { request: string; folder: string; selected: string[] }
export type Context = {
  previous?: FolderQuestion
  folder: string
  selected: string[]
  maxBytes: number
  signal: AbortSignal
  questions?: boolean
}
export type Reply = {
  text: string
  disclosure?: string
  askFolder?: FolderQuestion
  proposal?: Proposal
  open?: string
  files?: string[]
  task?: Task
  tasks?: boolean
}
// Parse only the request. Folder names and note bodies never introduce commands.
const toFolder =
  /(?:转移到|移(?:动|入)?到|移动至|转到|移入|放到|放进|归档(?:到|至|进)|整理(?:到|至)|存到|保存到|放入|挪到|搬到|归入|移至|收进|分类到|转入)/

// Keep offsets into the original request, but never read a quoted path as an action.
function commandText(q: string) {
  return q.replace(/[「『“"《][^」』”"》]+[」』”"》]/g, (s) => ' '.repeat(s.length))
}

const targetEnd = /\s|，|。|；|,|;|！|？|并且?|然后|同时|再生成|后生成|但(?:是)?(?=不|别|无需)/
const negative =
  /不要|不用|不需要|不必|无需|无须|不想|不允许|禁止|(?<![识分区特个])别|勿|避免|不\s*(?:再)?(?:做|建|生成|制作|创建|新建|添加|建立)?(?:复习)?\s*$/

export function noteActions(q: string) {
  let text = commandText(q)
  const to = toFolder.exec(text)
  if (to) {
    const from = to.index + to[0].length
    const name = text.slice(from).split(targetEnd, 1)[0]
    text = text.slice(0, from) + ' ' + text.slice(from + name.length)
  }
  const requested = new Set<'move' | 'index'>()
  const excluded = new Set<'move' | 'index'>()
  const actions =
    /(索引|目录清单|链接清单|汇总)|归档|移动|挪到|移到|移入|放进|转移到|放到|整理到|整理至|移至|放入|转到|搬到|归入|收进|转入|分类/g
  let start = 0
  let denied = false
  for (const match of text.matchAll(actions)) {
    // Share a negation across a list ("不移动或生成索引"), never across independent clauses.
    const between = text.slice(start, match.index)
    const prefix = between.split(/[，。；,;！？\n]|但是|然后/).at(-1) ?? ''
    denied =
      negative.test(prefix) ||
      (denied &&
        /^(?:原?文件|笔记)?\s*(?:或(?:者)?|和|、|及|以及|并且?)\s*(?:生成|创建|新建)?$/.test(between))
    const action = match[1] ? 'index' : 'move'
    if (denied) excluded.add(action)
    else requested.add(action)
    start = match.index + match[0].length
  }
  return {
    move: requested.has('move'),
    index: requested.has('index'),
    forbidMove: excluded.has('move'),
    forbidIndex: excluded.has('index'),
    conflict: [...requested].some((action) => excluded.has(action)),
    onlyNegative: excluded.size > 0 && !requested.size,
  }
}

export function destination(q: string) {
  const action =
    toFolder.exec(commandText(q)) ??
    /(?:归档|整理|移动|放|移|挪)(?:[^，。；,;]{1,100}?(?:文档|笔记|资料|文件))?(?:到|至)/.exec(q) ??
    /归档(?=\s*[「『“"《])/.exec(q)
  if (!action) return
  const rest = q.slice(action.index + action[0].length).replace(/^\s*(?:文件夹|目录)?\s*/, '')
  const quoted = rest.match(/^[「『“"《]([^」』”"》]+)[」』”"》]/)?.[1]
  const target = quoted ?? rest.split(targetEnd, 1)[0].replace(/(?<!根)(?:目录|文件夹)$/, '')
  if (target === '根目录' || target === '/') return ''
  if (
    !target ||
    (!quoted && /^(这些|所选|选中|所有|我的|并|一下|生成|该|那里|合适的|指定的)/.test(target))
  )
    return
  return validPath(target.replace(/\/$/, ''))
}

function sourcePhrase(q: string) {
  const target = toFolder.exec(commandText(q))
  return target ? q.slice(0, target.index) : q
}
export function sourceFolder(q: string, fallback: string) {
  const source = sourcePhrase(q)
  const match = source.match(
    /(?:(?:请帮我|帮我|请|麻烦你?)?只?(?:把|将|从|整理|在|归档|给|为)|^)\s*(?:[「『“"《]([^」』”"》]+)[」』”"》]|([^「」『』《》“”"\\，,。；;！\s]+?))(?:目录|文件夹)?(?:里|中|下)(?:的)?/,
  )
  if (match?.[1]) return match[1] === '根目录' ? '' : validPath(match[1])
  const path = match?.[2]
  if (path === '根目录' || (path === '根' && source.includes('根目录'))) return ''
  if (path && !/^(当前|这里|选|所选|目|选定|选中|这几|我选)/.test(path)) return validPath(path)
  if (source.includes('收件箱')) return '收件箱'
  return fallback
}

const digits: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}
export function readCount(raw: string) {
  if (/^\d+$/.test(raw)) return Number(raw)
  if (raw.includes('十')) {
    const [left, right] = raw.split('十')
    return (left ? digits[left] : 1) * 10 + (right ? digits[right] : 0)
  }
  return digits[raw]
}

export function noteCount(q: string) {
  const raw = sourcePhrase(q).match(
    /(\d+|[零一二两三四五六七八九十]+)\s*(?:份|篇|个)\s*(?=[^，。；、,;]{0,20}(?:笔记|文章|资料|文档|文件))/,
  )?.[1]
  return raw ? readCount(raw) : undefined
}

export function topicOf(q: string) {
  const subject = sourcePhrase(q)
  const explicit = subject.match(
    /(?:关于|主题(?:为|是)?)\s*[「『“"《]?([\p{L}\p{N}+#-]{1,20}?)(?:[」』”"》]|相关|的?(?:笔记|文章|资料|文档|文件)|$)/u,
  )?.[1]
  if (explicit) return explicit
  const clause =
    subject
      .split(
        /(?:里的|中的|下的|里|下|全部|所有|[零一二两三四五六七八九十\d]+\s*(?:篇|份|个)|将|把|归档|整理|所选的?|选择的?|选定的?|选中的?|收件箱)/,
      )
      .at(-1) ?? ''
  const s = clause
    .trim()
    .match(
      /^[「『“"《]?([\p{L}\p{N}+#-]{1,20}?)[」』”"》]?(?:相关的?|类的?|的)?(?:笔记|文章|资料|文档|文件)/u,
    )?.[1]
  if (
    !s ||
    (negative.test(s) && /移|归档|整理/.test(s)) ||
    /^(这些|所选|选中|选择|所有|全部|我的|当前|的|选中的|这几份|选定的|工作区|给|为|用|从|几份|这几|上述|本周|这批|我|请|根据|帮我)/.test(
      s,
    )
  )
    return ''
  return s
}
function relevant(n: Note, topic: string, raw: string) {
  const haystack = [n.title, n.point, n.path, raw].join(' ').toLowerCase()
  if (topic === '网络')
    return /网络|三次握手|域名解析|租约|路由|交换机|协议栈|子网|网关|端口|以太网|套接字|tcp|udp|dns|dhcp|http|ipv[46]|icmp|arp\b|osi\b|socket/i.test(
      haystack,
    )
  return !topic || haystack.includes(topic.toLowerCase())
}
export async function findFiles(api: WorkspaceAPI, q: string, signal: AbortSignal, root = '') {
  const queue = [root],
    matches: DocumentRef[] = []
  for (let i = 0; i < Math.min(150, queue.length); i++) {
    signal.throwIfAborted()
    const entries = await api.list(queue[i])
    for (const f of entries) {
      if (f.kind === 'dir') queue.push(f.path)
      if (basename(f.path).toLowerCase().includes(q.toLowerCase()) || f.path === q) matches.push(f)
      if (matches.length >= 50) return matches
    }
  }
  return matches
}
export async function offline(api: WorkspaceAPI, q: string, c: Context): Promise<Reply> {
  q = q.trim()
  c.signal.throwIfAborted()
  const command = commandText(q)
  if (/撤销|撤回|还原上次/.test(command)) {
    const task = (await api.tasks()).find(
      (t) => t.status === 'done' && (!q.includes('归档') || t.proposal.category === 'archive'),
    )
    return { text: task ? '找到可撤销的任务，请核对具体改动并确认。' : '没有找到可撤销的任务。', task }
  }
  if (/任务|进度|历史记录/.test(command) && !/移到|归档|索引/.test(command)) {
    const tasks = await api.tasks()
    return {
      text: tasks.length
        ? '工作区共有 ' + tasks.length + ' 条任务，最近一项为「' + tasks[0].proposal.goal + '」。'
        : '当前工作区还没有任务记录。',
      tasks: true,
    }
  }
  const search = q.match(
    /^(?:请|帮我|请帮我)?\s*(查找|查一查|找出|找一下|搜索|搜一下|搜|打开|查看|读一下|阅读)\s*(?:文件|笔记)?\s*(.*)$/,
  )
  if (search || (isNote(q) && !/归档|移到|移动/.test(q))) {
    const keyword = (search?.[2] ?? q).replace(/[「」“”"?？。]/g, '').trim()
    if (!keyword) return { text: '要查找什么文件？例如「查找 DNS」。' }
    const open = !search || /打开|查看|读/.test(search[1])
    const matches = c.selected.length
      ? c.selected.filter((p) => p.toLowerCase().includes(keyword.toLowerCase()))
      : (await findFiles(api, keyword, c.signal)).filter((f) => f.kind === 'file').map((f) => f.path)
    if (open && matches.length === 1) return { text: '已找到 ' + matches[0] + '。', open: matches[0] }
    return {
      text: matches.length
        ? '找到 ' + matches.length + ' 份文件，请选择要打开的文件。'
        : '未找到「' + keyword + '」，请检查文件名或上下文范围。',
      files: matches,
    }
  }
  let answer: string | undefined
  if (c.previous) {
    const reply =
      q.match(
        /^(?:目标(?:目录)?(?:是|为|：)?|放到|移到|就放在)?\s*[「“"]([^」”"]+)[」”"]\s*[。！]?$/,
      )?.[1] ??
      (/^(?:[\p{L}\p{N}_. -]+\/)+[\p{L}\p{N}_. -]+$/u.test(q) || q === '根目录' ? q : undefined)
    if (reply) {
      const prior = c.previous
      if (
        prior.folder !== c.folder ||
        prior.selected.length !== c.selected.length ||
        prior.selected.some((p) => !c.selected.includes(p))
      )
        return { text: '文件范围已变化。请核对当前选择后，重新描述归档目标。' }
      answer = reply === '根目录' ? '' : validPath(reply)
      q = prior.request
    }
  }
  const request = answer === undefined ? command : commandText(q)
  const actions = noteActions(q)
  if (actions.conflict)
    return { text: '同一操作既被要求又被排除，未生成改动。请说明只移动、只生成索引，还是两项都做。' }
  if (actions.onlyNegative) return { text: '已排除指定操作，未生成改动。' }
  const index = actions.index
  const move = actions.move || (answer !== undefined && !actions.forbidMove)
  if (move || index || /整理/.test(request)) {
    const dest = actions.forbidMove ? undefined : (answer ?? destination(q))
    if (dest === undefined && (move || !index))
      return {
        text: '要把笔记放到哪个目录？可直接回复「学习/计算机网络」，也可以输入新的任务。',
        askFolder: { request: q, folder: c.folder, selected: [...c.selected] },
      }
    if (!c.selected.length && /所选|选中|勾选|选定的/.test(request))
      return { text: '请先在文件中勾选要处理的笔记，再点「交给助手」。' }
    const source = sourceFolder(q, c.folder)
    const paths = c.selected.length
      ? c.selected
      : (await api.list(source)).filter((f) => f.kind === 'file').map((f) => f.path)
    const topic = topicOf(q)
    const notes: Note[] = [],
      skipped: string[] = []
    if (paths.filter(isNote).length > 50) throw Error('候选文件超过 50 份，请先在文件中缩小选择范围')
    let total = 0
    for (const path of paths) {
      c.signal.throwIfAborted()
      if (!isNote(path)) {
        skipped.push(path)
        continue
      }
      const doc = await api.read(path, c.maxBytes)
      total += doc.size
      if (total > 8388608) throw Error('此次读取超过 8 MiB，请减少选择的文件')
      const n = extract(doc)
      if (!relevant(n, topic, doc.text)) {
        skipped.push(path)
        continue
      }
      notes.push(n)
    }
    if (!notes.length)
      return {
        text:
          '没有匹配' +
          (topic ? '「' + topic + '」' : '') +
          '的笔记。请在文件中勾选 Markdown 或纯文本再试。',
      }
    c.signal.throwIfAborted()
    const wanted = noteCount(q)
    if (wanted !== undefined && notes.length !== wanted) {
      return {
        text:
          '你指定了 ' +
          wanted +
          ' 份，但当前范围有 ' +
          notes.length +
          ' 份匹配。请在文件中勾选需要的笔记，或修改数量后再试。',
        files: notes.map((n) => n.path),
      }
    }
    const proposal = await buildIndex(api, {
      goal: answer === undefined ? q : q + ' · 目标「' + (answer || '根目录') + '」',
      notes,
      dest: dest ?? source,
      move,
      index,
      skipped,
      questions: c.questions,
    })
    return {
      text:
        '已从' +
        (c.selected.length ? '所选项目' : '「' + (source || '根目录') + '」') +
        '识别 ' +
        notes.length +
        ' 份' +
        topic +
        '笔记，跳过 ' +
        skipped.length +
        ' 份。请检查路径和预览，确认前不会写入。',
      proposal,
    }
  }
  return {
    text: '当前使用离线规则。你可以说「查找 DNS」「打开 TCP.md」「把选中的笔记移到「学习」并生成索引」「查看任务」或「撤销上次归档」。',
  }
}
