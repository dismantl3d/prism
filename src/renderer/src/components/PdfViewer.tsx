import { useCallback, useEffect, useRef, useState } from 'react'
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { PDFDocument, rgb, StandardFonts, type PDFCheckBox, type PDFDropdown, type PDFTextField } from 'pdf-lib'
import { ClaudeButton } from './ClaudeButton'
import { DownloadIcon, FolderIcon, MinusIcon, PlusIcon, RedoIcon, TrashIcon, UndoIcon } from './icons'
import { toast } from './Toasts'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

type Tool = 'select' | 'text' | 'draw' | 'highlight' | 'rect' | 'ellipse' | 'line' | 'arrow'
type ShapeKind = 'rect' | 'ellipse' | 'line' | 'arrow' | 'highlight'

/** Everything added on top of the PDF, in page units at 100% (top-left origin). */
type Ann =
  | { id: string; page: number; type: 'text'; x: number; y: number; text: string; size: number; color: string; bold: boolean }
  | { id: string; page: number; type: 'ink'; points: [number, number][]; color: string; width: number }
  | { id: string; page: number; type: ShapeKind; x: number; y: number; w: number; h: number; color: string; width: number }

/** A spot to fill: a real form field, or a "Name: ______" blank found in the text. */
interface Spot {
  id: string
  page: number
  kind: 'text' | 'checkbox' | 'choice' | 'blank'
  label: string
  x: number
  y: number
  w: number
  h: number
  field?: string
  options?: string[]
  multiline?: boolean
}

interface PageInfo {
  w: number
  h: number
  view: number[]
}

interface Snapshot {
  anns: Ann[]
  values: Record<string, string | boolean>
}

