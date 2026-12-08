import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react'

type Placement = 'bottom' | 'left' | 'right' | 'top'

/**
 * Prism's tooltip, replacing the browser's unstyled `title` tooltip. It appears after a short
 * delay on hover or on keyboard focus, and is described to screen readers.
 *
 * Website views draw above the shell UI, so tooltips near the content area should use a
 * placement that stays inside the chrome (e.g. `left` for toolbar buttons).
 */
export function Tip({
  label,
  shortcut,
  placement = 'bottom',
  children
}: {
  label: ReactNode
  shortcut?: string
  placement?: Placement
  children: ReactElement
}) {
  const [open, setOpen] = useState(false)
  const timer = useRef<number>(undefined)
  const id = useId()

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const show = (delay: number): void => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setOpen(true), delay)
  }
  const hide = (): void => {
    window.clearTimeout(timer.current)
    setOpen(false)
  }

  return (
    <span
      className="tip-anchor"
      onMouseEnter={() => show(450)}
      onMouseLeave={hide}
      onMouseDown={hide}
      onFocus={(e) => e.target.matches(':focus-visible') && show(0)}
      onBlur={hide}
      aria-describedby={open ? id : undefined}
    >
      {children}
      {open && (
        <span role="tooltip" id={id} className={`tip tip-${placement}`}>
          {label}
          {shortcut && <kbd className="tip-kbd">{shortcut}</kbd>}
        </span>
      )}
    </span>
  )
}
