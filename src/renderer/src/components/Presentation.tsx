import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { PresentationData, Slide, SlideElement, SlideShape } from '@shared/types'
import { sanitizeHtml } from '../sanitize'
import { ClaudeButton, type QuickAction } from './ClaudeButton'
import { useAutosave } from './editorKit'
import { toast } from './Toasts'
import { BriefcaseIcon, ChevronDownIcon, CloseIcon, ImageIcon, PlayIcon, PlusIcon, RedoIcon, TrashIcon, UndoIcon } from './icons'

const W = 960
const H = 540
const uid = (): string => Math.random().toString(36).slice(2, 10)

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T

const THEMES: { name: string; theme: PresentationData['theme'] }[] = [
  { name: 'Light', theme: { font: "'Segoe UI', system-ui, sans-serif", heading: "'Segoe UI Semibold', 'Segoe UI', system-ui, sans-serif", bg: '#ffffff', text: '#1f2328', accent: '#ad521c' } },
  { name: 'Dark', theme: { font: "'Segoe UI', system-ui, sans-serif", heading: "'Segoe UI Semibold', 'Segoe UI', system-ui, sans-serif", bg: '#16181d', text: '#eceef2', accent: '#e8935a' } },
  { name: 'Paper', theme: { font: "Georgia, 'Times New Roman', serif", heading: "Georgia, 'Times New Roman', serif", bg: '#f7f3ea', text: '#2b2620', accent: '#7a4b2a' } },
  { name: 'Ocean', theme: { font: "'Segoe UI', system-ui, sans-serif", heading: "'Segoe UI Semibold', 'Segoe UI', system-ui, sans-serif", bg: '#0f2a3d', text: '#e8f1f7', accent: '#4fb3d9' } },
  { name: 'Mint', theme: { font: "'Segoe UI', system-ui, sans-serif", heading: "'Segoe UI Semibold', 'Segoe UI', system-ui, sans-serif", bg: '#eef6f1', text: '#16302a', accent: '#1f8a5b' } }
]
const FONTS = ["'Segoe UI', system-ui, sans-serif", 'Georgia, serif', "'Times New Roman', serif", 'Arial, sans-serif', "'Trebuchet MS', sans-serif", 'Verdana, sans-serif', "'Courier New', monospace", 'Impact, sans-serif']
const FONT_NAMES = ['Segoe UI', 'Georgia', 'Times New Roman', 'Arial', 'Trebuchet', 'Verdana', 'Courier New', 'Impact']
const SHAPES: { shape: SlideShape; label: string }[] = [
  { shape: 'rect', label: 'Rectangle' },
  { shape: 'roundRect', label: 'Rounded' },
  { shape: 'ellipse', label: 'Circle' },
  { shape: 'triangle', label: 'Triangle' },
  { shape: 'diamond', label: 'Diamond' },
  { shape: 'arrow', label: 'Arrow' },
  { shape: 'star', label: 'Star' },
  { shape: 'line', label: 'Line' }
]
const SWATCHES = ['#1f2328', '#5f6368', '#ffffff', '#ad521c', '#d93025', '#f9ab00', '#188038', '#1a73e8', '#a142f4', '#e8eaed', 'transparent']

/** SVG outlines for shapes that aren't boxes, in a 100 x 100 box stretched to the element. */
const SHAPE_PATH: Partial<Record<SlideShape, string>> = {
  triangle: 'M50 2 L98 98 L2 98 Z',
  diamond: 'M50 2 L98 50 L50 98 L2 50 Z',
  arrow: 'M2 32 L62 32 L62 6 L98 50 L62 94 L62 68 L2 68 Z',
  star: 'M50 3 L61.8 36.2 L97 36.9 L69 58.3 L79.4 92 L50 72 L20.6 92 L31 58.3 L3 36.9 L38.2 36.2 Z'
}

/** The CSS for one element (shared by the editor and the PDF export). */
function boxStyle(el: SlideElement, theme: PresentationData['theme']): CSSProperties {
  const s = el.style ?? {}
  return {
    position: 'absolute',
    left: el.x,
    top: el.y,
    width: el.w,
    height: el.h,
    transform: el.rotate ? `rotate(${el.rotate}deg)` : undefined,
    opacity: s.opacity,
    color: s.color ?? theme.text,
    fontFamily: s.font ?? theme.font,
    fontSize: s.fontSize ?? 24,
    fontWeight: s.bold ? 700 : 400,
    fontStyle: s.italic ? 'italic' : 'normal',
    textAlign: s.align ?? 'left',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: s.valign === 'middle' ? 'center' : s.valign === 'bottom' ? 'flex-end' : 'flex-start',
    lineHeight: 1.25,
    boxSizing: 'border-box',
    padding: el.type === 'text' ? '6px 10px' : '10px 16px',
    overflow: 'hidden',
    wordWrap: 'break-word'
  }
}

