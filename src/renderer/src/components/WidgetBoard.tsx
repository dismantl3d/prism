import { useEffect, useRef, useState } from 'react'
import type { BoardItem, LearningPlan, PrismConfig, WidgetInfo } from '@shared/types'
import { CheckIcon, CloseIcon, FolderIcon, GripIcon, LearnIcon, PencilIcon, PlusIcon, ResizeIcon, SparkIcon, TrashIcon } from './icons'

const ROW = 44
const GAP = 12

/** A widget's HTML in a sandboxed frame. It gets the theme and its saved data, and can save data back. */
function WidgetFrame({ item, info, tokens }: { item: BoardItem; info: WidgetInfo; tokens: Record<string, string> }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const { prism } = window
  useEffect(() => {
    const onMessage = (e: MessageEvent): void => {
      if (e.source !== frame.current?.contentWindow) return
      const d = e.data as { type?: string; data?: unknown; id?: string; name?: string; input?: string; maxAge?: number; url?: string }
      if (d?.type === 'prism-save') void prism.widgets.saveData(item.id, d.data).catch(() => {})
      // Live widgets: run a read-only workflow (results are cached) and get its output back.
      if (d?.type === 'prism-flow' && typeof d.name === 'string') {
        const reply = (r: { output?: string; error?: string }): void =>
          frame.current?.contentWindow?.postMessage({ type: 'prism-flow-result', id: d.id, ...r }, '*')
        prism.widgets
          .runFlow(d.name, String(d.input ?? ''), Number(d.maxAge) || 60)
          .then(reply)
          .catch((err: Error) => reply({ error: err.message }))
      }
      if (d?.type === 'prism-open' && typeof d.url === 'string' && /^https?:\/\//.test(d.url)) void prism.tabs.create(d.url)
      const answer = (type: string, p: Promise<string>): void => {
        p.then((output) => frame.current?.contentWindow?.postMessage({ type: `${type}-result`, id: d.id, output }, '*')).catch((err: Error) =>
          frame.current?.contentWindow?.postMessage({ type: `${type}-result`, id: d.id, error: err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }, '*')
        )
      }
      if (d?.type === 'prism-fetch' && typeof d.url === 'string') answer('prism-fetch', prism.widgets.fetch(d.url))
      if (d?.type === 'prism-ask' && typeof (d as { prompt?: string }).prompt === 'string') answer('prism-ask', prism.widgets.ask((d as { prompt: string }).prompt, Number(d.maxAge) || 60))
      // Claude's new widgets take the height their content needs (once), so nothing scrolls.
      if (d?.type === 'prism-content' && item.fit && typeof (d as { height?: number }).height === 'number') {
        const rows = Math.ceil(((d as { height: number }).height + 34 + GAP) / (ROW + GAP))
        void prism.widgets.fit(item.id, Math.ceil(rows / 2))
      }
      if (d?.type === 'prism-error') console.warn(`[widget ${info.name}]`, (d as { message?: string }).message)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [item.id, item.fit])
  const init = async (): Promise<void> => {
    const data = await prism.widgets.data(item.id)
    const win = frame.current?.contentWindow
    // Older widgets listen for prism-theme; newer ones for prism-init with their data.
    win?.postMessage({ type: 'prism-theme', tokens }, '*')
    win?.postMessage({ type: 'prism-init', tokens, data, size: { w: item.w, h: item.h } }, '*')
  }
  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ type: 'prism-theme', tokens }, '*')
  }, [tokens])
  return <iframe ref={frame} className="widget-frame" title={info.title} src={info.url} sandbox="allow-scripts" onLoad={() => void init()} />
}

