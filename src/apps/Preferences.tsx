import { Trash2, Pencil, BookmarkPlus } from 'lucide-react'
import { usePreferences, remember, savePreferences } from '../shell/preferences'
import { attempt, promptUser, useDesk, notify } from '../shell/store'
import { stamp } from '../domain/files'
import { IconButton } from '../ui/common'
export function Preferences() {
  const { memories, limits } = usePreferences()
  const ws = useDesk((s) => s.workspace)
  return (
    <>
      <h3>工作区记忆</h3>
      <p className="desc">
        只复用你明确保存的偏好。离线规则可为索引附自测题，其他偏好仅作本地记录。不会向模型发送记忆。
      </p>
      {memories
        .filter((m) => m.workspace === ws.id)
        .map((m) => (
          <div key={m.id} className="row">
            <label className="check grow">
              <input
                type="checkbox"
                checked={m.enabled}
                onChange={() =>
                  attempt(() =>
                    savePreferences(({ memories }) => ({
                      memories: memories.map((item) =>
                        item.id === m.id
                          ? { ...item, enabled: !item.enabled, updated: Date.now() }
                          : item,
                      ),
                    })),
                  )
                }
              />
              <span>
                {m.content}
                <br />
                <small>
                  {ws.name} · {m.source} · {stamp(m.updated)}
                </small>
              </span>
            </label>
            <IconButton label="编辑偏好" onClick={() => attempt(() => remember(m.content, m.source, m))}>
              <Pencil />
            </IconButton>
            <IconButton
              label="删除偏好"
              onClick={() =>
                attempt(async () => {
                  if (
                    await promptUser({
                      title: '删除这条偏好？',
                      description: m.content,
                      danger: true,
                      confirm: '删除',
                    })
                  ) {
                    await savePreferences(({ memories }) => ({
                      memories: memories.filter((other) => other.id !== m.id),
                    }))
                    notify('已删除工作区偏好')
                  }
                })
              }
            >
              <Trash2 />
            </IconButton>
          </div>
        ))}
      <button
        className="btn"
        onClick={() =>
          attempt(() => remember('复习资料统一使用 Markdown，每条知识点附一道自测题', '设置'))
        }
      >
        <BookmarkPlus />
        添加偏好
      </button>
      <h3>离线协作限制</h3>
      <div className="row">
        {(
          [
            ['concurrency', '并行读取', 8],
            ['seconds', '超时（秒）', 180],
            ['calls', '最大调用次数', 100],
          ] as const
        ).map(([key, label, max]) => (
          <label className="field grow" key={key}>
            {label}
            <input
              type="number"
              min="1"
              max={max}
              value={limits[key]}
              onChange={(e) => {
                const value = Math.max(1, Math.min(max, Math.floor(Number(e.target.value))))
                attempt(() => savePreferences(({ limits }) => ({ limits: { ...limits, [key]: value } })))
              }}
            />
          </label>
        ))}
      </div>
    </>
  )
}
