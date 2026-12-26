import { z } from 'zod'
import raw from '../../shared/plugins.json'
import type { WorkspaceAPI } from '../adapters/api'
import { isText } from './files'

const spec = z.strictObject({
  schemaVersion: z.literal(1),
  id: z.enum(['focus', 'stats']),
  name: z.string().min(1).max(60),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  description: z.string().max(500),
  permissions: z.array(z.enum(['timer', 'readSelected'])),
  tools: z.array(z.enum(['files.readText', 'notes.count', 'timer.countdown'])),
})
export type PluginManifest = z.infer<typeof spec>
export type PluginId = PluginManifest['id']
export type InstallState = Partial<Record<PluginId, 'enabled' | 'disabled'>>
const rules = {
  focus: { permissions: ['timer'], tools: ['timer.countdown'] },
  stats: { permissions: ['readSelected'], tools: ['files.readText', 'notes.count'] },
}
export function parseManifest(source: unknown): PluginManifest {
  const parsed = spec.safeParse(source)
  if (!parsed.success) throw Error('清单含未知权限、未知工具或不支持的格式')
  const manifest = parsed.data
  if (
    JSON.stringify({ permissions: manifest.permissions, tools: manifest.tools }) !==
    JSON.stringify(rules[manifest.id])
  )
    throw Error('拒绝安装：工具或权限超出插件许可')
  return manifest
}
export const catalog = raw.map(parseManifest)
export function allowed(state: InstallState, id: PluginId, tool: PluginManifest['tools'][number]) {
  if (state[id] !== 'enabled' || !catalog.find((m) => m.id === id)?.tools.includes(tool))
    throw Error('插件已停用或没有此权限')
}
export async function documentCounts(
  api: WorkspaceAPI,
  state: () => InstallState,
  selected: string[],
  max: number,
) {
  allowed(state(), 'stats', 'files.readText')
  if (!selected.length || selected.length > 50 || !selected.every(isText))
    throw Error('请勾选 1–50 份文本文件')
  const rows = []
  for (const path of selected) {
    allowed(state(), 'stats', 'files.readText')
    const { text } = await api.read(path, max)
    allowed(state(), 'stats', 'notes.count')
    rows.push({
      path,
      chars: [...text.replace(/\s/gu, '')].length,
      lines: text ? text.trimEnd().split(/\r?\n/).length : 0,
    })
  }
  return rows
}
