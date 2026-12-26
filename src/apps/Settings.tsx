import { useShallow } from 'zustand/react/shallow'
import { Preferences } from './Preferences'
import { ModelSettings } from './ModelSettings'
import { changeWorkspace } from '../shell/lifecycle'
import { WorkspaceSettings } from './WorkspaceSettings'
import { useDesk, patch, attempt, promptUser } from '../shell/store'
import { api } from '../adapters'
import { Moon, Sun, Monitor, ShieldCheck, RefreshCcw } from 'lucide-react'
export function Settings() {
  const { prefs, workspace } = useDesk(useShallow(({ prefs, workspace }) => ({ prefs, workspace })))
  return (
    <div className="scroll fill settings-panel">
      <h3>外观</h3>
      <div className="row">
        {(
          [
            ['dark', '深色', Moon],
            ['light', '亮色', Sun],
            ['system', '跟随系统', Monitor],
          ] as const
        ).map(([theme, label, Icon]) => (
          <button
            key={theme}
            className={'btn ' + (prefs.theme === theme ? 'chosen' : '')}
            onClick={() => patch({ prefs: { ...prefs, theme } })}
          >
            <Icon />
            {label}
          </button>
        ))}
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={prefs.reduced}
          onChange={(e) => patch({ prefs: { ...prefs, reduced: e.target.checked } })}
        />
        减少动态效果
      </label>
      <label className="row">
        日期和时间格式
        <select
          value={prefs.locale}
          onChange={(e) => patch({ prefs: { ...prefs, locale: e.target.value as typeof prefs.locale } })}
        >
          <option value="zh-CN">中文（中国大陆）</option>
          <option value="zh-TW">中文（台湾）</option>
        </select>
      </label>
      <h3>工作区与权限</h3>
      <div className="row">
        <ShieldCheck />
        <span className="path grow">
          {workspace.name} · {workspace.root}
        </span>
      </div>
      <p className="desc">
        {api.native
          ? '仅可读写当前授权目录。'
          : '浏览器预览仅使用 IndexedDB 中的沙盒文件，无法读写电脑目录。'}
      </p>
      <WorkspaceSettings />
      <label className="row">
        文本读取上限
        <select
          value={prefs.maxKiB}
          onChange={(e) => patch({ prefs: { ...prefs, maxKiB: Number(e.target.value) } })}
        >
          {[64, 256, 512, 1024, 2048].map((x) => (
            <option key={x} value={x}>
              {x} KiB
            </option>
          ))}
        </select>
      </label>
      {workspace.sample && (
        <button
          className="btn danger-text"
          onClick={() =>
            attempt(async () => {
              if (
                await promptUser({
                  title: '重建示例工作区？',
                  description: '示例内的文档、草稿、任务、会话和布局将重置。此操作无法撤销。',
                  danger: true,
                  confirm: '重建示例',
                })
              ) {
                await changeWorkspace(() => api.reset())
              }
            })
          }
        >
          <RefreshCcw />
          重建示例工作区
        </button>
      )}
      <ModelSettings />
      <Preferences />
    </div>
  )
}
