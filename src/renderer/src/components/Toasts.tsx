import { useEffect, useState } from 'react'
import { CloseIcon } from './icons'

interface Toast {
  id: number
  message: string
  undo?: () => void
  /** Runs when the toast goes away without Undo: the delayed part of a delete. */
  commit?: () => void
}

let next = 1
const listeners = new Set<(t: Toast) => void>()

/**
 * Show a short message at the bottom of the window. With `undo`, the action is held back:
 * `commit` runs when the toast times out, `undo` if the user takes it back.
 */
export function toast(message: string, opts: { undo?: () => void; commit?: () => void } = {}): void {
  const t = { id: next++, message, ...opts }
  for (const l of listeners) l(t)
}

export function ToastHost() {
  const [list, setList] = useState<Toast[]>([])
  useEffect(() => {
    const add = (t: Toast): void => {
      setList((l) => [...l, t])
      setTimeout(() => {
        setList((l) => {
          const still = l.find((x) => x.id === t.id)
          if (still) still.commit?.()
          return l.filter((x) => x.id !== t.id)
        })
      }, t.undo ? 6000 : 3500)
    }
    listeners.add(add)
    return () => void listeners.delete(add)
  }, [])
  const dismiss = (t: Toast, undone: boolean): void => {
    if (undone) t.undo?.()
    else t.commit?.()
    setList((l) => l.filter((x) => x.id !== t.id))
  }
  if (!list.length) return null
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className="toast">
          <span>{t.message}</span>
          {t.undo && (
            <button className="toast-undo" onClick={() => dismiss(t, true)}>
              Undo
            </button>
          )}
          <button className="toast-close" aria-label="Dismiss" onClick={() => dismiss(t, false)}>
            <CloseIcon size={12} />
          </button>
        </div>
      ))}
    </div>
  )
}
