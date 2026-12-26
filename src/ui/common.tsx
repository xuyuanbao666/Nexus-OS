import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react'
import { X, Folder, FileText } from 'lucide-react'
import { basename } from '../domain/files'
import { useDesk } from '../shell/store'

export function IconButton({
  label,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      {...props}
      className={'icon-btn ' + (props.className ?? '')}
      title={label}
      aria-label={label}
    >
      {children}
    </button>
  )
}
export function FileIcon({ path, dir, large }: { path: string; dir?: boolean; large?: boolean }) {
  const ext = basename(path).split('.').pop()?.toLowerCase()
  if (dir) return <Folder size={large ? 50 : 27} className="folder-icon" strokeWidth={1.25} />
  if (!['md', 'markdown', 'txt'].includes(ext ?? '')) return <FileText size={large ? 44 : 25} />
  const md = ext !== 'txt'
  return (
    <svg
      aria-hidden="true"
      className={'doc-icon ' + (md ? 'md' : '')}
      width={large ? 46 : 25}
      viewBox="0 0 28 32"
    >
      <path
        d="M3 4a3 3 0 0 1 3-3h11l8 8v19a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z"
        fill="currentColor"
        fillOpacity=".16"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      <path
        d="M17 1v6a2 2 0 0 0 2 2h6"
        fill="currentColor"
        fillOpacity=".4"
        stroke="currentColor"
        strokeWidth="1.3"
      />
      {md ? (
        <path
          d="M7.5 22v-7l3.5 4 3.5-4v7m5-7v7m-2.5-2.7 2.5 2.7 2.5-2.7"
          stroke="currentColor"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      ) : (
        <path
          d="M8 14h12M8 18h12M8 22h8"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      )}
    </svg>
  )
}
export function Modal({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!,
      trigger = document.activeElement
    d.showModal()
    d.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => {
      d.close()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={wide ? 'wide' : ''}
      onKeyDown={(e) => {
        if (e.key !== 'Tab') return
        const items = [
          ...e.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]',
          ),
        ].filter((el) => el.getClientRects().length > 0)
        const first = items[0],
          last = items.at(-1)
        if (!first || !last) return
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal-inner">
        <header>
          <h2>{title}</h2>
          <IconButton label="关闭对话框" onClick={close}>
            <X />
          </IconButton>
        </header>
        {children}
      </div>
    </dialog>
  )
}
export function Prompt() {
  const spec = useDesk((s) => s.dialog)!
  const [value, setValue] = useState(spec.initial ?? spec.choices?.[0] ?? '')
  const confirm = spec.confirm ?? '确定'
  return (
    <Modal title={spec.title} close={() => spec.finish(null)}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          spec.finish(spec.field ? value : confirm)
        }}
      >
        {spec.description && <p className="desc">{spec.description}</p>}
        {spec.field && (
          <label className="field">
            {spec.field}
            {spec.choices ? (
              <select data-focus value={value} onChange={(e) => setValue(e.target.value)}>
                {spec.choices.map((p) => (
                  <option key={p} value={p}>
                    {p || '工作区根目录'}
                  </option>
                ))}
              </select>
            ) : (
              <input
                data-focus
                required
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onFocus={(e) => e.target.select()}
              />
            )}
          </label>
        )}
        <footer className="actions">
          <button type="button" className="btn" onClick={() => spec.finish(null)}>
            取消
          </button>
          {spec.alternate && (
            <button type="button" className="btn" onClick={() => spec.finish(spec.alternate!)}>
              {spec.alternate}
            </button>
          )}
          <button className={spec.danger ? 'btn danger' : 'btn primary'}>{confirm}</button>
        </footer>
      </form>
    </Modal>
  )
}
