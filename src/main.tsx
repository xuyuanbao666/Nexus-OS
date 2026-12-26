import { protectExit } from './shell/lifecycle'
import { initPlugins } from './shell/plugins'
import { enabled } from './shell/registry'
import { initPreferences } from './shell/preferences'
import { initJobs } from './shell/jobs'
import { initModels } from './shell/models'
import { initChat } from './shell/chat'
import './ui/chat.css'
import { initTasks } from './shell/taskStore'
import './ui/tasks.css'
import { createRoot } from 'react-dom/client'
import { Desktop } from './shell/Desktop'
import { bootstrap, patch, notify } from './shell/store'
import { errorText } from './domain/files'
import './ui/base.css'
import './ui/shell.css'
import './ui/apps.css'
createRoot(document.getElementById('root')!).render(<Desktop />)
async function start() {
  await bootstrap()
  await initPlugins(notify)
  patch((s) => ({ windows: s.windows.filter((w) => enabled(w.id)) }))
  await Promise.all([initTasks(), initModels(), initPreferences(), initJobs()])
  await initChat()
  await protectExit()
  patch({ loading: false })
}
void start().catch((e) => patch({ error: '无法打开工作区：' + errorText(e) }))
