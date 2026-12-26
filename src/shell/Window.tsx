import { requestClose } from './lifecycle'
import { useState, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react'
import { X, Square, Minus, Copy, PanelLeft, PanelRight, Maximize2 } from 'lucide-react'
import { IconButton } from '../ui/common'
import { appInfo } from './registry'
import { active, attempt, openApp, updateFrame, useDesk } from './store'
import { compact, resize, resolve, type Frame, type Screen, type Mode } from './geometry'
export function Window({
  frame,
  screen,
  index,
  children,
}: {
  frame: Frame
  screen: Screen
  index: number
  children: ReactNode
}) {
  const { id, mode } = frame,
    info = appInfo(id),
    focused = useDesk((s) => active(s.windows) === id)
  const small = compact(screen)
  const [drag, setDrag] = useState<{ x: number; y: number; edge: string; frame: Frame }>()
  const [menu, setMenu] = useState(false)
  const [snap, setSnap] = useState<Mode>()
  function start(e: ReactPointerEvent, edge = '') {
    if (small || e.button !== 0 || (e.target as Element).closest('button')) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ x: e.clientX, y: e.clientY, edge, frame })
  }
  function move(e: ReactPointerEvent) {
    if (!drag) return
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    if (!drag.edge && drag.frame.mode !== 'normal') {
      if (Math.abs(dx) + Math.abs(dy) < 6) return
      const f = {
        ...frame,
        automatic: false,
        mode: 'normal' as const,
        x: e.clientX - frame.w / 2,
        y: e.clientY - 18,
      }
      setDrag({ ...drag, x: e.clientX, y: e.clientY, frame: f })
      updateFrame(id, f)
      return
    }
    updateFrame(id, {
      ...resize(drag.frame, drag.edge, dx, dy, screen),
      mode: 'normal',
      automatic: false,
    })
    if (!drag.edge)
      setSnap(
        e.clientX < 15
          ? 'left'
          : e.clientX > screen.w - 15
            ? 'right'
            : e.clientY < 35
              ? 'max'
              : undefined,
      )
  }
  function end() {
    if (snap) updateFrame(id, { mode: snap })
    setDrag(undefined)
    setSnap(undefined)
  }
  function expand() {
    updateFrame(id, { mode: mode === 'normal' ? 'max' : 'normal' })
  }
  const { x, y, w, h } = resolve(frame, screen)
  const underDrawer = useDesk(
    (s) =>
      small &&
      screen.w > 472 &&
      active(s.windows) === 'assistant' &&
      s.windows.filter((w) => !w.minimized).at(-2)?.id === id,
  )
  const hidden = frame.minimized || (small && !focused && !underDrawer)
  const rect = snap && resolve({ ...frame, mode: snap }, screen)
  return (
    <>
      {rect && (
        <div className="snap" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} />
      )}
      {small && focused && id === 'assistant' && screen.w > 472 && (
        <button
          className="drawer-backdrop"
          aria-label="收起助手"
          onClick={() => updateFrame('assistant', { minimized: true })}
        />
      )}
      <section
        hidden={hidden}
        inert={underDrawer}
        aria-hidden={underDrawer || undefined}
        aria-label={info.title + '窗口'}
        onPointerDownCapture={() => {
          if (!focused) openApp(id)
        }}
        onFocusCapture={() => {
          if (!focused) openApp(id)
        }}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        style={{
          left: x,
          top: y,
          width: w,
          height: h,
          zIndex: small && id === 'assistant' ? 32 : index + 2,
        }}
        className={`window win-${id} ${focused ? 'focused' : ''} ${drag ? 'dragging' : ''}`}
      >
        <div
          className="titlebar"
          onPointerDown={(e) => start(e)}
          onDoubleClick={(e) => {
            if (!small && !(e.target as Element).closest('button')) expand()
          }}
        >
          <div className="title">
            <info.icon size={18} />
            <strong>{info.title}</strong>
          </div>
          <span className="grow" />
          <div className="title-actions" id={'actions-' + id} />
          <IconButton label={'最小化' + info.title} onClick={() => updateFrame(id, { minimized: true })}>
            <Minus />
          </IconButton>
          {!small && (
            <div
              className="snap-menu"
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setMenu(false)
                  ;(e.target as HTMLElement).blur()
                }
              }}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false)
              }}
            >
              <IconButton
                label={mode === 'normal' ? '最大化' + info.title : '还原' + info.title}
                onClick={expand}
                onContextMenu={(e) => {
                  e.preventDefault()
                  setMenu(!menu)
                }}
              >
                {mode === 'normal' ? <Square /> : <Copy />}
              </IconButton>
              <div className={'pop snap-options ' + (menu ? 'shown' : '')}>
                {(
                  [
                    ['left', '左侧贴靠', PanelLeft],
                    ['max', '最大化', Maximize2],
                    ['right', '右侧贴靠', PanelRight],
                  ] as const
                ).map(([target, label, Icon]) => (
                  <IconButton
                    key={target}
                    label={label}
                    onClick={() => {
                      setMenu(false)
                      updateFrame(id, { mode: target })
                    }}
                  >
                    <Icon />
                  </IconButton>
                ))}
              </div>
            </div>
          )}
          <IconButton
            label={'关闭' + info.title}
            className="close"
            onClick={() => attempt(() => requestClose(id))}
          >
            <X />
          </IconButton>
        </div>
        <div className="app-body">{children}</div>
        {!small &&
          mode === 'normal' &&
          ['e', 'w', 's', 'n', 'ne', 'nw', 'se', 'sw'].map((edge) => (
            <div key={edge} className={'handle ' + edge} onPointerDown={(e) => start(e, edge)} />
          ))}
      </section>
    </>
  )
}