function ShapeBack({ el }: { el: SlideElement }) {
  const s = el.style ?? {}
  const fill = s.fill ?? '#e8eaed'
  const stroke = s.stroke && s.stroke !== 'transparent' ? s.stroke : 'none'
  const sw = s.strokeWidth ?? (stroke === 'none' ? 0 : 2)
  if (el.shape === 'line')
    return (
      <svg className="sl-shape" viewBox="0 0 100 100" preserveAspectRatio="none">
        <line x1="0" y1="50" x2="100" y2="50" stroke={s.stroke ?? s.fill ?? '#1f2328'} strokeWidth={Math.max(2, sw)} vectorEffect="non-scaling-stroke" />
      </svg>
    )
  if (el.shape === 'ellipse' || el.shape === 'rect' || el.shape === 'roundRect' || !el.shape)
    return (
      <div
        className="sl-shape"
        style={{ background: fill, border: sw ? `${sw}px solid ${stroke}` : undefined, borderRadius: el.shape === 'ellipse' ? '50%' : el.shape === 'roundRect' ? (s.radius ?? 18) : 0 }}
      />
    )
  return (
    <svg className="sl-shape" viewBox="0 0 100 100" preserveAspectRatio="none">
      <path d={SHAPE_PATH[el.shape]} fill={fill} stroke={stroke} strokeWidth={sw} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/** One slide, drawn at 960 x 540 and scaled. */
function SlideView({
  slide,
  theme,
  scale,
  selected,
  editing,
  onPointerDown,
  onDoubleClick,
  onEdit,
  children
}: {
  slide: Slide
  theme: PresentationData['theme']
  scale: number
  selected?: string | null
  editing?: string | null
  onPointerDown?: (e: React.PointerEvent, el: SlideElement | null) => void
  onDoubleClick?: (el: SlideElement) => void
  onEdit?: (el: SlideElement, html: string) => void
  children?: ReactNode
}) {
  return (
    <div className="sl-frame" style={{ width: W * scale, height: H * scale }}>
      <div
        className="sl-slide"
        style={{ width: W, height: H, transform: `scale(${scale})`, background: slide.background ?? theme.bg, color: theme.text, fontFamily: theme.font }}
        onPointerDown={onPointerDown ? (e) => e.target === e.currentTarget && onPointerDown(e, null) : undefined}
      >
        {slide.elements.map((el) => (
          <div
            key={el.id}
            className={`sl-el t-${el.type}${selected === el.id ? ' selected' : ''}${editing === el.id ? ' editing' : ''}`}
            style={boxStyle(el, theme)}
            onPointerDown={onPointerDown ? (e) => editing !== el.id && onPointerDown(e, el) : undefined}
            onDoubleClick={onDoubleClick ? () => onDoubleClick(el) : undefined}
          >
            {el.type === 'shape' && <ShapeBack el={el} />}
            {el.type === 'image' && el.src && <img className="sl-img" src={el.src} alt="" draggable={false} />}
            {el.type !== 'image' && (
              <RichText key={editing === el.id ? 'edit' : 'view'} html={el.html ?? ''} editable={editing === el.id} onChange={(h) => onEdit?.(el, h)} />
            )}
          </div>
        ))}
        {children}
      </div>
    </div>
  )
}

/** Text in a box; editable while editing, sanitized when saved. */
function RichText({ html, editable, onChange }: { html: string; editable: boolean; onChange: (html: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!ref.current) return
    ref.current.innerHTML = sanitizeHtml(html)
    if (editable) {
      ref.current.focus()
      const r = document.createRange()
      r.selectNodeContents(ref.current)
      const sel = window.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(r)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editable])
  return (
    <div
      ref={ref}
      className="sl-text"
      contentEditable={editable}
      suppressContentEditableWarning
      onBlur={(e) => editable && onChange(sanitizeHtml(e.currentTarget.innerHTML))}
      onInput={(e) => editable && onChange(sanitizeHtml(e.currentTarget.innerHTML))}
    />
  )
}

/** The whole deck as print-ready HTML (one 960 x 540 page per slide) for the PDF export. */
function deckHtml(data: PresentationData): string {
  const css = (o: CSSProperties): string =>
    Object.entries(o)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}:${typeof v === 'number' && !/opacity|fontWeight|lineHeight/.test(k) ? `${v}px` : v}`)
      .join(';')
  const shape = (el: SlideElement): string => {
    const s = el.style ?? {}
    const fill = s.fill ?? '#e8eaed'
    const stroke = s.stroke && s.stroke !== 'transparent' ? s.stroke : 'none'
    const sw = s.strokeWidth ?? (stroke === 'none' ? 0 : 2)
    if (el.shape === 'line') return `<svg style="position:absolute;inset:0;width:100%;height:100%" viewBox="0 0 100 100" preserveAspectRatio="none"><line x1="0" y1="50" x2="100" y2="50" stroke="${s.stroke ?? fill}" stroke-width="${Math.max(2, sw)}" vector-effect="non-scaling-stroke"/></svg>`
    if (!el.shape || el.shape === 'rect' || el.shape === 'roundRect' || el.shape === 'ellipse')
      return `<div style="position:absolute;inset:0;background:${fill};${sw ? `border:${sw}px solid ${stroke};` : ''}border-radius:${el.shape === 'ellipse' ? '50%' : el.shape === 'roundRect' ? `${s.radius ?? 18}px` : '0'}"></div>`
    return `<svg style="position:absolute;inset:0;width:100%;height:100%" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${SHAPE_PATH[el.shape]}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" vector-effect="non-scaling-stroke"/></svg>`
  }
  const pages = data.slides
    .map(
      (s) =>
        `<section style="position:relative;width:960px;height:540px;overflow:hidden;page-break-after:always;background:${s.background ?? data.theme.bg};color:${data.theme.text};font-family:${data.theme.font}">${s.elements
          .map(
            (el) =>
              `<div style="${css(boxStyle(el, data.theme))}">${el.type === 'shape' ? shape(el) : ''}${el.type === 'image' && el.src ? `<img src="${el.src}" style="width:100%;height:100%;object-fit:contain">` : ''}${el.type !== 'image' ? `<div style="position:relative">${sanitizeHtml(el.html ?? '')}</div>` : ''}</div>`
          )
          .join('')}</section>`
    )
    .join('')
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:960px 540px;margin:0}body{margin:0}ul,ol{margin:0;padding-left:1.2em}li{margin:.15em 0}p{margin:0}</style></head><body>${pages}</body></html>`
}

type Drag = { kind: 'move' | 'resize'; id: string; handle?: string; start: { x: number; y: number }; orig: SlideElement }

/** prism://slides/<id>: Presentation, Prism's slides editor. */
export function Presentation({ id, go, onDock, onAsk }: { id: string; go: (url: string) => void; onDock?: (text: string) => void; onAsk?: (text: string) => void }) {
  const { prism } = window
  const [data, setData] = useState<PresentationData | null | undefined>(undefined)
  const [cur, setCur] = useState(0)
  const [sel, setSel] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [scale, setScale] = useState(0.8)
  const [presenting, setPresenting] = useState<number | null>(null)
  const [menu, setMenu] = useState<'shape' | 'theme' | null>(null)
  const undo = useRef<string[]>([])
  const redo = useRef<string[]>([])
  const lastKey = useRef<string | null>(null)
  const drag = useRef<Drag | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const clip = useRef<SlideElement | null>(null)
  const imgPick = useRef<HTMLInputElement>(null)

  useEffect(() => void prism.slides.get(id).then(setData), [id])
  const status = useAutosave(data ?? undefined, (d) => prism.slides.save(id, d))

  // Claude changed this presentation (edit_slides): show it as one undoable change.
  useEffect(
    () =>
      prism.onFileChanged((f) => {
        if (f.kind !== 'slides' || f.id !== id) return
        void prism.slides.get(id).then((d) => {
          if (d) change((cur) => Object.assign(cur, d))
        })
      }),
    [id]
  )

  // Fit the slide to the stage.
  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const fit = (): void => setScale(Math.max(0.2, Math.min((el.clientWidth - 48) / W, (el.clientHeight - 48) / H)))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [data === undefined])

  /** Every change goes through here, so undo works. */
  const change = useCallback((fn: (d: PresentationData) => void, mergeKey?: string) => {
    setData((d) => {
      if (!d) return d
      // Repeated edits of the same thing (typing in one box) make a single undo step.
      if (!mergeKey || lastKey.current !== mergeKey) {
        undo.current.push(JSON.stringify(d))
        if (undo.current.length > 80) undo.current.shift()
      }
      lastKey.current = mergeKey ?? null
      redo.current = []
      const next = clone(d)
      fn(next)
      return next
    })
  }, [])
  const step = (from: React.MutableRefObject<string[]>, to: React.MutableRefObject<string[]>): void =>
    setData((d) => {
      const prev = from.current.pop()
      if (!d || !prev) return d
      to.current.push(JSON.stringify(d))
      return JSON.parse(prev) as PresentationData
    })

  const slide = data?.slides[Math.min(cur, (data?.slides.length ?? 1) - 1)]
  const selected = slide?.elements.find((e) => e.id === sel)
  const update = (patch: Partial<SlideElement> | ((el: SlideElement) => void)): void =>
    change((d) => {
      const el = d.slides[cur].elements.find((e) => e.id === sel)
      if (!el) return
      if (typeof patch === 'function') patch(el)
      else Object.assign(el, patch)
    })
  const style = (patch: NonNullable<SlideElement['style']>): void => update((el) => (el.style = { ...el.style, ...patch }))

  const addElement = (el: Omit<SlideElement, 'id'>): void => {
    const nid = uid()
    change((d) => void d.slides[cur].elements.push({ ...el, id: nid }))
    setSel(nid)
    setEditing(el.type === 'text' ? nid : null)
  }
  const addSlide = (after = cur, copyOf?: Slide): void => {
    change((d) => void d.slides.splice(after + 1, 0, copyOf ? { ...clone(copyOf), id: uid(), elements: copyOf.elements.map((e) => ({ ...clone(e), id: uid() })) } : { id: uid(), elements: [{ id: uid(), type: 'text', x: 64, y: 48, w: 832, h: 70, html: 'Title', style: { fontSize: 36, bold: true } }, { id: uid(), type: 'text', x: 64, y: 140, w: 832, h: 340, html: '<ul><li>Your point</li></ul>', style: { fontSize: 24 } }] }))
    setCur(after + 1)
    setSel(null)
  }
  const removeSlide = (i: number): void => {
    if (!data || data.slides.length < 2) return
    change((d) => void d.slides.splice(i, 1))
    setCur((c) => Math.max(0, Math.min(c, data.slides.length - 2)))
    setSel(null)
  }
  const moveSlide = (from: number, to: number): void => {
    if (!data || to < 0 || to >= data.slides.length || from === to) return
    change((d) => {
      const [s] = d.slides.splice(from, 1)
      d.slides.splice(to, 0, s)
    })
    setCur(to)
  }

  // Keyboard: delete, nudge, duplicate, copy/paste, undo/redo, present.
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (presenting !== null || !data) return
      const typing = editing !== null || (e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z' && !typing) return e.preventDefault(), step(e.shiftKey ? redo : undo, e.shiftKey ? undo : redo)
      if (mod && e.key.toLowerCase() === 'y' && !typing) return e.preventDefault(), step(redo, undo)
      if (e.key === 'F5' || (mod && e.key === 'Enter')) return e.preventDefault(), setPresenting(e.shiftKey ? cur : 0)
      if (e.key === 'Escape' && editing) return setEditing(null)
      if (typing) return
      if (selected && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault()
        change((d) => void (d.slides[cur].elements = d.slides[cur].elements.filter((x) => x.id !== selected.id)))
        setSel(null)
      } else if (selected && e.key.startsWith('Arrow')) {
        e.preventDefault()
        const n = e.shiftKey ? 10 : 1
        const dx = e.key === 'ArrowLeft' ? -n : e.key === 'ArrowRight' ? n : 0
        const dy = e.key === 'ArrowUp' ? -n : e.key === 'ArrowDown' ? n : 0
        update((el) => ((el.x += dx), (el.y += dy)))
      } else if (selected && mod && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        addElement({ ...clone(selected), x: selected.x + 20, y: selected.y + 20 })
      } else if (selected && mod && e.key.toLowerCase() === 'c') {
        clip.current = clone(selected)
      } else if (clip.current && mod && e.key.toLowerCase() === 'v') {
        e.preventDefault()
        addElement({ ...clone(clip.current), x: clip.current.x + 20, y: clip.current.y + 20 })
      } else if (!selected && (e.key === 'PageDown' || e.key === 'ArrowDown')) setCur((c) => Math.min(data.slides.length - 1, c + 1))
      else if (!selected && (e.key === 'PageUp' || e.key === 'ArrowUp')) setCur((c) => Math.max(0, c - 1))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  // Dragging and resizing, in slide coordinates.
  const onPointerDown = (e: React.PointerEvent, el: SlideElement | null): void => {
    if (!el) {
      setSel(null)
      setEditing(null)
      return
    }
    if (editing && editing !== el.id) setEditing(null)
    setSel(el.id)
    drag.current = { kind: 'move', id: el.id, start: { x: e.clientX, y: e.clientY }, orig: clone(el) }
    undo.current.push(JSON.stringify(data))
    e.preventDefault()
  }
  const startResize = (e: React.PointerEvent, handle: string): void => {
    if (!selected) return
    e.stopPropagation()
    e.preventDefault()
    drag.current = { kind: 'resize', id: selected.id, handle, start: { x: e.clientX, y: e.clientY }, orig: clone(selected) }
    undo.current.push(JSON.stringify(data))
  }
  useEffect(() => {
    const move = (e: PointerEvent): void => {
      const d = drag.current
      if (!d) return
      const dx = (e.clientX - d.start.x) / scale
      const dy = (e.clientY - d.start.y) / scale
      setData((cur0) => {
        if (!cur0) return cur0
        const next = clone(cur0)
        const el = next.slides[cur].elements.find((x) => x.id === d.id)
        if (!el) return cur0
        const o = d.orig
        if (d.kind === 'move') {
          // Snap to the slide's center lines and edges.
          let x = Math.round(o.x + dx)
          let y = Math.round(o.y + dy)
          const snapX = [0, W / 2 - o.w / 2, W - o.w]
          const snapY = [0, H / 2 - o.h / 2, H - o.h]
          for (const s of snapX) if (Math.abs(x - s) < 6) x = s
          for (const s of snapY) if (Math.abs(y - s) < 6) y = s
          el.x = x
          el.y = y
        } else {
          const h = d.handle ?? ''
          let { x, y, w, h: hh } = o
          if (h.includes('e')) w = Math.max(16, o.w + dx)
          if (h.includes('s')) hh = Math.max(16, o.h + dy)
          if (h.includes('w')) ((w = Math.max(16, o.w - dx)), (x = o.x + o.w - w))
          if (h.includes('n')) ((hh = Math.max(16, o.h - dy)), (y = o.y + o.h - hh))
          if (e.shiftKey && el.type === 'image') hh = (w * o.h) / o.w
          Object.assign(el, { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(hh) })
        }
        return next
      })
    }
    const up = (): void => {
      if (drag.current && data) {
        // A click without movement isn't an undo step.
        const last = undo.current[undo.current.length - 1]
        if (last === JSON.stringify(data)) undo.current.pop()
      }
      drag.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  })

  const addImage = (file: File): void => {
    if (!file.type.startsWith('image/')) return
    const r = new FileReader()
    r.onload = () => {
      const img = new Image()
      img.onload = () => {
        const k = Math.min(1, 600 / img.naturalWidth, 400 / img.naturalHeight)
        const w = Math.round(img.naturalWidth * k)
        const h = Math.round(img.naturalHeight * k)
        addElement({ type: 'image', x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), w, h, src: String(r.result) })
      }
      img.src = String(r.result)
    }
    r.readAsDataURL(file)
  }

  const exportPdf = async (): Promise<void> => {
    if (!data) return
    const path = await prism.slides.exportPdf(data.title, deckHtml(data))
    if (path) toast('Exported as PDF')
  }

  if (data === undefined) return <div className="pres" />
  if (data === null) return <div className="page"><p className="muted">This presentation was deleted or moved.</p></div>
  if (presenting !== null) return <Present data={data} start={presenting} onExit={(i) => (setPresenting(null), setCur(i))} />

  const fmt = (cmd: string, value?: string): void => {
    if (editing) document.execCommand(cmd, false, value)
  }

  // ----- Claude quick actions: the dock reads the deck (read_slides) and changes it (edit_slides) -----
  const head = `In my Prism presentation "${data.title}" (presentation id ${id}, open in this tab)`
  const n = cur + 1
  const slideActions: QuickAction[] = [
    { label: 'Speaker notes for this slide', prompt: () => `${head}: read it with read_slides, then write speaker notes for slide ${n} (3 to 6 natural sentences) and save them with edit_slides (notes).` },
    { label: 'Speaker notes for every slide', prompt: () => `${head}: read it with read_slides, then write speaker notes for every slide that has none and save them with edit_slides (notes).` },
    { label: 'Tighten this slide’s text', prompt: () => `${head}: read it with read_slides, then rewrite the text boxes on slide ${n} to be punchier and easier to read on a slide (short phrases, parallel bullets) with edit_slides (set_text). Keep the meaning.` },
    { label: 'Draft the next slide', prompt: () => `${head}: read it with read_slides, then add the slide that should follow slide ${n} (a title and 3 to 5 bullets) with edit_slides (add_slides after ${n}).` },
    { label: 'Slides from a topic…', draft: true, prompt: () => `${head}: add slides (edit_slides add_slides) about ` },
    { label: 'Review the deck', prompt: () => `${head}: read it with read_slides and review it: flow, clarity, slides with too much text, and what's missing. Don't change it yet; list concrete suggestions.` }
  ]


  return (
    <div className="pres" onClick={() => setMenu(null)}>
      <header className="pres-bar">
        <button className="icon-button" aria-label="Briefcase" title="Briefcase" onClick={() => go('prism://briefcase')}>
          <BriefcaseIcon size={17} />
        </button>
        <input className="pres-title" value={data.title} aria-label="Presentation title" onChange={(e) => change((d) => void (d.title = e.target.value), 'title')} />
        <span className="pres-status muted">{status === 'saving' ? 'Saving…' : 'Saved'}</span>
        <span className="spacer" />
        <ClaudeButton onDock={onDock} onAsk={onAsk} actions={slideActions} scope={() => `Slide ${cur + 1} of ${data.slides.length}`} seed={`About my presentation "${data.title}" (presentation id ${id}, open in this tab, slide ${cur + 1} of ${data.slides.length}): `} />
        <button className="icon-button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!undo.current.length} onClick={() => step(undo, redo)}><UndoIcon size={16} /></button>
        <button className="icon-button" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!redo.current.length} onClick={() => step(redo, undo)}><RedoIcon size={16} /></button>
        <span className="pres-sep" />
        <button className="ghost small" onClick={() => addElement({ type: 'text', x: 280, y: 220, w: 400, h: 80, html: 'Text', style: { fontSize: 28 } })}>Text</button>
        <div className="pres-drop">
          <button className="ghost small" onClick={(e) => (e.stopPropagation(), setMenu(menu === 'shape' ? null : 'shape'))}>Shape <ChevronDownIcon size={12} /></button>
          {menu === 'shape' && (
            <div className="pres-menu shapes" onClick={(e) => e.stopPropagation()}>
              {SHAPES.map((s) => (
                <button
                  key={s.shape}
                  title={s.label}
                  aria-label={s.label}
                  onClick={() => {
                    setMenu(null)
                    addElement({ type: 'shape', shape: s.shape, x: 380, y: 190, w: s.shape === 'line' ? 240 : 200, h: s.shape === 'line' ? 20 : 160, style: { fill: s.shape === 'line' ? undefined : data.theme.accent, stroke: s.shape === 'line' ? data.theme.text : undefined, color: '#ffffff', align: 'center', valign: 'middle' } })
                  }}
                >
                  <svg viewBox="0 0 100 100" width="28" height="28">
                    {s.shape === 'rect' && <rect x="8" y="20" width="84" height="60" />}
                    {s.shape === 'roundRect' && <rect x="8" y="20" width="84" height="60" rx="14" />}
                    {s.shape === 'ellipse' && <ellipse cx="50" cy="50" rx="42" ry="36" />}
                    {s.shape === 'line' && <line x1="8" y1="50" x2="92" y2="50" strokeWidth="6" />}
                    {SHAPE_PATH[s.shape] && <path d={SHAPE_PATH[s.shape]} />}
                  </svg>
                </button>
              ))}
            </div>
          )}
        </div>
        <button className="ghost small" onClick={() => imgPick.current?.click()}><ImageIcon size={14} /> Image</button>
        <input ref={imgPick} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && addImage(e.target.files[0])} />
        <div className="pres-drop">
          <button className="ghost small" onClick={(e) => (e.stopPropagation(), setMenu(menu === 'theme' ? null : 'theme'))}>Theme <ChevronDownIcon size={12} /></button>
          {menu === 'theme' && (
            <div className="pres-menu themes" onClick={(e) => e.stopPropagation()}>
              {THEMES.map((t) => (
                <button
                  key={t.name}
                  onClick={() => {
                    setMenu(null)
                    change((d) => {
                      const old = d.theme
                      d.theme = t.theme
                      // Text that used the old theme colors follows the new theme.
                      for (const s of d.slides) {
                        if (s.background === old.bg) s.background = undefined
                        for (const el of s.elements) {
                          if (el.style?.color === old.text) el.style.color = undefined
                          if (el.style?.fill === old.accent) el.style.fill = t.theme.accent
                          if (el.style?.color === old.accent) el.style.color = t.theme.accent
                        }
                      }
                    })
                  }}
                >
                  <span className="pres-theme-chip" style={{ background: t.theme.bg, color: t.theme.text, fontFamily: t.theme.heading }}>
                    Aa<i style={{ background: t.theme.accent }} />
                  </span>
                  {t.name}
                </button>
              ))}
            </div>
          )}
        </div>
        <span className="pres-sep" />
        <button className="ghost small" onClick={() => void exportPdf()}>Export PDF</button>
        <button className="primary small" onClick={() => setPresenting(cur)} title="Present (F5)"><PlayIcon size={13} /> Present</button>
      </header>

      <div className="pres-body">
        <aside className="pres-thumbs" aria-label="Slides">
          {data.slides.map((s, i) => (
            <div
              key={s.id}
              className={`pres-thumb${i === cur ? ' on' : ''}`}
              draggable
              onDragStart={(e) => e.dataTransfer.setData('text/slide', String(i))}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const from = Number(e.dataTransfer.getData('text/slide'))
                if (Number.isFinite(from)) moveSlide(from, i)
              }}
              onClick={() => (setCur(i), setSel(null), setEditing(null))}
            >
              <span className="pres-thumb-n">{i + 1}</span>
              <SlideView slide={s} theme={data.theme} scale={0.18} />
              <div className="pres-thumb-tools">
                <button className="icon-button small" aria-label="Duplicate slide" title="Duplicate" onClick={(e) => (e.stopPropagation(), addSlide(i, s))}><PlusIcon size={12} /></button>
                <button className="icon-button small" aria-label="Delete slide" title="Delete" disabled={data.slides.length < 2} onClick={(e) => (e.stopPropagation(), removeSlide(i))}><TrashIcon size={12} /></button>
              </div>
            </div>
          ))}
          <button className="ghost small pres-add" onClick={() => addSlide()}><PlusIcon size={14} /> New slide</button>
        </aside>

        <div className="pres-center">
          <div className="pres-stage" ref={stage} onPointerDown={(e) => e.target === e.currentTarget && (setSel(null), setEditing(null))}>
            {slide && (
              <SlideView
                slide={slide}
                theme={data.theme}
                scale={scale}
                selected={sel}
                editing={editing}
                onPointerDown={onPointerDown}
                onDoubleClick={(el) => el.type !== 'image' && (setSel(el.id), setEditing(el.id))}
                onEdit={(el, html) =>
                  change((d) => {
                    const t = d.slides[cur].elements.find((x) => x.id === el.id)
                    if (t) t.html = html
                  }, `text:${el.id}`)
                }
              >
                {selected && !editing && (
                  <div className="sl-handles" style={{ left: selected.x, top: selected.y, width: selected.w, height: selected.h, ['--inv' as string]: String(1 / scale) }}>
                    {['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((h) => (
                      <span key={h} className={`sl-h ${h}`} onPointerDown={(e) => startResize(e, h)} />
                    ))}
                  </div>
                )}
              </SlideView>
            )}
          </div>
          <textarea
            className="pres-notes"
            placeholder="Speaker notes"
            aria-label="Speaker notes"
            value={slide?.notes ?? ''}
            onChange={(e) => change((d) => void (d.slides[cur].notes = e.target.value), `notes:${cur}`)}
          />
        </div>

        <aside className="pres-panel" aria-label="Format">
          {!selected ? (
            <>
              <h3>Slide</h3>
              <label className="pres-field">
                <span>Background</span>
                <Swatches value={slide?.background ?? data.theme.bg} onPick={(c) => change((d) => void (d.slides[cur].background = c === 'transparent' ? undefined : c))} />
              </label>
              <p className="muted pres-tip">Double-click text to edit it. Drag to move, use the handles to resize. Arrow keys nudge (Shift for 10px). F5 presents.</p>
            </>
          ) : (
            <>
              <h3>{selected.type === 'text' ? 'Text box' : selected.type === 'shape' ? 'Shape' : 'Image'}</h3>
              {selected.type !== 'image' && (
                <>
                  <div className="pres-row">
                    <button className={`fmt${selected.style?.bold ? ' on' : ''}`} aria-label="Bold" onMouseDown={(e) => e.preventDefault()} onClick={() => (editing ? fmt('bold') : style({ bold: !selected.style?.bold }))}><b>B</b></button>
                    <button className={`fmt${selected.style?.italic ? ' on' : ''}`} aria-label="Italic" onMouseDown={(e) => e.preventDefault()} onClick={() => (editing ? fmt('italic') : style({ italic: !selected.style?.italic }))}><i>I</i></button>
                    <button className="fmt" aria-label="Underline" onMouseDown={(e) => e.preventDefault()} onClick={() => fmt('underline')}><u>U</u></button>
                    <button className="fmt" aria-label="Bulleted list" onMouseDown={(e) => e.preventDefault()} onClick={() => fmt('insertUnorderedList')}>•</button>
                    <button className="fmt" aria-label="Numbered list" onMouseDown={(e) => e.preventDefault()} onClick={() => fmt('insertOrderedList')}>1.</button>
                  </div>
                  <label className="pres-field">
                    <span>Font</span>
                    <select value={selected.style?.font ?? ''} onChange={(e) => style({ font: e.target.value || undefined })}>
                      <option value="">Theme font</option>
                      {FONTS.map((f, i) => (
                        <option key={f} value={f}>{FONT_NAMES[i]}</option>
                      ))}
                    </select>
                  </label>
                  <label className="pres-field">
                    <span>Size</span>
                    <input type="number" min={8} max={200} value={selected.style?.fontSize ?? 24} onChange={(e) => style({ fontSize: Number(e.target.value) || 24 })} />
                  </label>
                  <div className="pres-row">
                    {(['left', 'center', 'right'] as const).map((a) => (
                      <button key={a} className={`fmt${(selected.style?.align ?? 'left') === a ? ' on' : ''}`} onClick={() => style({ align: a })}>{a[0].toUpperCase() + a.slice(1)}</button>
                    ))}
                  </div>
                  <div className="pres-row">
                    {(['top', 'middle', 'bottom'] as const).map((a) => (
                      <button key={a} className={`fmt${(selected.style?.valign ?? 'top') === a ? ' on' : ''}`} onClick={() => style({ valign: a })}>{a[0].toUpperCase() + a.slice(1)}</button>
                    ))}
                  </div>
                  <label className="pres-field">
                    <span>Text color</span>
                    <Swatches value={selected.style?.color ?? data.theme.text} onPick={(c) => (editing ? fmt('foreColor', c) : style({ color: c === 'transparent' ? undefined : c }))} />
                  </label>
                </>
              )}
              {selected.type === 'shape' && (
                <>
                  <label className="pres-field">
                    <span>Fill</span>
                    <Swatches value={selected.style?.fill ?? '#e8eaed'} onPick={(c) => style({ fill: c })} />
                  </label>
                  <label className="pres-field">
                    <span>Outline</span>
                    <Swatches value={selected.style?.stroke ?? 'transparent'} onPick={(c) => style({ stroke: c, strokeWidth: c === 'transparent' ? 0 : (selected.style?.strokeWidth ?? 2) })} />
                  </label>
                </>
              )}
              <label className="pres-field">
                <span>Opacity</span>
                <input type="range" min={0.1} max={1} step={0.05} value={selected.style?.opacity ?? 1} onChange={(e) => style({ opacity: Number(e.target.value) })} />
              </label>
              <label className="pres-field">
                <span>Rotate</span>
                <input type="range" min={-180} max={180} step={1} value={selected.rotate ?? 0} onChange={(e) => update({ rotate: Number(e.target.value) || undefined })} />
              </label>
              <div className="pres-row">
                <button className="ghost small" onClick={() => change((d) => { const els = d.slides[cur].elements; const i = els.findIndex((x) => x.id === selected.id); els.push(...els.splice(i, 1)) })}>Bring to front</button>
                <button className="ghost small" onClick={() => change((d) => { const els = d.slides[cur].elements; const i = els.findIndex((x) => x.id === selected.id); els.unshift(...els.splice(i, 1)) })}>Send to back</button>
              </div>
              <div className="pres-row">
                <button className="ghost small" onClick={() => addElement({ ...clone(selected), x: selected.x + 20, y: selected.y + 20 })}>Duplicate</button>
                <button className="ghost small danger" onClick={() => (change((d) => void (d.slides[cur].elements = d.slides[cur].elements.filter((x) => x.id !== selected.id))), setSel(null))}>
                  <TrashIcon size={13} /> Delete
                </button>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  )
}

function Swatches({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  return (
    <span className="pres-swatches">
      {SWATCHES.map((c) => (
        <button
          key={c}
          type="button"
          className={`pres-sw${value === c ? ' on' : ''}${c === 'transparent' ? ' none' : ''}`}
          style={{ background: c === 'transparent' ? undefined : c }}
          aria-label={c === 'transparent' ? 'None' : c}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(c)}
        />
      ))}
      <input type="color" aria-label="Custom color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onPick(e.target.value)} />
    </span>
  )
}

/** Full-window slideshow: arrows, space or click to advance; Esc to leave. */
function Present({ data, start, onExit }: { data: PresentationData; start: number; onExit: (i: number) => void }) {
  const [i, setI] = useState(start)
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void root.current?.requestFullscreen?.().catch(() => {})
    const resize = (): void => setSize({ w: window.innerWidth, h: window.innerHeight })
    const key = (e: KeyboardEvent): void => {
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) setI((x) => Math.min(data.slides.length - 1, x + 1))
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) setI((x) => Math.max(0, x - 1))
      else if (e.key === 'Home') setI(0)
      else if (e.key === 'End') setI(data.slides.length - 1)
      else if (e.key === 'Escape') leave()
    }
    const fs = (): void => {
      if (!document.fullscreenElement) leave()
    }
    window.addEventListener('resize', resize)
    window.addEventListener('keydown', key)
    document.addEventListener('fullscreenchange', fs)
    return () => {
      window.removeEventListener('resize', resize)
      window.removeEventListener('keydown', key)
      document.removeEventListener('fullscreenchange', fs)
    }
  })
  const leave = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    onExit(i)
  }
  const scale = Math.min(size.w / W, size.h / H)
  return (
    <div className="pres-show" ref={root} onClick={() => setI((x) => Math.min(data.slides.length - 1, x + 1))}>
      <SlideView slide={data.slides[i]} theme={data.theme} scale={scale} />
      <div className="pres-show-bar" onClick={(e) => e.stopPropagation()}>
        <button aria-label="Previous slide" onClick={() => setI((x) => Math.max(0, x - 1))}>‹</button>
        <span>{i + 1} / {data.slides.length}</span>
        <button aria-label="Next slide" onClick={() => setI((x) => Math.min(data.slides.length - 1, x + 1))}>›</button>
        <button aria-label="End slideshow" onClick={leave}><CloseIcon size={14} /></button>
      </div>
    </div>
  )
}
