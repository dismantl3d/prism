import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDownIcon } from './icons'
import { Tip } from './Tip'

/** The 15 fonts both editors offer. All ship with Windows, so documents look the same offline. */
export const FONTS = [
  'Segoe UI',
  'Arial',
  'Calibri',
  'Cambria',
  'Candara',
  'Consolas',
  'Constantia',
  'Corbel',
  'Courier New',
  'Georgia',
  'Palatino Linotype',
  'Tahoma',
  'Times New Roman',
  'Trebuchet MS',
  'Verdana'
]

export const SIZES = [9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40]

/** Preset swatches for text color, highlighter and fill. */
export const SWATCHES = [
  '#202124', '#5f6368', '#9aa0a6', '#ffffff',
  '#d93025', '#e8710a', '#f9ab00', '#188038',
  '#1a73e8', '#7b3fe4', '#c5221f', '#137333',
  '#fce8e6', '#feefc3', '#e6f4ea', '#e8f0fe'
]
export const HIGHLIGHTS = ['#fff475', '#ccff90', '#a7ffeb', '#cbf0f8', '#d7aefb', '#fdcfe8', '#fbbc04', '#f28b82']

export function ToolButton({
  label,
  on,
  disabled,
  onClick,
  children
}: {
  label: string
  on?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tip label={label}>
      <button
        type="button"
        className={`tool-button${on ? ' on' : ''}`}
        aria-label={label}
        aria-pressed={on}
        disabled={disabled}
        // Keep the editor's selection while pressing toolbar buttons.
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
      >
        {children}
      </button>
    </Tip>
  )
}

/** A swatch button with a palette popover and a custom color picker. */
export function ColorMenu({
  label,
  icon,
  value,
  swatches = SWATCHES,
  allowNone = true,
  onPick
}: {
  label: string
  icon: ReactNode
  value?: string
  swatches?: string[]
  allowNone?: boolean
  onPick: (color: string | undefined) => void
}) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])
  return (
    <div className="color-menu" ref={wrap}>
      <button
        type="button"
        className="tool-button color-trigger"
        aria-label={label}
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
      >
        {icon}
        <span className="color-bar" style={{ background: value ?? 'transparent' }} />
        <ChevronDownIcon size={10} />
      </button>
      {open && (
        <div className="color-pop" role="dialog" aria-label={label}>
          <div className="swatches">
            {swatches.map((c) => (
              <button
                key={c}
                type="button"
                className={`swatch-btn${value === c ? ' on' : ''}`}
                style={{ background: c }}
                aria-label={c}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(c)
                  setOpen(false)
                }}
              />
            ))}
          </div>
          <div className="color-pop-foot">
            <label className="custom-color" onMouseDown={(e) => e.stopPropagation()}>
              <input type="color" value={value && /^#[0-9a-f]{6}$/i.test(value) ? value : '#1a73e8'} onChange={(e) => onPick(e.target.value)} />
              Custom…
            </label>
            {allowNone && (
              <button
                type="button"
                className="link-button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPick(undefined)
                  setOpen(false)
                }}
              >
                None
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** The document title at the top of an editor: edits in place. */
export function TitleField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  return (
    <input
      className="editor-title"
      aria-label="Title"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft.trim() && draft !== value && onChange(draft.trim())}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  )
}

/** Debounced autosave with a visible state. */
export function useAutosave<T>(data: T | undefined, save: (d: T) => Promise<void>): 'saved' | 'saving' {
  const [state, setState] = useState<'saved' | 'saving'>('saved')
  const first = useRef(true)
  useEffect(() => {
    if (data === undefined) return
    if (first.current) {
      first.current = false
      return
    }
    setState('saving')
    const t = setTimeout(() => void save(data).then(() => setState('saved')), 500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])
  return state
}