function LearningWidget({ plans }: { plans: LearningPlan[] }) {
  const { prism } = window
  const [index, setIndex] = useState(0)
  const plan = plans[Math.min(index, plans.length - 1)]
  if (!plan) {
    return (
      <div className="learning-empty">
        <LearnIcon size={22} />
        <p>Ask Claude in Learning mode for a syllabus or study schedule, and it shows up here.</p>
      </div>
    )
  }
  const done = plan.items.filter((i) => i.done).length
  const today = new Date().toISOString().slice(0, 10)
  return (
    <div className="learning">
      <div className="learning-head">
        {plans.length > 1 ? (
          <select aria-label="Learning plan" value={index} onChange={(e) => setIndex(Number(e.target.value))}>
            {plans.map((p, i) => <option key={p.id} value={i}>{p.title}</option>)}
          </select>
        ) : (
          <strong>{plan.title}</strong>
        )}
        <span className="learning-count">{done} of {plan.items.length}</span>
      </div>
      <div className="learning-bar"><span style={{ width: `${(done / Math.max(1, plan.items.length)) * 100}%` }} /></div>
      <ul>
        {plan.items.map((it, i) => (
          <li key={i} className={`${it.done ? 'done' : ''}${it.date && it.date < today && !it.done ? ' late' : ''}`}>
            <button
              role="checkbox"
              aria-checked={Boolean(it.done)}
              className="learning-check"
              onClick={() => void prism.plans.save({ ...plan, items: plan.items.map((x, j) => (j === i ? { ...x, done: !x.done } : x)) })}
            >
              {it.done && <CheckIcon size={12} />}
            </button>
            <span className="learning-item">
              <span>{it.title}</span>
              {(it.date || it.notes) && <small>{[it.date && new Date(`${it.date}T12:00`).toLocaleDateString([], { month: 'short', day: 'numeric' }), it.notes].filter(Boolean).join(' · ')}</small>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

interface Props {
  config: PrismConfig
  editing: boolean
  /** Send a prompt to Claude now. */
  onAskClaude: (prompt: string) => void
  /** Open the dock with a message started, for the user to finish. */
  onDraft: (text: string) => void
}

/** The board is a 12-column grid of small cells; widgets sit anywhere on it, never overlapping. */
const COLS = 12
const CELL_H = 44
const CELL_GAP = 12

interface Placed {
  item: BoardItem
  x: number
  y: number
  cols: number
  rows: number
}

/**
 * Where each widget sits. `col`/`row`/`cols`/`rows` are this board's own units; `w`/`h` (4 columns,
 * ~90px rows) are what older files and Claude's tools write. When `w`/`h` no longer match the
 * saved cells (Claude resized it), the size comes from `w`/`h` again.
 */
export function placeAll(board: BoardItem[]): Placed[] {
  const out: Placed[] = []
  const free = (x: number, y: number, c: number, r: number): boolean =>
    x >= 0 && y >= 0 && x + c <= COLS && out.every((p) => x + c <= p.x || p.x + p.cols <= x || y + r <= p.y || p.y + p.rows <= y)
  const first = (c: number, r: number): { x: number; y: number } => {
    for (let y = 0; ; y++) for (let x = 0; x + c <= COLS; x++) if (free(x, y, c, r)) return { x, y }
  }
  // Widgets with a saved spot go first, so newly added ones fill the gaps around them.
  const order = [...board].sort((a, b) => Number(b.col !== undefined) - Number(a.col !== undefined))
  for (const item of order) {
    const fine = item.cols !== undefined && item.rows !== undefined && Math.ceil(item.cols / 3) === item.w && Math.ceil(item.rows / 2) === item.h
    const cols = Math.max(2, Math.min(COLS, fine ? item.cols! : item.w * 3))
    const rows = Math.max(2, fine ? item.rows! : item.h * 2)
    const spot = item.col !== undefined && item.row !== undefined && free(item.col, item.row, cols, rows) ? { x: item.col, y: item.row } : first(cols, rows)
    out.push({ item, ...spot, cols, rows })
  }
  return out
}

const toItem = (p: Placed): BoardItem => ({ ...p.item, col: p.x, row: p.y, cols: p.cols, rows: p.rows, w: Math.ceil(p.cols / 3), h: Math.ceil(p.rows / 2) })

/** The New Tab widget board: drag widgets anywhere and resize them from the corner, in Customize. */
export function WidgetBoard({ config, editing, onAskClaude, onDraft }: Props) {
  const { prism } = window
  const board = config.layout.home.board ?? []
  const placed = placeAll(board)
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; cols: number; rows: number; ok: boolean } | null>(null)
  const [library, setLibrary] = useState(false)
  const [idea, setIdea] = useState('')
  const grid = useRef<HTMLDivElement>(null)

  const save = (next: Placed[]): void => void prism.config.updateLayout({ home: { ...config.layout.home, board: next.map(toItem) } })
  const infoOf = (name: string): WidgetInfo | undefined => config.widgets.find((w) => w.name === name)
  const fits = (id: string, x: number, y: number, cols: number, rows: number): boolean =>
    x >= 0 && y >= 0 && x + cols <= COLS && placed.every((p) => p.item.id === id || x + cols <= p.x || p.x + p.cols <= x || y + rows <= p.y || p.y + p.rows <= y)

  // Remember computed spots, so widgets stay put from now on (only when something was unplaced).
  useEffect(() => {
    if (placed.some((p) => p.item.col !== p.x || p.item.row !== p.y || p.item.cols !== p.cols || p.item.rows !== p.rows)) save(placed)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(board)])

  /** Pointer drag for moving (from the title bar) and resizing (from the corner), snapped to cells. */
  const startDrag = (p: Placed, mode: 'move' | 'resize', e: React.PointerEvent): void => {
    if ((e.target as HTMLElement).closest('button:not(.grip):not(.board-resize)')) return
    e.preventDefault()
    e.stopPropagation()
    const el = grid.current
    if (!el) return
    const colW = (el.clientWidth - CELL_GAP * (COLS - 1)) / COLS
    const x0 = e.clientX
    const y0 = e.clientY
    let cur = { id: p.item.id, x: p.x, y: p.y, cols: p.cols, rows: p.rows, ok: true }
    const move = (ev: PointerEvent): void => {
      const dx = Math.round((ev.clientX - x0) / (colW + CELL_GAP))
      const dy = Math.round((ev.clientY - y0) / (CELL_H + CELL_GAP))
      const next =
        mode === 'move'
          ? { ...cur, x: Math.max(0, Math.min(COLS - p.cols, p.x + dx)), y: Math.max(0, p.y + dy) }
          : { ...cur, cols: Math.max(2, Math.min(COLS - p.x, p.cols + dx)), rows: Math.max(2, Math.min(24, p.rows + dy)) }
      next.ok = fits(p.item.id, next.x, next.y, next.cols, next.rows)
      cur = next
      setDrag(next)
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setDrag(null)
      if (cur.ok && (cur.x !== p.x || cur.y !== p.y || cur.cols !== p.cols || cur.rows !== p.rows))
        save(placed.map((q) => (q.item.id === p.item.id ? { ...q, x: cur.x, y: cur.y, cols: cur.cols, rows: cur.rows } : q)))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  /** Keyboard: arrows move the widget one cell (or resize it, on the corner button) when there's room. */
  const nudge = (p: Placed, mode: 'move' | 'resize', e: React.KeyboardEvent): void => {
    const dx = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    const dy = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!dx && !dy) return
    e.preventDefault()
    const n = mode === 'move' ? { ...p, x: p.x + dx, y: p.y + dy } : { ...p, cols: Math.max(2, p.cols + dx), rows: Math.max(2, p.rows + dy) }
    if (fits(p.item.id, n.x, n.y, n.cols, n.rows)) save(placed.map((q) => (q.item.id === p.item.id ? n : q)))
  }

  const bottom = Math.max(0, ...placed.map((p) => p.y + p.rows), drag ? drag.y + drag.rows : 0)
  const available = [...config.widgets.filter((w) => w.source !== 'builtin' || !board.some((b) => b.widget === w.name)), ...config.widgetLibrary]

  return (
    <section className={`board${editing ? ' editing' : ''}${drag ? ' dragging-any' : ''}`} aria-label="Widgets">
      {board.length === 0 && !editing && (
        <p className="board-empty">
          No widgets yet. Choose <strong>Customize</strong> to add a clock, notes, a to-do list and more, or have Claude make one.
        </p>
      )}
      <div
        className="board-grid free"
        ref={grid}
        style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${bottom + (editing ? 4 : 0)}, ${CELL_H}px)`, gap: CELL_GAP }}
      >
        {editing &&
          Array.from({ length: (bottom + 4) * COLS }, (_, i) => (
            <span key={`c${i}`} className="board-cell" style={{ gridColumn: (i % COLS) + 1, gridRow: Math.floor(i / COLS) + 1 }} aria-hidden="true" />
          ))}
        {placed.map((p) => {
          const { item } = p
          const info = infoOf(item.widget)
          const pos = drag?.id === item.id ? drag : p
          return (
            <div
              key={item.id}
              className={`board-item${drag?.id === item.id ? (drag.ok ? ' moving' : ' blocked') : ''}`}
              style={{ gridColumn: `${pos.x + 1} / span ${pos.cols}`, gridRow: `${pos.y + 1} / span ${pos.rows}` }}
            >
              {editing && (
                <div className="board-item-bar" onPointerDown={(e) => startDrag(p, 'move', e)}>
                  <button className="grip" aria-label={`Move ${info?.title ?? item.widget}: drag, or use the arrow keys`} onKeyDown={(e) => nudge(p, 'move', e)}>
                    <GripIcon />
                  </button>
                  <span className="board-item-title">{info?.title ?? item.widget}</span>
                  {info?.source === 'user' && (
                    <>
                      <button className="icon-button" aria-label={`Edit ${info.title} with Claude`} onClick={() => onDraft(`Edit my New Tab widget "${info.name}" (${info.title}): `)}>
                        <PencilIcon size={14} />
                      </button>
                      <button className="icon-button" aria-label={`Open the ${info.title} folder`} onClick={() => void prism.widgets.openFolder(info.name)}>
                        <FolderIcon size={14} />
                      </button>
                    </>
                  )}
                  <button className="icon-button" aria-label={`Remove ${info?.title ?? item.widget}`} onClick={() => save(placed.filter((q) => q.item.id !== item.id))}>
                    <TrashIcon size={14} />
                  </button>
                </div>
              )}
              <div className="board-item-body">
                {!info ? (
                  <p className="muted widget-missing">This widget's files are missing.</p>
                ) : info.source === 'builtin' && info.name === 'learning' ? (
                  <LearningWidget plans={config.learningPlans} />
                ) : (
                  <WidgetFrame item={item} info={info} tokens={config.theme.tokens} />
                )}
              </div>
              {editing && (
                <button
                  className="board-resize"
                  onPointerDown={(e) => startDrag(p, 'resize', e)}
                  onKeyDown={(e) => nudge(p, 'resize', e)}
                  aria-label={`Resize ${info?.title ?? item.widget}: drag, or use the arrow keys`}
                >
                  <ResizeIcon />
                </button>
              )}
            </div>
          )
        })}
      </div>
      {editing && (
        <button className="board-add free" onClick={() => setLibrary(true)}>
          <PlusIcon size={18} />
          <span>Add a widget</span>
        </button>
      )}

      {library && (
        <div className="widget-library" role="dialog" aria-label="Add a widget">
          <header>
            <h2>Add a widget</h2>
            <button className="icon-button" aria-label="Close" onClick={() => setLibrary(false)}>
              <CloseIcon />
            </button>
          </header>
          <form
            className="widget-idea"
            onSubmit={(e) => {
              e.preventDefault()
              if (!idea.trim()) return
              onAskClaude(
                `Make me a New Tab widget: ${idea.trim()}. Build it with save_widget as one self-contained HTML file that follows the Prism theme tokens, and save any state with prism-save.`
              )
              setIdea('')
              setLibrary(false)
            }}
          >
            <SparkIcon size={16} />
            <input value={idea} placeholder="Describe a widget and Claude will build it, e.g. “a habit tracker for 3 habits”" onChange={(e) => setIdea(e.target.value)} />
            <button className="primary small" type="submit" disabled={!idea.trim()}>Create</button>
          </form>
          <div className="widget-grid">
            {available.map((w) => (
              <button
                key={`${w.source}-${w.name}`}
                className="widget-option"
                onClick={() => {
                  void (config.widgetLibrary.includes(w) ? prism.widgets.add(w.name) : prism.widgets.place(w.name))
                  setLibrary(false)
                }}
              >
                <strong>{w.title}</strong>
                <span>{w.description || 'A widget from your Prism folder.'}</span>
                <small>{w.source === 'module' ? 'From a module' : config.widgetLibrary.includes(w) ? `Library · ${w.size.w}×${w.size.h}` : `Yours · ${w.size.w}×${w.size.h}`}</small>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
