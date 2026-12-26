import { create } from 'zustand'
import { api } from '../adapters'
import { errorText, uid } from '../domain/files'
import { quiz, type QuizInput } from '../domain/quiz'
import type { RoleSummary } from '../domain/protocol'
import { notify } from './store'

interface Job {
  id: string
  goal: string
  roles: RoleSummary[]
  status: 'running' | 'cancelled' | 'failed'
  updated: number
  error?: string
}
export const useJobs = create<{ jobs: Job[]; controller?: AbortController }>(() => ({ jobs: [] }))
const change = useJobs.setState
export async function initJobs() {
  const saved = (await api.get<Job[]>('jobs')) ?? []
  change({
    jobs: saved.map((j) =>
      j.status === 'running' ? { ...j, status: 'failed', error: '上次生成中断，未执行写入' } : j,
    ),
  })
  useJobs.subscribe(({ jobs }) => {
    void api.put('jobs', jobs).catch(() => notify('协作记录存储失败'))
  })
}
export async function prepareQuiz(
  input: Omit<QuizInput, 'signal'>,
  controller: AbortController,
  onStatus: (s: string) => void,
) {
  const job: Job = { id: uid(), goal: input.goal, roles: [], status: 'running', updated: Date.now() }
  const others = useJobs.getState().jobs.slice(0, 20)
  const publish = () =>
    change({
      jobs: [{ ...job }, ...others],
      controller: job.status === 'running' ? controller : undefined,
    })
  publish()
  try {
    const proposal = await quiz(api, { ...input, signal: controller.signal }, (roles) => {
      job.roles = roles
      onStatus(roles.at(-1)!.role + ' · ' + roles.at(-1)!.summary)
      publish()
    })
    change({ jobs: others, controller: undefined })
    return { text: '离线协作已校对两份草稿，可在预览中核对题目、答案与原文链接。', proposal }
  } catch (e) {
    job.status = controller.signal.aborted ? 'cancelled' : 'failed'
    job.error = errorText(e)
    publish()
    throw e
  }
}
