import type { WorkspaceAPI } from '../adapters/api'
import type { Task, Proposal } from './protocol'
import { basename, isNote, validPath, type DocumentRef } from './files'
import { buildIndex, extract, type Note } from './notes'

export const demo =
  '把收件箱里的三份网络笔记移到「学习/计算机网络」，生成一份带原文链接的复习索引，先给我看改动。'
export type Context = {
  folder: string
  selected: string[]
  maxBytes: number
  signal: AbortSignal
  questions?: boolean
}
export type Reply = {
  text: string
  proposal?: Proposal
  open?: string
  files?: string[]
  task?: Task
  tasks?: boolean
}
export function destination(q: string) {
  const match = q.match(
    /(?:移(?:动|入)?到|转到|移入|放到|放进|归档(?:到|至|进)?|整理到|移动至|存到|保存到|放入|挪到|转移到)\s*(?:文件夹|目录)?\s*(?:[「『“"《]([^」』”"》]+)[」』”"》]|([^\s，。；,;]+))/,
  )
  const s = (match?.[1] ?? match?.[2])?.replace(/(?:目录|文件夹)$/, '').replace(/\/$/, '')
  if (s && /^(这些|所选|选中|所有|我的|.*笔记|并|一下|生成|文件$)/.test(s) && !s.includes('/')) return
  if (s === '根目录') return ''
  return s ? validPath(s) : undefined
}
export function sourceFolder(q: string, fallback: string) {
  if (q.includes('收件箱')) return '收件箱'
  const s = q.match(
    /(?:把|将|从|整理|在)\s*[「“"]?([^」”"\\，, ]+?)[」”"]?(?:目录|文件夹)?(?:里|中|下)(?:的)?/,
  )?.[1]
  if (!s || /^(当前|这里|选|所选|目|选定|选中)/.test(s)) return fallback
  return validPath(s)
}
export function topicOf(q: string) {
  if (/网络(?:相关的?|类的?)?(?:笔记|资料|文档)|关于网络/.test(q)) return '网络'
  const s =
    q.match(
      /(?:关于|主题(?:为|是)?|[「“"])([\u4e00-\u9fa5a-zA-Z0-9]{1,20}?)(?:[」”"]|的?(?:笔记|资料|文档))/,
    )?.[1] ??
    q.match(
      /(?:份|篇|里的|中的|下的|全部|所有|归档|整理)([\u4e00-\u9fa5a-zA-Z0-9]{1,16}?)(?:相关的?|类的?)?(?:笔记|资料|文档)/,
    )?.[1]
  return s && !/^(这些|所选|选中|选择|所有|全部|我的|当前|的|学习|选中的|这几份|选定的|工作区)/.test(s)
    ? s
    : ''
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
  if (/撤销|撤回|还原上次/.test(q)) {
    const task = (await api.tasks()).find(
      (t) => t.status === 'done' && (!q.includes('归档') || t.proposal.category === 'archive'),
    )
    return { text: task ? '找到可撤销的任务，请核对具体改动并确认。' : '没有找到可撤销的任务。', task }
  }
  if (/任务|进度|历史记录/.test(q) && !/移到|归档|索引/.test(q)) {
    const tasks = await api.tasks()
    return {
      text: tasks.length
        ? '工作区共有 ' + tasks.length + ' 条任务，最近一项为「' + tasks[0].proposal.goal + '」。'
        : '当前工作区还没有任务记录。',
      tasks: true,
    }
  }
  const index = /索引|目录清单|链接清单|汇总/.test(q)
  const move = /归档|移动|挪到|移到|移入|放进|转移到|放到|整理到|放入|转到|分类/.test(q)
  if (move || index || /整理/.test(q)) {
    const dest = destination(q)
    if (dest === undefined && (move || !index))
      return {
        text: '要把笔记放到哪个目录？请补充相对路径，例如「把选中的笔记移到「学习/计算机网络」并生成索引」。',
      }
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
    const proposal = await buildIndex(api, {
      goal: q,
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
  const search = q.match(
    /^(?:请|帮我|请帮我)?\s*(查找|查一查|找出|找一下|搜索|搜一下|搜|打开|查看|读一下|阅读)\s*(?:文件|笔记)?\s*(.*)$/,
  )
  if (search || isNote(q)) {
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
  return {
    text: '当前使用离线规则。你可以说「查找 DNS」「打开 TCP.md」「把选中的笔记移到「学习」并生成索引」「查看任务」或「撤销上次归档」。',
  }
}
