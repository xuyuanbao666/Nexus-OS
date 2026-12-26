export type Memory = {
  id: string
  content: string
  workspace: string
  source: string
  updated: number
  enabled: boolean
}
export function relevantMemories(memories: Memory[], scope: string) {
  return memories.filter((m) => m.enabled && m.workspace === scope && /自测|练习题|问题/.test(m.content))
}
