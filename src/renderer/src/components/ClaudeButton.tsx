import { useEffect, useRef, useState } from 'react'
import { ChatIcon, ChevronDownIcon, SparkIcon } from './icons'
import { Tip } from './Tip'

export interface QuickAction {
  label: string
  hint?: string
  /** The request for Claude, built when clicked (so it uses the current selection). */
  prompt: () => string
  /** Open the dock with `prompt` started for the user to finish, instead of sending it. */
  draft?: boolean
}

/**
 * Each Prism app's Claude button. The quick actions send a request to the Claude dock, which makes
 * the change with its tools (edit_doc, edit_sheet, edit_slides, runnit_*…) after the user approves;
 * "Ask Claude…" opens the dock with a message started. The app has no agent of its own.
 */
export function ClaudeButton({
  seed,
  onDock,
  onAsk,
  actions = [],
  scope,
  label = 'Claude'
}: {
  seed: string | (() => string)
  /** Open the dock with a message started. */
  onDock?: (text: string) => void
  /** Send a request to Claude in the dock now. */
  onAsk?: (text: string) => void
  actions?: QuickAction[]
  /** What the actions work on, read when the menu opens ("Selected text", "B2:D9"). */
  scope?: () => string
  label?: string
}) {
  const [open, setOpen] = useState(false)
  const [where, setWhere] = useState('')
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent): void => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key)
    }
  }, [open])
  if (!onDock) return null
  const seedText = (): string => (typeof seed === 'function' ? seed() : seed)
  if (!actions.length || !onAsk) {
    return (
      <Tip label="Ask Claude in the dock about this" placement="bottom">
        <button className="ghost small ai-menu-button" onClick={() => onDock(seedText())}>
          <SparkIcon size={14} /> {label}
        </button>
      </Tip>
    )
  }
  return (
    <div className="ai-menu" ref={wrap} onClick={(e) => e.stopPropagation()}>
      <button
        className={`ghost small ai-menu-button${open ? ' on' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        // Keep the editor's selection while the menu opens.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (!open) setWhere(scope?.() ?? '')
          setOpen((o) => !o)
        }}
      >
        <SparkIcon size={14} /> {label} <ChevronDownIcon size={12} />
      </button>
      {open && (
        <div className="ai-pop" role="menu" aria-label="Claude actions">
          {where && <p className="ai-pop-scope">{where}</p>}
          <div className="ai-actions">
            {actions.map((a) => (
              <button
                key={a.label}
                role="menuitem"
                className="ai-action"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const text = a.prompt()
                  setOpen(false)
                  if (a.draft) onDock(text)
                  else onAsk(text)
                }}
              >
                {a.label}
                {a.hint && <small>{a.hint}</small>}
              </button>
            ))}
            <div className="ai-action-sep" />
            <button
              role="menuitem"
              className="ai-action"
              onClick={() => {
                setOpen(false)
                onDock(seedText())
              }}
            >
              <ChatIcon size={13} /> Ask Claude something else…
            </button>
          </div>
          <p className="ai-pop-note">Claude does it in the dock and asks before changing anything. Ctrl+Z undoes it here.</p>
        </div>
      )}
    </div>
  )
}
