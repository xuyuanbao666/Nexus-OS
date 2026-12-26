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
