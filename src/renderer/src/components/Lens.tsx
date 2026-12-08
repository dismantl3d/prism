import { useEffect, useRef, useState } from 'react'
import { CloseIcon, LensIcon, SendIcon } from './icons'

interface Box {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Ask about part of the screen (Ctrl+Shift+Space): drag over the frozen page to pick a region,
 * then ask Claude about it. The crop goes to the dock as an image attachment.
 */
export function Lens({ shot, onAsk, onClose }: { shot: string; onAsk: (image: string, question: string) => void; onClose: () => void }) {
  const [box, setBox] = useState<Box | null>(null)
  const [dragging, setDragging] = useState(false)
  const [question, setQuestion] = useState('')
  const start = useRef<{ x: number; y: number } | null>(null)
  const area = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLImageElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  // Take keyboard focus once when the Lens opens (so Esc works), never again: the question box keeps it.
  useEffect(() => root.current?.focus({ preventScroll: true }), [])

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  useEffect(() => {
    if (box && !dragging) input.current?.focus()
  }, [box, dragging])

  const point = (e: React.PointerEvent): { x: number; y: number } => {
    const r = area.current!.getBoundingClientRect()
    return { x: Math.max(0, Math.min(r.width, e.clientX - r.left)), y: Math.max(0, Math.min(r.height, e.clientY - r.top)) }
  }

  const crop = (b: Box | null): string => {
    const el = img.current!
    const sx = el.naturalWidth / el.clientWidth
    const sy = el.naturalHeight / el.clientHeight
    const region = b ?? { x: 0, y: 0, w: el.clientWidth, h: el.clientHeight }
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(region.w * sx))
    canvas.height = Math.max(1, Math.round(region.h * sy))
    canvas.getContext('2d')!.drawImage(el, region.x * sx, region.y * sy, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
  }

  const ask = (whole = false): void => onAsk(crop(whole ? null : box), question.trim() || 'What is this? Explain what I selected.')

  return (
    <div className="lens" role="dialog" aria-label="Ask about part of the screen" tabIndex={-1} ref={root}>
      <div
        className="lens-area"
        ref={area}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('.lens-ask, .lens-hint, .lens-cancel')) return
          e.currentTarget.setPointerCapture(e.pointerId)
          start.current = point(e)
          setBox({ ...start.current, w: 0, h: 0 })
          setDragging(true)
        }}
        onPointerMove={(e) => {
          if (!dragging || !start.current) return
          const p = point(e)
          setBox({ x: Math.min(p.x, start.current.x), y: Math.min(p.y, start.current.y), w: Math.abs(p.x - start.current.x), h: Math.abs(p.y - start.current.y) })
        }}
        onPointerUp={() => {
          setDragging(false)
          if (box && (box.w < 8 || box.h < 8)) setBox(null)
        }}
      >
        <button className="lens-cancel" type="button" onClick={onClose}>
          Cancel <kbd>Esc</kbd>
        </button>
        <img ref={img} className="lens-shot" src={shot} alt="" draggable={false} />
        <div
          className="lens-shade"
          style={
            box
              ? { clipPath: `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${box.x}px ${box.y}px, ${box.x}px ${box.y + box.h}px, ${box.x + box.w}px ${box.y + box.h}px, ${box.x + box.w}px ${box.y}px, ${box.x}px ${box.y}px)` }
              : undefined
          }
        />
        {box && <div className="lens-box" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
        {!box && (
          <div className="lens-hint">
            <LensIcon size={18} />
            <span>Drag over what you want to ask about</span>
            <button className="ghost small" onClick={() => ask(true)}>
              Use the whole page
            </button>
            <button className="icon-button" aria-label="Cancel" onClick={onClose}>
              <CloseIcon />
            </button>
          </div>
        )}
        {box && !dragging && (
          <form
            className="lens-ask"
            style={{
              left: Math.min(Math.max(8, box.x), (area.current?.clientWidth ?? 600) - 388),
              top: box.y + box.h + 58 > (area.current?.clientHeight ?? 0) ? Math.max(8, box.y - 52) : box.y + box.h + 10
            }}
            onSubmit={(e) => {
              e.preventDefault()
              ask()
            }}
          >
            <input ref={input} value={question} placeholder="Ask Claude about this…" onChange={(e) => setQuestion(e.target.value)} />
            <button className="icon-button accent" type="submit" aria-label="Ask Claude">
              <SendIcon />
            </button>
            <button className="icon-button" type="button" aria-label="Cancel" onClick={onClose}>
              <CloseIcon />
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