const COLORS = ['#1f1f1f', '#1a56db', '#d93025', '#188038', '#f9ab00', '#9334e6']
const HIGHLIGHT = '#ffd400'
const uid = (): string => Math.random().toString(36).slice(2, 10)
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v))
/** pdf-lib's standard fonts only know Latin-1. */
const latin = (s: string): string => s.replace(/[^\n\x20-\x7e\xa0-\xff]/g, (c) => ({ '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', '•': '-' })[c] ?? '?')
const hexRgb = (hex: string) => {
  const n = parseInt(hex.replace('#', ''), 16)
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

/** prism://pdf?src=…: Prism's PDF viewer. Read, mark up, fill in, save, and let Claude help. */
export function PdfViewer({ tabId, src, onDock, onAsk }: { tabId: number; src: string; onDock?: (t: string) => void; onAsk?: (t: string) => void }) {
  const { prism } = window
  const [doc, setDoc] = useState<pdfjs.PDFDocumentProxy | null>(null)
  const [error, setError] = useState('')
  const [pages, setPages] = useState<PageInfo[]>([])
  const [spots, setSpots] = useState<Spot[]>([])
  const [text, setText] = useState('')
  const [scale, setScale] = useState(1.25)
  const [tool, setTool] = useState<Tool>('select')
  const [color, setColor] = useState(COLORS[0])
  const [size, setSize] = useState(12)
  const [bold, setBold] = useState(false)
  const [width, setWidth] = useState(2)
  const [anns, setAnns] = useState<Ann[]>([])
  const [values, setValues] = useState<Record<string, string | boolean>>({})
  const [selected, setSelected] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const original = useRef<Uint8Array | null>(null)
  const undo = useRef<Snapshot[]>([])
  const redo = useRef<Snapshot[]>([])
  const state = useRef<Snapshot>({ anns, values })
  state.current = { anns, values }
  const name = (() => {
    try {
      return decodeURIComponent(new URL(src).pathname.split('/').pop() || 'Document.pdf')
    } catch {
      return 'Document.pdf'
    }
  })()

  /** Every change goes through here, so it can be undone. */
  const commit = useCallback((next: Partial<Snapshot>) => {
    undo.current.push(state.current)
    if (undo.current.length > 100) undo.current.shift()
    redo.current = []
    if (next.anns) setAnns(next.anns)
    if (next.values) setValues(next.values)
    setDirty(true)
  }, [])
  const step = (from: React.MutableRefObject<Snapshot[]>, to: React.MutableRefObject<Snapshot[]>): void => {
    const prev = from.current.pop()
    if (!prev) return
    to.current.push(state.current)
    setAnns(prev.anns)
    setValues(prev.values)
    setSelected(null)
  }

  // ----- Loading: pages, text, form fields and blanks -----
  useEffect(() => {
    let live = true
    let loaded: pdfjs.PDFDocumentProxy | null = null
    setError('')
    void (async () => {
      try {
        const bytes = await prism.pdf.fetch(src)
        original.current = bytes.slice()
        loaded = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise
        if (!live) return
        const infos: PageInfo[] = []
        const found: Spot[] = []
        const initial: Record<string, string | boolean> = {}
        const parts: string[] = []
        for (let n = 1; n <= loaded.numPages; n++) {
          const page = await loaded.getPage(n)
          const vp = page.getViewport({ scale: 1 })
          infos.push({ w: vp.width, h: vp.height, view: page.view })
          // Form fields.
          const widgets: Spot[] = []
          for (const a of (await page.getAnnotations()) as Record<string, unknown>[]) {
            if (a.subtype !== 'Widget' || !a.fieldName) continue
            const ft = String(a.fieldType)
            const kind: Spot['kind'] | null = ft === 'Tx' ? 'text' : ft === 'Ch' ? 'choice' : ft === 'Btn' && a.checkBox ? 'checkbox' : null
            if (!kind) continue
            const r = vp.convertToViewportRectangle(a.rect as number[])
            const x = Math.min(r[0], r[2])
            const y = Math.min(r[1], r[3])
            const s: Spot = {
              id: `f${found.length + widgets.length}`,
              page: n - 1,
              kind,
              field: String(a.fieldName),
              label: String(a.alternativeText || a.fieldName),
              x,
              y,
              w: Math.abs(r[2] - r[0]),
              h: Math.abs(r[3] - r[1]),
              options: kind === 'choice' ? ((a.options as { displayValue?: string; exportValue?: string }[]) ?? []).map((o) => String(o.displayValue ?? o.exportValue ?? '')) : undefined,
              multiline: Boolean(a.multiLine)
            }
            const v = a.fieldValue
            if (kind === 'checkbox') initial[s.id] = Boolean(v && v !== 'Off')
            else if (typeof v === 'string' && v) initial[s.id] = v
            widgets.push(s)
          }
          found.push(...widgets)
          // Text, and blanks drawn as underscores ("Name: ________").
          const tc = await page.getTextContent()
          let line = ''
          const lines: string[] = []
          let prev: { str: string; y: number } | null = null
          for (const it of tc.items as { str: string; transform: number[]; width: number; height: number; hasEOL?: boolean }[]) {
            line += it.str
            if (it.hasEOL) {
              lines.push(line)
              line = ''
            } else line += ' '
            const runs = [...it.str.matchAll(/_{3,}/g)]
            for (const m of runs) {
              const frac = m.index! / Math.max(1, it.str.length)
              const len = m[0].length / Math.max(1, it.str.length)
              const [px, py] = vp.convertToViewportPoint(it.transform[4] + it.width * frac, it.transform[5])
              const h = Math.max(8, it.height || Math.abs(it.transform[3]) || 10)
              const box = { x: px, y: py - h * 1.05, w: Math.max(24, it.width * len), h: h * 1.3 }
              if (widgets.some((wd) => box.x < wd.x + wd.w && wd.x < box.x + box.w && box.y < wd.y + wd.h && wd.y < box.y + box.h)) continue
              const before = it.str.slice(0, m.index).replace(/[_\s:]+$/, '').trim()
              const label = (before || (prev && Math.abs(prev.y - it.transform[5]) < 3 ? prev.str.replace(/[_\s:]+$/, '').trim() : '') || 'Blank').slice(-60)
              found.push({ id: `b${found.length}`, page: n - 1, kind: 'blank', label, ...box })
            }
            if (it.str.trim()) prev = { str: it.str, y: it.transform[5] }
          }
          if (line) lines.push(line)
          parts.push(`[Page ${n}]\n${lines.join('\n').replace(/[ \t]+/g, ' ').trim()}`)
        }
        if (!live) return
        setDoc(loaded)
        setPages(infos)
        setSpots(found)
        setValues(initial)
        setText(parts.join('\n\n'))
      } catch (e) {
        if (live) setError(String((e as Error).message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))
      }
    })()
    return () => {
      live = false
      void loaded?.destroy()
    }
  }, [src])

  // ----- Claude: what's open here, and filling spots on request -----
  useEffect(() => {
    if (!doc) return
    const t = setTimeout(
      () =>
        void prism.pdf.register(tabId, {
          title: name,
          src,
          pages: doc.numPages,
          text,
          spots: spots.map((s) => ({ id: s.id, label: s.label, type: s.kind, page: s.page + 1, value: values[s.id] ?? (s.kind === 'checkbox' ? false : ''), options: s.options }))
        }),
      400
    )
    return () => clearTimeout(t)
  }, [doc, text, spots, values, tabId])
  useEffect(() => () => void prism.pdf.register(tabId, null), [tabId])
  useEffect(
    () =>
      prism.pdf.onFill((f) => {
        if (f.tabId !== tabId) return
        const next = { ...state.current.values }
        for (const v of f.values) next[v.id] = v.value
        commit({ values: next })
        toast(`Claude filled ${f.values.length} spot${f.values.length === 1 ? '' : 's'}. Check them, then save.`, { undo: () => step(undo, redo) })
      }),
    [tabId]
  )

  // ----- Keyboard -----
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z' && !typing) (e.preventDefault(), step(undo, redo))
      else if (mod && e.key.toLowerCase() === 'y' && !typing) (e.preventDefault(), step(redo, undo))
      else if (mod && e.key.toLowerCase() === 's') (e.preventDefault(), void save())
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selected && !typing) {
        e.preventDefault()
        commit({ anns: state.current.anns.filter((a) => a.id !== selected) })
        setSelected(null)
      } else if (e.key === 'Escape' && !typing) (setSelected(null), setTool('select'))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  // ----- Saving: fields filled in, markup drawn into the pages -----
  async function save(): Promise<void> {
    if (!original.current) return
    setSaving(true)
    try {
      const pdf = await PDFDocument.load(original.current, { ignoreEncryption: true })
      const font = await pdf.embedFont(StandardFonts.Helvetica)
      const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold)
      const form = pdf.getForm()
      for (const s of spots) {
        const v = values[s.id]
        if (v === undefined) continue
        if (s.field) {
          try {
            const field = form.getField(s.field)
            if (s.kind === 'checkbox') (v ? (field as PDFCheckBox).check() : (field as PDFCheckBox).uncheck())
            else if (s.kind === 'choice') (field as PDFDropdown).select(String(v))
            else (field as PDFTextField).setText(latin(String(v)))
          } catch {
            /* a field pdf-lib can't change: leave it */
          }
        }
      }
      const pdfPages = pdf.getPages()
      const at = (p: number, x: number, y: number): { x: number; y: number } => ({ x: pages[p].view[0] + x, y: pages[p].view[3] - y })
      for (const s of spots) {
        const v = values[s.id]
        if (s.kind !== 'blank' || typeof v !== 'string' || !v.trim()) continue
        const fs = clamp(s.h * 0.62, 7, 12)
        const p = at(s.page, s.x + 2, s.y + s.h * 0.78)
        pdfPages[s.page]?.drawText(latin(v), { x: p.x, y: p.y, size: fs, font, color: rgb(0.05, 0.1, 0.35) })
      }
      for (const a of anns) {
        const page = pdfPages[a.page]
        if (!page) continue
        if (a.type === 'text') {
          const f = a.bold ? boldFont : font
          latin(a.text)
            .split('\n')
            .forEach((ln, i) => {
              const p = at(a.page, a.x, a.y + a.size * (i + 1) * 1.18 - a.size * 0.22)
              page.drawText(ln, { x: p.x, y: p.y, size: a.size, font: f, color: hexRgb(a.color) })
            })
        } else if (a.type === 'ink') {
          for (let i = 1; i < a.points.length; i++) page.drawLine({ start: at(a.page, ...a.points[i - 1]), end: at(a.page, ...a.points[i]), thickness: a.width, color: hexRgb(a.color) })
        } else if (a.type === 'highlight') {
          const p = at(a.page, a.x, a.y + a.h)
          page.drawRectangle({ x: p.x, y: p.y, width: a.w, height: a.h, color: hexRgb(a.color), opacity: 0.35 })
        } else if (a.type === 'rect') {
          const p = at(a.page, a.x, a.y + a.h)
          page.drawRectangle({ x: p.x, y: p.y, width: a.w, height: a.h, borderColor: hexRgb(a.color), borderWidth: a.width })
        } else if (a.type === 'ellipse') {
          const p = at(a.page, a.x + a.w / 2, a.y + a.h / 2)
          page.drawEllipse({ x: p.x, y: p.y, xScale: Math.abs(a.w) / 2, yScale: Math.abs(a.h) / 2, borderColor: hexRgb(a.color), borderWidth: a.width })
        } else {
          const s = at(a.page, a.x, a.y)
          const e = at(a.page, a.x + a.w, a.y + a.h)
          page.drawLine({ start: s, end: e, thickness: a.width, color: hexRgb(a.color) })
          if (a.type === 'arrow') {
            const ang = Math.atan2(e.y - s.y, e.x - s.x)
            const len = 8 + a.width * 2
            for (const d of [-0.45, 0.45]) page.drawLine({ start: e, end: { x: e.x - len * Math.cos(ang + d), y: e.y - len * Math.sin(ang + d) }, thickness: a.width, color: hexRgb(a.color) })
          }
        }
      }
      const bytes = await pdf.save()
      const path = await prism.pdf.save(name, bytes)
      if (path) {
        setDirty(false)
        toast(`Saved ${path.split(/[\\/]/).pop()}`)
      }
    } catch (e) {
      toast(`Couldn't save: ${(e as Error).message}`)
    } finally {
      setSaving(false)
    }
  }

  const fit = (): void => {
    const box = document.querySelector('.pdf-pages')
    if (box && pages[0]) setScale(clamp((box.clientWidth - 48) / pages[0].w, 0.4, 3))
  }

  if (error) {
    return (
      <div className="page pdf-error">
        <h1>Can't open this PDF</h1>
        <p className="muted">{error}</p>
        <div className="row">
          {/^https?:/.test(src) && <button className="ghost small" onClick={() => void prism.tabs.create(src)}>Try the original</button>}
          <button className="ghost small" onClick={() => void prism.pdf.openFile().then((u) => u && void prism.tabs.create(`prism://pdf?src=${encodeURIComponent(u)}`))}>Open a PDF file</button>
        </div>
      </div>
    )
  }

  const pdfHead = `In the PDF "${name}" open in Prism's PDF viewer (tab ${tabId})`
  const tools: { id: Tool; label: string; glyph: string }[] = [
    { id: 'select', label: 'Select and move (V)', glyph: '↖' },
    { id: 'text', label: 'Add text (T)', glyph: 'T' },
    { id: 'draw', label: 'Draw (P)', glyph: '✎' },
    { id: 'highlight', label: 'Highlight (H)', glyph: '▮' },
    { id: 'rect', label: 'Rectangle', glyph: '▭' },
    { id: 'ellipse', label: 'Ellipse', glyph: '◯' },
    { id: 'line', label: 'Line', glyph: '╱' },
    { id: 'arrow', label: 'Arrow', glyph: '➚' }
  ]
  const sel = anns.find((a) => a.id === selected)
  const filled = spots.filter((s) => values[s.id] !== undefined && values[s.id] !== '' && values[s.id] !== false).length

  return (
    <div className={`pdf tool-${tool}`}>
      <header className="pdf-bar" role="toolbar" aria-label="PDF tools">
        <strong className="pdf-name" title={src}>{name}{dirty ? ' •' : ''}</strong>
        <span className="muted small-text">{doc ? `${doc.numPages} page${doc.numPages === 1 ? '' : 's'}` : 'Opening…'}{spots.length ? ` · ${filled}/${spots.length} filled` : ''}</span>
        <span className="pdf-sep" />
        <div className="pdf-tools">
          {tools.map((t) => (
            <button key={t.id} className={`pdf-tool${tool === t.id ? ' on' : ''}`} title={t.label} aria-label={t.label} aria-pressed={tool === t.id} onClick={() => (setTool(t.id), setSelected(null))}>
              {t.glyph}
            </button>
          ))}
        </div>
        <span className="pdf-sep" />
        <div className="pdf-swatches" role="radiogroup" aria-label="Color">
          {(tool === 'highlight' ? [HIGHLIGHT, '#7ee787', '#7cc4fa', '#ff9ec4'] : COLORS).map((c) => (
            <button key={c} role="radio" aria-checked={color === c} aria-label={c} className={`pdf-swatch${color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => {
              setColor(c)
              if (sel && 'color' in sel) commit({ anns: anns.map((a) => (a.id === sel.id ? { ...a, color: c } : a)) })
            }} />
          ))}
        </div>
        {(tool === 'text' || sel?.type === 'text') && (
          <>
            <select aria-label="Text size" value={sel?.type === 'text' ? sel.size : size} onChange={(e) => {
              const v = Number(e.target.value)
              setSize(v)
              if (sel?.type === 'text') commit({ anns: anns.map((a) => (a.id === sel.id ? { ...a, size: v } : a)) })
            }}>
              {[8, 9, 10, 11, 12, 14, 16, 18, 24, 32].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <button className={`pdf-tool${(sel?.type === 'text' ? sel.bold : bold) ? ' on' : ''}`} aria-label="Bold" title="Bold" onClick={() => {
              setBold((b) => !b)
              if (sel?.type === 'text') commit({ anns: anns.map((a) => (a.id === sel.id && a.type === 'text' ? { ...a, bold: !a.bold } : a)) })
            }}><b>B</b></button>
          </>
        )}
        {['draw', 'rect', 'ellipse', 'line', 'arrow'].includes(tool) && (
          <select aria-label="Line width" value={width} onChange={(e) => setWidth(Number(e.target.value))}>
            {[1, 2, 3, 5, 8].map((n) => <option key={n} value={n}>{n} pt</option>)}
          </select>
        )}
        <span className="pdf-sep" />
        <button className="icon-button" aria-label="Undo" title="Undo (Ctrl+Z)" onClick={() => step(undo, redo)}><UndoIcon size={16} /></button>
        <button className="icon-button" aria-label="Redo" title="Redo (Ctrl+Y)" onClick={() => step(redo, undo)}><RedoIcon size={16} /></button>
        {selected && <button className="icon-button" aria-label="Delete" title="Delete (Del)" onClick={() => (commit({ anns: anns.filter((a) => a.id !== selected) }), setSelected(null))}><TrashIcon size={16} /></button>}
        <span className="spacer" />
        <button className="icon-button" aria-label="Zoom out" onClick={() => setScale((s) => clamp(s - 0.15, 0.4, 3))}><MinusIcon size={15} /></button>
        <button className="ghost small" onClick={fit} title="Fit to width">{Math.round(scale * 100)}%</button>
        <button className="icon-button" aria-label="Zoom in" onClick={() => setScale((s) => clamp(s + 0.15, 0.4, 3))}><PlusIcon size={15} /></button>
        <span className="pdf-sep" />
        <ClaudeButton
          onDock={onDock}
          onAsk={onAsk}
          seed={`${pdfHead}: `}
          scope={() => `${name}${spots.length ? ` · ${spots.length} spots to fill` : ''}`}
          actions={[
            { label: 'Summarize', prompt: () => `${pdfHead}: read it with read_pdf and summarize it: what it is, the key points, and anything I need to do (deadlines, signatures, payments).` },
            ...(spots.length ? [{ label: 'Fill in what you know about me', hint: 'Name, address…', prompt: () => `${pdfHead}: read it with read_pdf, then fill every spot you can from what you know about me (my profile and what I've told you) with fill_pdf. Don't guess: leave anything you don't know empty, never fill passwords, card or bank numbers, ID numbers or signatures, and then list what's still empty for me.` }] : []),
            { label: 'Key dates and deadlines', prompt: () => `${pdfHead}: read it with read_pdf and list every date, deadline and amount in it, and what each one is for.` },
            { label: 'Explain it simply', prompt: () => `${pdfHead}: read it with read_pdf and explain it in plain language, as if I'm new to this.` },
            { label: 'Ask about this PDF…', draft: true, prompt: () => `${pdfHead}, ` }
          ]}
        />
        <button className="ghost small" onClick={() => void prism.pdf.openFile().then((u) => u && void prism.tabs.create(`prism://pdf?src=${encodeURIComponent(u)}`))} title="Open a PDF from this computer"><FolderIcon size={14} /> Open</button>
        <button className="primary small" disabled={saving || !doc} onClick={() => void save()} title="Save a copy with your changes (Ctrl+S)"><DownloadIcon size={14} /> {saving ? 'Saving…' : 'Save'}</button>
      </header>

      <div className="pdf-pages" onPointerDown={(e) => e.target === e.currentTarget && setSelected(null)}>
        {!doc && <div className="pdf-loading"><span className="spinner" /></div>}
        {doc &&
          pages.map((p, i) => (
            <PageView
              key={i}
              doc={doc}
              index={i}
              info={p}
              scale={scale}
              tool={tool}
              anns={anns.filter((a) => a.page === i)}
              spots={spots.filter((s) => s.page === i)}
              values={values}
              selected={selected}
              editing={editing}
              style={{ color: tool === 'highlight' ? (COLORS.includes(color) ? HIGHLIGHT : color) : color, size, bold, width }}
              onAdd={(a) => {
                commit({ anns: [...state.current.anns, a] })
                if (a.type === 'text') setEditing(a.id)
                setSelected(a.id)
              }}
              onChange={(id, patch, record) => {
                const next = state.current.anns.map((a) => (a.id === id ? ({ ...a, ...patch } as Ann) : a))
                if (record) commit({ anns: next })
                else setAnns(next)
              }}
              onSelect={setSelected}
              onEdit={setEditing}
              onValue={(id, v) => commit({ values: { ...state.current.values, [id]: v } })}
              onRemove={(id) => setAnns(state.current.anns.filter((a) => a.id !== id))}
            />
          ))}
      </div>
    </div>
  )
}

function PageView({
  doc,
  index,
  info,
  scale,
  tool,
  anns,
  spots,
  values,
  selected,
  editing,
  style,
  onAdd,
  onChange,
  onSelect,
  onEdit,
  onValue,
  onRemove
}: {
  doc: pdfjs.PDFDocumentProxy
  index: number
  info: PageInfo
  scale: number
  tool: Tool
  anns: Ann[]
  spots: Spot[]
  values: Record<string, string | boolean>
  selected: string | null
  editing: string | null
  style: { color: string; size: number; bold: boolean; width: number }
  onAdd: (a: Ann) => void
  onChange: (id: string, patch: Partial<Ann>, record: boolean) => void
  onSelect: (id: string | null) => void
  onEdit: (id: string | null) => void
  onValue: (id: string, v: string | boolean) => void
  onRemove: (id: string) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<Ann | null>(null)
  const [visible, setVisible] = useState(index < 3)

  // Render only pages near the screen.
  useEffect(() => {
    const el = overlay.current?.parentElement
    if (!el) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setVisible(true), { rootMargin: '800px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!visible) return
    let task: { cancel: () => void; promise: Promise<void> } | null = null
    let live = true
    void doc.getPage(index + 1).then((page) => {
      if (!live || !canvas.current) return
      const dpr = window.devicePixelRatio || 1
      const vp = page.getViewport({ scale: scale * dpr })
      const c = canvas.current
      c.width = Math.floor(vp.width)
      c.height = Math.floor(vp.height)
      task = page.render({ canvasContext: c.getContext('2d')!, viewport: vp }) as unknown as { cancel: () => void; promise: Promise<void> }
      task.promise.catch(() => {})
    })
    return () => {
      live = false
      task?.cancel()
    }
  }, [doc, index, scale, visible])

  const point = (e: React.PointerEvent): [number, number] => {
    const r = overlay.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale]
  }
  const down = (e: React.PointerEvent): void => {
    if (tool === 'select' || e.button !== 0 || e.target !== overlay.current) {
      if (e.target === overlay.current) onSelect(null)
      return
    }
    e.preventDefault()
    const [x, y] = point(e)
    if (tool === 'text') {
      onAdd({ id: uid(), page: index, type: 'text', x, y: y - style.size * 0.6, text: '', size: style.size, color: style.color, bold: style.bold })
      return
    }
    overlay.current!.setPointerCapture(e.pointerId)
    const start: Ann =
      tool === 'draw'
        ? { id: uid(), page: index, type: 'ink', points: [[x, y]], color: style.color, width: style.width }
        : { id: uid(), page: index, type: tool as ShapeKind, x, y, w: 0, h: 0, color: style.color, width: style.width }
    setDraft(start)
  }
  const move = (e: React.PointerEvent): void => {
    if (!draft) return
    const [x, y] = point(e)
    if (draft.type === 'ink') setDraft({ ...draft, points: [...draft.points, [x, y]] })
    else if (draft.type !== 'text') setDraft({ ...draft, w: x - draft.x, h: y - draft.y })
  }
  const up = (): void => {
    if (!draft) return
    let a = draft
    if (a.type !== 'ink' && a.type !== 'text' && a.type !== 'line' && a.type !== 'arrow') {
      // Boxes keep a positive size whichever way they were dragged.
      a = { ...a, x: Math.min(a.x, a.x + a.w), y: Math.min(a.y, a.y + a.h), w: Math.abs(a.w), h: Math.abs(a.h) }
    }
    const big = a.type === 'ink' ? a.points.length > 1 : a.type !== 'text' && Math.hypot(a.w, a.h) > 3
    if (big) onAdd(a)
    setDraft(null)
  }
  /** Moving a selected annotation by dragging it. */
  const drag = (a: Ann, e: React.PointerEvent): void => {
    if (tool !== 'select') return
    e.stopPropagation()
    onSelect(a.id)
    if (editing === a.id) return
    const [x0, y0] = point(e)
    const orig = a
    let moved = false
    const mv = (ev: PointerEvent): void => {
      const r = overlay.current!.getBoundingClientRect()
      const dx = (ev.clientX - r.left) / scale - x0
      const dy = (ev.clientY - r.top) / scale - y0
      if (!moved && Math.hypot(dx, dy) < 2) return
      moved = true
      onChange(a.id, orig.type === 'ink' ? { points: orig.points.map(([px, py]) => [px + dx, py + dy] as [number, number]) } : { x: orig.x + dx, y: orig.y + dy }, false)
    }
    const end = (ev: PointerEvent): void => {
      window.removeEventListener('pointermove', mv)
      window.removeEventListener('pointerup', end)
      if (!moved) return
      const r = overlay.current!.getBoundingClientRect()
      const dx = (ev.clientX - r.left) / scale - x0
      const dy = (ev.clientY - r.top) / scale - y0
      // Back to where it started, then record the move as one undoable step.
      onChange(a.id, orig.type === 'ink' ? { points: orig.points } : { x: orig.x, y: orig.y }, false)
      onChange(a.id, orig.type === 'ink' ? { points: orig.points.map(([px, py]) => [px + dx, py + dy] as [number, number]) } : { x: orig.x + dx, y: orig.y + dy }, true)
    }
    window.addEventListener('pointermove', mv)
    window.addEventListener('pointerup', end)
  }

  const shapes = [...anns.filter((a) => a.type !== 'text'), ...(draft && draft.type !== 'text' ? [draft] : [])]
  const W = info.w * scale
  const H = info.h * scale
  return (
    <div className="pdf-page" style={{ width: W, height: H }} aria-label={`Page ${index + 1}`}>
      <canvas ref={canvas} style={{ width: W, height: H }} />
      <div ref={overlay} className="pdf-overlay" onPointerDown={down} onPointerMove={move} onPointerUp={up}>
        {spots.map((s) => {
          const box = { left: s.x * scale, top: s.y * scale, width: s.w * scale, height: s.h * scale }
          const v = values[s.id]
          if (s.kind === 'checkbox')
            return <input key={s.id} type="checkbox" className="pdf-field check" style={box} checked={Boolean(v)} aria-label={s.label} title={s.label} onChange={(e) => onValue(s.id, e.target.checked)} />
          if (s.kind === 'choice')
            return (
              <select key={s.id} className="pdf-field" style={{ ...box, fontSize: clamp(s.h * scale * 0.6, 9, 16) }} value={String(v ?? '')} aria-label={s.label} title={s.label} onChange={(e) => onValue(s.id, e.target.value)}>
                <option value="" />
                {s.options?.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            )
          const Tag = s.multiline ? 'textarea' : 'input'
          return (
            <Tag
              key={s.id}
              className={`pdf-field${s.kind === 'blank' ? ' blank' : ''}`}
              style={{ ...box, fontSize: clamp(s.h * scale * (s.kind === 'blank' ? 0.58 : 0.62), 8, 18) }}
              value={String(v ?? '')}
              placeholder={s.kind === 'blank' ? '' : undefined}
              aria-label={s.label}
              title={s.label}
              onChange={(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onValue(s.id, e.target.value)}
            />
          )
        })}
        {anns.map((a) =>
          a.type !== 'text' ? null : editing === a.id ? (
            <textarea
              key={a.id}
              autoFocus
              className="pdf-text editing"
              style={{ left: a.x * scale, top: a.y * scale, fontSize: a.size * scale, color: a.color, fontWeight: a.bold ? 700 : 400 }}
              value={a.text}
              rows={Math.max(1, a.text.split('\n').length)}
              cols={Math.max(4, ...a.text.split('\n').map((l) => l.length + 1))}
              aria-label="Text"
              onChange={(e) => onChange(a.id, { text: e.target.value }, false)}
              onBlur={() => {
                onEdit(null)
                if (!a.text.trim()) onRemove(a.id)
              }}
              onKeyDown={(e) => e.key === 'Escape' && (e.currentTarget as HTMLTextAreaElement).blur()}
            />
          ) : (
            <div
              key={a.id}
              className={`pdf-text${selected === a.id ? ' on' : ''}`}
              style={{ left: a.x * scale, top: a.y * scale, fontSize: a.size * scale, color: a.color, fontWeight: a.bold ? 700 : 400 }}
              onPointerDown={(e) => drag(a, e)}
              onDoubleClick={() => onEdit(a.id)}
            >
              {a.text}
            </div>
          )
        )}
      </div>
      <svg className="pdf-svg" width={W} height={H} viewBox={`0 0 ${info.w} ${info.h}`}>
        <defs>
          <marker id={`arrow-${index}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" fill="context-stroke" />
          </marker>
        </defs>
        {shapes.map((a) => {
          const common = { key: a.id, className: `pdf-ann${selected === a.id ? ' on' : ''}`, onPointerDown: (e: React.PointerEvent) => drag(a, e) }
          if (a.type === 'ink') return <polyline {...common} points={a.points.map((p) => p.join(',')).join(' ')} fill="none" stroke={a.color} strokeWidth={a.width} strokeLinecap="round" strokeLinejoin="round" />
          const x = Math.min(a.x, a.x + a.w)
          const y = Math.min(a.y, a.y + a.h)
          if (a.type === 'highlight') return <rect {...common} x={x} y={y} width={Math.abs(a.w)} height={Math.abs(a.h)} fill={a.color} opacity={0.35} style={{ mixBlendMode: 'multiply' }} />
          if (a.type === 'rect') return <rect {...common} x={x} y={y} width={Math.abs(a.w)} height={Math.abs(a.h)} fill="transparent" stroke={a.color} strokeWidth={a.width} />
          if (a.type === 'ellipse') return <ellipse {...common} cx={a.x + a.w / 2} cy={a.y + a.h / 2} rx={Math.abs(a.w) / 2} ry={Math.abs(a.h) / 2} fill="transparent" stroke={a.color} strokeWidth={a.width} />
          return <line {...common} x1={a.x} y1={a.y} x2={a.x + a.w} y2={a.y + a.h} stroke={a.color} strokeWidth={a.width} strokeLinecap="round" markerEnd={a.type === 'arrow' ? `url(#arrow-${index})` : undefined} />
        })}
      </svg>
      <span className="pdf-page-num">{index + 1}</span>
    </div>
  )
}

