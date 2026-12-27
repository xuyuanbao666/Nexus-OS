import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { Browser } from '../src/adapters/browser'
import { uid } from '../src/domain/files'
import {
  offline,
  topicOf,
  destination,
  sourceFolder,
  noteCount,
  readCount,
  demo,
} from '../src/domain/offline'
import { makeProposal } from '../src/domain/protocol'

test('T04 中文数量、题量、来源和目的地分开解析', () => {
  expect(noteCount(demo)).toBe(3)
  expect(noteCount('生成一份带链接的索引')).toBeUndefined()
  expect(readCount('二十五')).toBe(25)
  expect(readCount('十')).toBe(10)
  expect(topicOf(demo)).toBe('网络')
  expect(topicOf('将选中的两篇笔记移至课程')).toBe('')
  expect(topicOf('将收件箱下的两篇设计笔记移入「收集/设计」')).toBe('设计')
  expect(topicOf('请把关于数学的笔记归档到课堂')).toBe('数学')
  expect(sourceFolder('把资料里的两份笔记放到收件箱', '其他')).toBe('资料')
  expect(sourceFolder('把「课程/实验」里的物理文档移至收件箱', '其他')).toBe('课程/实验')
  expect(destination('将收件箱里的三篇网络笔记移至课程/网络并生成索引')).toBe('课程/网络')
  expect(destination('归档所选笔记到「专题笔记」')).toBe('专题笔记')
  expect(destination('把选中的文件移到根目录')).toBe('')
})

async function inbox() {
  const api = new Browser(uid())
  await api.start()
  const ctx = {
    maxBytes: 2048,
    folder: '收件箱',
    selected: [],
    signal: new AbortController().signal,
  }
  return { api, ask: (q: string) => offline(api, q, ctx) }
}

test('T04 明确排除索引时只移动指定的笔记，目标目录名不触发索引', async () => {
  const { ask } = await inbox()
  for (const q of [
    '把收件箱里的三份网络笔记移到「学习/计算机网络」，不要生成索引。',
    '把收件箱里的三份网络笔记移到学习/计算机网络，不用建索引。',
    '把收件箱里的三份网络笔记移到学习/计算机网络，但不生成复习索引。',
    '把收件箱里的三份网络笔记移到「学习/索引」。',
    '把收件箱里的三份网络笔记移到学习/索引。',
    '把收件箱里的三份网络笔记移到「任务/撤销/索引」。',
  ]) {
    const { proposal } = await ask(q)
    expect(
      proposal?.steps.filter((s) => s.kind === 'move'),
      q,
    ).toHaveLength(3)
    expect(
      proposal?.steps.some((s) => s.kind === 'create'),
      q,
    ).toBe(false)
  }
})

test('T04 给、为及礼貌用语与原目录名分开，引号内的字保留', async () => {
  const { ask } = await inbox()
  for (const prefix of ['给', '为', '请帮我给', '帮我为', '请只为']) {
    const q = prefix + '收件箱里的三份网络笔记生成索引。'
    const { proposal } = await ask(q)
    expect(proposal?.steps, q).toMatchObject([{ kind: 'create', target: '收件箱/复习索引.md' }])
    expect(proposal?.guards, q).toHaveLength(3)
  }
  expect(sourceFolder('请给「给小林/材料」里的笔记生成索引', '其他')).toBe('给小林/材料')
  expect(sourceFolder('为「为期三天」中的笔记生成索引', '其他')).toBe('为期三天')
})

test('T04 对选中的文件先说限制也不会把动作当作主题', async () => {
  const { api } = await inbox()
  const selected = ['收件箱/DNS.md', '收件箱/TCP.md']
  const reply = await offline(api, '不要移动原文件，只生成索引。', {
    folder: '收件箱',
    selected,
    maxBytes: 2048,
    signal: new AbortController().signal,
  })
  expect(reply.proposal?.guards.map((g) => g.path)).toEqual(selected)
  expect(reply.proposal?.steps).toMatchObject([{ kind: 'create', target: '收件箱/复习索引.md' }])
})

