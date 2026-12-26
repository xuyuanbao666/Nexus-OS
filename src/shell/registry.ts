import { plugins } from './plugins'
import {
  Timer,
  PackageOpen,
  BookText,
  CodeXml,
  Folder,
  NotebookPen,
  Workflow,
  Sparkles,
  ListChecks,
  Settings,
  type LucideIcon,
} from 'lucide-react'
export type AppId =
  | 'files'
  | 'notes'
  | 'assistant'
  | 'tasks'
  | 'settings'
  | 'workflow'
  | 'code'
  | 'center'
  | 'focus'
  | 'stats'
export type AppInfo = {
  id: AppId
  title: string
  icon: LucideIcon
  accepts: string[]
  single: boolean
  dock: boolean
  shortcut?: string
}
export const registry: AppInfo[] = [
  {
    id: 'files',
    title: '文件',
    icon: Folder,
    accepts: ['dir'],
    single: true,
    dock: true,
    shortcut: 'Alt+1',
  },
  {
    id: 'notes',
    title: '笔记',
    icon: NotebookPen,
    accepts: ['md', 'markdown', 'txt', 'css', 'js', 'json', 'ts', 'csv', 'html', 'py', 'log'],
    single: true,
    dock: true,
    shortcut: 'Alt+2',
  },
  {
    id: 'assistant',
    title: 'Nexus 助手',
    icon: Sparkles,
    accepts: [],
    single: true,
    dock: true,
    shortcut: 'Alt+3',
  },
  {
    id: 'tasks',
    title: '任务中心',
    icon: ListChecks,
    accepts: [],
    single: true,
    dock: true,
    shortcut: 'Alt+4',
  },
  {
    id: 'settings',
    title: '设置',
    icon: Settings,
    accepts: [],
    single: true,
    dock: true,
    shortcut: 'Alt+5',
  },
  { id: 'workflow', title: '工作流', icon: Workflow, accepts: [], single: true, dock: false },
  { id: 'code', title: '代码工作台', icon: CodeXml, accepts: [], single: true, dock: false },
  { id: 'center', title: '应用中心', icon: PackageOpen, accepts: [], single: true, dock: false },
  { id: 'focus', title: '专注计时器', icon: Timer, accepts: [], single: true, dock: false },
  { id: 'stats', title: '笔记字数统计', icon: BookText, accepts: [], single: true, dock: false },
]
export function enabled(id: AppId) {
  return id === 'focus' || id === 'stats' ? plugins().installed[id] === 'enabled' : true
}
export const appInfo = (id: AppId) => registry.find((a) => a.id === id)!