test('T04 明确保留原文件时只生成索引，不追问移动目录', async () => {
  const { ask } = await inbox()
  for (const q of [
    '把收件箱里的三份网络笔记生成索引，不要移动文件。',
    '给收件箱里的三份网络笔记生成索引，不要移动文件。',
    '不移动原文件，只给收件箱里的三份网络笔记生成索引。',
    '给收件箱里的三份网络笔记生成索引，不要移到「其他」。',
  ]) {
    const reply = await ask(q)
    expect(reply.askFolder, q).toBeUndefined()
    expect(reply.proposal?.steps, q).toMatchObject([{ kind: 'create', target: '收件箱/复习索引.md' }])
    expect(reply.proposal?.guards, q).toHaveLength(3)
  }
})

test('T04 禁止或互相冲突的动作不产生计划，也不追问目标目录', async () => {
  const { api, ask } = await inbox()
  for (const q of [
    '不要移动文件，也不要生成索引。',
    '不要移动文件或生成索引。',
    '不要生成索引。',
    '不要把收件箱里的三份网络笔记移到「学习」。',
    '把收件箱里的三份网络笔记移到「学习」，不要移动文件。',
    '给收件箱里的三份网络笔记生成索引，也不要生成索引。',
  ]) {
    const reply = await ask(q)
    expect(reply.proposal, q).toBeUndefined()
    expect(reply.askFolder, q).toBeUndefined()
    expect(reply.text, q).toContain('未生成')
  }
  expect(await api.tasks()).toEqual([])
})

test('T04 主题匹配正文，数量不符或未勾选时询问而不签发', async () => {
  const api = new Browser(uid())
  await api.start()
  const seed = await api.plan(
    makeProposal('测试其他科目', [
      { kind: 'mkdir', target: '课堂' },
      { kind: 'create', target: '课堂/甲.txt', text: '从色彩理解设计' },
      { kind: 'create', target: '课堂/乙.md', text: '# 设计基础\n知识点：版式与信息层级' },
      { kind: 'create', target: '课堂/丙.md', text: '其他课程' },
    ]),
  )
  await api.transition(seed, 'execute')
  const ask = (q: string) =>
    offline(api, q, {
      maxBytes: 1024,
      folder: '收件箱',
      selected: [],
      signal: new AbortController().signal,
    })
  const ok = await ask('把课堂里的两份设计笔记放到「专题/设计」并生成索引')
  expect(ok.proposal?.guards.map((g) => g.path).sort()).toEqual(['课堂/甲.txt', '课堂/乙.md'].sort())
  expect(ok.proposal?.skipped).toEqual(['课堂/丙.md'])
  expect(ok.proposal?.steps.at(-1)?.target).toBe('专题/设计/复习索引.md')
  const unsure = await ask('将课堂中的一篇设计笔记移到学习')
  expect(unsure.text).toContain('2 份匹配')
  expect(unsure.proposal).toBeUndefined()
  expect((await ask('移动选中的笔记到学习')).proposal).toBeUndefined()
  expect((await ask('打开复习索引.md')).proposal).toBeUndefined()
  expect((await ask('归档网络笔记')).text).toContain('哪个目录')
})

test('T04 追问目录只沿用同一文件范围，更换目标或开始其他任务会重新解析', async () => {
  const api = new Browser(uid())
  await api.start()
  const ctx = {
    maxBytes: 2048,
    folder: '收件箱',
    selected: ['收件箱/TCP.md', '收件箱/DNS.md'],
    signal: new AbortController().signal,
  }
  const question = await offline(api, '归档选中的笔记并生成索引', ctx)
  expect(question.askFolder).toBeDefined()
  const active = { ...ctx, previous: question.askFolder }
  const result = await offline(api, '学习/网络复习', active)
  expect(result.proposal?.steps.filter((s) => s.kind === 'move')).toHaveLength(2)
  expect(result.proposal?.steps.at(-1)?.target).toBe('学习/网络复习/复习索引.md')
  expect((await offline(api, '「收藏」', active)).proposal?.steps.at(-1)?.target).toBe(
    '收藏/复习索引.md',
  )
  expect((await offline(api, '检查任务', active)).tasks).toBe(true)
  const stale = await offline(api, '学习/网络复习', { ...active, selected: [] })
  expect(stale.text).toContain('范围已变化')
  expect(stale.proposal).toBeUndefined()
  expect(await api.tasks()).toEqual([])
})
