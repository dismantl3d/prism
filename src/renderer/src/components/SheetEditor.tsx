import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Cell, CellStyle, ChartSpec, ChartType, Merge, SheetData } from '@shared/types'
import { ClaudeButton, type QuickAction } from './ClaudeButton'
import { Chart } from './Chart'
import { ColorMenu, FONTS, HIGHLIGHTS, SIZES, TitleField, ToolButton, useAutosave } from './editorKit'
import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  BoldIcon,
  ChartIcon,
  ColAddIcon,
  ColDelIcon,
  EraseIcon,
  FillIcon,
  HighlightIcon,
  ItalicIcon,
  MergeIcon,
  RedoIcon,
  RowAddIcon,
  RowDelIcon,
  ShiftUpIcon,
  TextColorIcon,
  UnderlineIcon,
  UndoIcon,
  UnmergeIcon,
  WrapIcon
} from './editorIcons'
import { DownloadIcon, SheetIcon, TrashIcon } from './icons'

const DEFAULT_W = 104
const DEFAULT_H = 26
const key = (r: number, c: number): string => `${r},${c}`
const colName = (c: number): string => {
  let s = ''
  let n = c + 1
  while (n > 0) {
    const m = (n - 1) % 26
    s = String.fromCharCode(65 + m) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

interface Sel {
  r0: number
  c0: number
  r1: number
  c1: number
}
const norm = (s: Sel): Sel => ({ r0: Math.min(s.r0, s.r1), c0: Math.min(s.c0, s.c1), r1: Math.max(s.r0, s.r1), c1: Math.max(s.c0, s.c1) })

/** Shift every keyed thing at or past `at` by `by` along rows or columns, dropping what falls in a deleted range. */
function shift(sheet: SheetData, axis: 'r' | 'c', at: number, by: number): SheetData {
  const cells: SheetData['cells'] = {}
  for (const [k, v] of Object.entries(sheet.cells)) {
    let [r, c] = k.split(',').map(Number)
    const i = axis === 'r' ? r : c
    if (by < 0 && i >= at && i < at - by) continue
    if (i >= at) {
      if (axis === 'r') r += by
      else c += by
    }
    cells[key(r, c)] = v
  }
  const sizes = (m: Record<number, number>): Record<number, number> => {
    const out: Record<number, number> = {}
    for (const [k, v] of Object.entries(m)) {
      const i = Number(k)
      if (by < 0 && i >= at && i < at - by) continue
      out[i >= at ? i + by : i] = v
    }
    return out
  }
  const merges = sheet.merges
    .filter((m) => (by >= 0 ? true : !((axis === 'r' ? m.r : m.c) >= at && (axis === 'r' ? m.r : m.c) < at - by)))
    .map((m) => (axis === 'r' ? (m.r >= at ? { ...m, r: m.r + by } : m) : m.c >= at ? { ...m, c: m.c + by } : m))
  const charts =
    axis === 'c'
      ? sheet.charts.map((ch) => ({
          ...ch,
          x: ch.x >= at ? Math.max(0, ch.x + by) : ch.x,
          y: ch.y.filter((y) => !(by < 0 && y >= at && y < at - by)).map((y) => (y >= at ? y + by : y))
        }))
      : sheet.charts
  return {
    ...sheet,
    cells,
    merges,
    charts,
    rows: axis === 'r' ? Math.max(1, sheet.rows + by) : sheet.rows,
    cols: axis === 'c' ? Math.max(1, sheet.cols + by) : sheet.cols,
    rowHeights: axis === 'r' ? sizes(sheet.rowHeights) : sheet.rowHeights,
    colWidths: axis === 'c' ? sizes(sheet.colWidths) : sheet.colWidths
  }
}

function toCsv(sheet: SheetData): string {
  let maxR = -1
  let maxC = -1
  for (const [k, v] of Object.entries(sheet.cells)) {
    if (!v.v) continue
    const [r, c] = k.split(',').map(Number)
    maxR = Math.max(maxR, r)
    maxC = Math.max(maxC, c)
  }
  const lines: string[] = []
  for (let r = 0; r <= maxR; r++) {
    const row: string[] = []
    for (let c = 0; c <= maxC; c++) {
      const v = sheet.cells[key(r, c)]?.v ?? ''
      row.push(/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
    }
    lines.push(row.join(','))
  }
  return lines.join('\r\n')
}

const CHART_LABELS: Record<ChartType, string> = {
  bar: 'Column',
  hbar: 'Bar',
  line: 'Line',
  area: 'Area',
  pie: 'Pie',
  donut: 'Donut',
  scatter: 'Dots'
}

export function SheetEditor({ id, onDock, onAsk }: { id: string; onDock?: (text: string) => void; onAsk?: (text: string) => void }) {
  const { prism } = window
  const [sheet, setSheetState] = useState<SheetData>()
  const [missing, setMissing] = useState(false)
  const [sel, setSel] = useState<Sel>({ r0: 0, c0: 0, r1: 0, c1: 0 })
  const [editing, setEditing] = useState<{ r: number; c: number; value: string } | null>(null)
  const undo = useRef<SheetData[]>([])
  const redo = useRef<SheetData[]>([])
  const dragging = useRef(false)
  const grid = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void prism.files.get<SheetData>('sheet', id).then((s) => (s ? setSheetState(s) : setMissing(true)))
  }, [id])

  const saved = useAutosave(sheet, (s) => prism.files.save('sheet', id, s))

  // Claude changed this sheet (edit_sheet): show it as one undoable change.
  useEffect(
    () =>
      prism.onFileChanged((f) => {
        if (f.kind === 'sheet' && f.id === id) void prism.files.get<SheetData>('sheet', id).then((d) => d && change(() => d))
      }),
    [id]
  )

  /** Every change goes through here so it can be undone. */
  const change = useCallback((fn: (s: SheetData) => SheetData) => {
    setSheetState((s) => {
      if (!s) return s
      undo.current.push(s)
      if (undo.current.length > 60) undo.current.shift()
      redo.current = []
      return fn(s)
    })
  }, [])

  const s = sheet
  const box = norm(sel)
  const merges = s?.merges ?? []
  const mergeAt = (r: number, c: number): Merge | undefined => merges.find((m) => m.r === r && m.c === c)
  const covered = useMemo(() => {
    const set = new Set<string>()
    for (const m of merges) for (let r = m.r; r < m.r + m.rs; r++) for (let c = m.c; c < m.c + m.cs; c++) if (r !== m.r || c !== m.c) set.add(key(r, c))
    return set
  }, [merges])

  const activeCell: Cell | undefined = s?.cells[key(sel.r0, sel.c0)]
  const st: CellStyle = activeCell?.s ?? {}

  const styleSel = (patch: Partial<CellStyle> | ((old: CellStyle) => Partial<CellStyle>)): void =>
    change((sh) => {
      const cells = { ...sh.cells }
      for (let r = box.r0; r <= box.r1; r++)
        for (let c = box.c0; c <= box.c1; c++) {
          const old = cells[key(r, c)] ?? { v: '' }
          const p = typeof patch === 'function' ? patch(old.s ?? {}) : patch
          const next = { ...(old.s ?? {}), ...p }
          for (const k of Object.keys(next) as (keyof CellStyle)[]) if (next[k] === undefined) delete next[k]
          cells[key(r, c)] = { ...old, s: next }
        }
      return { ...sh, cells }
    })

  const setValue = (r: number, c: number, v: string): void =>
    change((sh) => ({ ...sh, cells: { ...sh.cells, [key(r, c)]: { ...(sh.cells[key(r, c)] ?? {}), v } } }))

  const clearSel = (): void =>
    change((sh) => {
      const cells = { ...sh.cells }
      for (let r = box.r0; r <= box.r1; r++) for (let c = box.c0; c <= box.c1; c++) if (cells[key(r, c)]) cells[key(r, c)] = { ...cells[key(r, c)], v: '' }
      return { ...sh, cells }
    })

  /** Delete the selected cells and move the cells below them up. */
  const deleteCellsUp = (): void =>
    change((sh) => {
      const h = box.r1 - box.r0 + 1
      const cells = { ...sh.cells }
      for (let c = box.c0; c <= box.c1; c++) {
        for (let r = box.r0; r < sh.rows; r++) {
          const from = cells[key(r + h, c)]
          if (from) cells[key(r, c)] = from
          else delete cells[key(r, c)]
        }
      }
      return { ...sh, cells }
    })

  const merge = (): void => {
    if (box.r0 === box.r1 && box.c0 === box.c1) return
    change((sh) => ({
      ...sh,
      merges: [
        ...sh.merges.filter((m) => m.r + m.rs - 1 < box.r0 || m.r > box.r1 || m.c + m.cs - 1 < box.c0 || m.c > box.c1),
        { r: box.r0, c: box.c0, rs: box.r1 - box.r0 + 1, cs: box.c1 - box.c0 + 1 }
      ]
    }))
  }
  const unmerge = (): void =>
    change((sh) => ({
      ...sh,
      merges: sh.merges.filter((m) => m.r + m.rs - 1 < box.r0 || m.r > box.r1 || m.c + m.cs - 1 < box.c0 || m.c > box.c1)
    }))
  const selHasMerge = merges.some((m) => !(m.r + m.rs - 1 < box.r0 || m.r > box.r1 || m.c + m.cs - 1 < box.c0 || m.c > box.c1))

  const addChart = (): void =>
    change((sh) => {
      const x = box.c0
      const y = box.c1 > box.c0 ? Array.from({ length: box.c1 - box.c0 }, (_, i) => box.c0 + 1 + i) : [box.c0 + 1]
      const spec: ChartSpec = { id: `${Date.now().toString(36)}`, type: 'bar', title: sh.cells[key(0, y[0])]?.v || 'Chart', x, y }
      return { ...sh, charts: [...sh.charts, spec] }
    })

  const undoOnce = (): void => {
    const prev = undo.current.pop()
    if (!prev || !sheet) return
    redo.current.push(sheet)
    setSheetState(prev)
  }
  const redoOnce = (): void => {
    const next = redo.current.pop()
    if (!next || !sheet) return
    undo.current.push(sheet)
    setSheetState(next)
  }

  const move = (dr: number, dc: number, extend = false): void => {
    if (!s) return
    const r = Math.max(0, Math.min(s.rows - 1, sel.r1 + dr))
    const c = Math.max(0, Math.min(s.cols - 1, sel.c1 + dc))
    setSel(extend ? { ...sel, r1: r, c1: c } : { r0: r, c0: c, r1: r, c1: c })
  }

  const commit = (dr = 0, dc = 0): void => {
    if (!editing) return
    if ((s?.cells[key(editing.r, editing.c)]?.v ?? '') !== editing.value) setValue(editing.r, editing.c, editing.value)
    setEditing(null)
    if (dr || dc) {
      const r = Math.max(0, editing.r + dr)
      const c = Math.max(0, editing.c + dc)
      setSel({ r0: r, c0: c, r1: r, c1: c })
    }
    grid.current?.focus()
  }

  const onKey = (e: React.KeyboardEvent): void => {
    if (editing || !s) return
    const ctrl = e.ctrlKey || e.metaKey
    if (ctrl && e.key.toLowerCase() === 'z') return e.preventDefault(), e.shiftKey ? redoOnce() : undoOnce()
    if (ctrl && e.key.toLowerCase() === 'y') return e.preventDefault(), redoOnce()
    if (ctrl && e.key.toLowerCase() === 'b') return e.preventDefault(), styleSel({ b: !st.b })
    if (ctrl && e.key.toLowerCase() === 'i') return e.preventDefault(), styleSel({ i: !st.i })
    if (ctrl && e.key.toLowerCase() === 'u') return e.preventDefault(), styleSel({ u: !st.u })
    if (ctrl && e.key.toLowerCase() === 'a') return e.preventDefault(), setSel({ r0: 0, c0: 0, r1: s.rows - 1, c1: s.cols - 1 })
    if (ctrl && e.key.toLowerCase() === 'c') {
      e.preventDefault()
      const lines: string[] = []
      for (let r = box.r0; r <= box.r1; r++) {
        const row: string[] = []
        for (let c = box.c0; c <= box.c1; c++) row.push(s.cells[key(r, c)]?.v ?? '')
        lines.push(row.join('\t'))
      }
      void prism.copy(lines.join('\n'))
      return
    }
    const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
    if (arrows[e.key]) return e.preventDefault(), move(...arrows[e.key], e.shiftKey)
    if (e.key === 'Tab') return e.preventDefault(), move(0, e.shiftKey ? -1 : 1)
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault()
      setEditing({ r: sel.r0, c: sel.c0, value: activeCell?.v ?? '' })
      return
    }
    if (e.key === 'Delete' || e.key === 'Backspace') return e.preventDefault(), clearSel()
    if (e.key.length === 1 && !ctrl && !e.altKey) {
      e.preventDefault()
      setSel({ r0: sel.r0, c0: sel.c0, r1: sel.r0, c1: sel.c0 })
      setEditing({ r: sel.r0, c: sel.c0, value: e.key })
    }
  }

  const onPaste = (e: React.ClipboardEvent): void => {
    if (editing) return
    const text = e.clipboardData.getData('text/plain')
    if (!text) return
    e.preventDefault()
    const rows = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'))
    change((sh) => {
      const cells = { ...sh.cells }
      rows.forEach((row, i) => row.forEach((v, j) => (cells[key(sel.r0 + i, sel.c0 + j)] = { ...(cells[key(sel.r0 + i, sel.c0 + j)] ?? {}), v })))
      return { ...sh, cells, rows: Math.max(sh.rows, sel.r0 + rows.length + 5), cols: Math.max(sh.cols, sel.c0 + Math.max(...rows.map((r) => r.length))) }
    })
  }

  const resizeCol = (c: number, e: React.MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startW = s?.colWidths[c] ?? DEFAULT_W
    let w = startW
    const mv = (ev: MouseEvent): void => {
      w = Math.max(36, startW + ev.clientX - startX)
      setSheetState((sh) => (sh ? { ...sh, colWidths: { ...sh.colWidths, [c]: w } } : sh))
    }
    const up = (): void => {
      window.removeEventListener('mousemove', mv)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', mv)
    window.addEventListener('mouseup', up)
  }
  const resizeRow = (r: number, e: React.MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    const startY = e.clientY
    const startH = s?.rowHeights[r] ?? DEFAULT_H
    const mv = (ev: MouseEvent): void => {
      const h = Math.max(18, startH + ev.clientY - startY)
      setSheetState((sh) => (sh ? { ...sh, rowHeights: { ...sh.rowHeights, [r]: h } } : sh))
    }
    const up = (): void => {
      window.removeEventListener('mousemove', mv)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', mv)
    window.addEventListener('mouseup', up)
  }

  if (missing) return <div className="page"><p className="muted">This sheet was deleted or moved.</p></div>
  if (!s) return <div className="editor-loading"><span className="spinner" /></div>


  // ----- Claude quick actions: the dock reads the sheet and writes cells with edit_sheet -----
  const refOf = (): string => (box.r0 === box.r1 && box.c0 === box.c1 ? `${colName(box.c0)}${box.r0 + 1}` : `${colName(box.c0)}${box.r0 + 1}:${colName(box.c1)}${box.r1 + 1}`)
  const head = `In my Prism sheet "${s.title}" (sheet id ${id}, open in this tab)`
  const single = box.r0 === box.r1 && box.c0 === box.c1
  const topLeft = `${colName(box.c0)}${box.r0 + 1}`
  const sheetActions: QuickAction[] = [
    {
      label: 'Clean up selected cells',
      hint: 'Case, dates, typos',
      prompt: () =>
        `${head}: read it with read_page, then clean up the cells ${single ? 'in the used area' : refOf()}: consistent capitalization, dates and number formats, obvious typos fixed, extra spaces trimmed. Write the cleaned values back with edit_sheet (start ${single ? 'at the top-left of the data' : topLeft}), changing nothing else.`
    },
    { label: 'Fill the selection…', draft: true, prompt: () => `${head}: fill ${refOf()} with edit_sheet, using the rest of the sheet as reference: ` },
    {
      label: 'Add a totals row',
      prompt: () => `${head}: read it with read_page, then add a totals row under the data${single ? '' : ` in ${refOf()}`} with sums (or averages where a sum makes no sense) of the number columns, using edit_sheet.`
    },
    { label: single ? 'Analyze this sheet' : 'Analyze the selection', prompt: () => `${head}: read it with read_page and analyze ${single ? 'the data' : refOf()}: main patterns, totals or averages worth knowing, and anything unusual. Don't change the sheet.` },
    { label: 'Explain a formula or column…', draft: true, prompt: () => `${head}, explain ` }
  ]

  const rowsSelected = box.c0 === 0 && box.c1 === s.cols - 1
  const colsSelected = box.r0 === 0 && box.r1 === s.rows - 1
  const ref = box.r0 === box.r1 && box.c0 === box.c1 ? `${colName(box.c0)}${box.r0 + 1}` : `${colName(box.c0)}${box.r0 + 1}:${colName(box.c1)}${box.r1 + 1}`

  return (
    <div className="editor sheet-editor">
      <header className="editor-head">
        <span className="editor-badge sheet"><SheetIcon size={18} /></span>
        <TitleField value={s.title} onChange={(title) => change((sh) => ({ ...sh, title }))} />
        <span className="save-state" role="status">{saved === 'saving' ? 'Saving…' : 'Saved'}</span>
        <span className="spacer" />
        <ClaudeButton onDock={onDock} onAsk={onAsk} actions={sheetActions} scope={() => `Working on ${refOf()}`} seed={() => `About my sheet "${s.title}" (sheet id ${id}, open in this tab; ${refOf()} is selected): `} />
        <button className="ghost small" onClick={() => void prism.files.saveCsv(s.title, toCsv(s))}>
          <DownloadIcon size={14} /> Download CSV
        </button>
      </header>
      <div className="editor-toolbar" role="toolbar" aria-label="Formatting">
        <ToolButton label="Undo (Ctrl+Z)" disabled={!undo.current.length} onClick={undoOnce}><UndoIcon /></ToolButton>
        <ToolButton label="Redo (Ctrl+Y)" disabled={!redo.current.length} onClick={redoOnce}><RedoIcon /></ToolButton>
        <span className="tool-sep" />
        <select className="tool-select font" aria-label="Font" value={st.font ?? 'Segoe UI'} onChange={(e) => styleSel({ font: e.target.value })}>
          {FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
        </select>
        <select className="tool-select size" aria-label="Font size" value={st.size ?? 13} onChange={(e) => styleSel({ size: Number(e.target.value) })}>
          {[...new Set([13, ...SIZES])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <span className="tool-sep" />
        <ToolButton label="Bold (Ctrl+B)" on={st.b} onClick={() => styleSel({ b: !st.b })}><BoldIcon /></ToolButton>
        <ToolButton label="Italic (Ctrl+I)" on={st.i} onClick={() => styleSel({ i: !st.i })}><ItalicIcon /></ToolButton>
        <ToolButton label="Underline (Ctrl+U)" on={st.u} onClick={() => styleSel({ u: !st.u })}><UnderlineIcon /></ToolButton>
        <ColorMenu label="Text color" icon={<TextColorIcon />} value={st.color} onPick={(color) => styleSel({ color })} />
        <ColorMenu label="Highlighter" icon={<HighlightIcon />} value={st.hl} swatches={HIGHLIGHTS} onPick={(hl) => styleSel({ hl })} />
        <ColorMenu label="Fill color" icon={<FillIcon />} value={st.fill} onPick={(fill) => styleSel({ fill })} />
        <span className="tool-sep" />
        <ToolButton label="Align left" on={!st.align || st.align === 'left'} onClick={() => styleSel({ align: 'left' })}><AlignLeftIcon /></ToolButton>
        <ToolButton label="Align center" on={st.align === 'center'} onClick={() => styleSel({ align: 'center' })}><AlignCenterIcon /></ToolButton>
        <ToolButton label="Align right" on={st.align === 'right'} onClick={() => styleSel({ align: 'right' })}><AlignRightIcon /></ToolButton>
        <ToolButton label="Wrap text" on={st.wrap} onClick={() => styleSel({ wrap: !st.wrap })}><WrapIcon /></ToolButton>
        <span className="tool-sep" />
        <ToolButton label="Merge cells" disabled={box.r0 === box.r1 && box.c0 === box.c1} onClick={merge}><MergeIcon /></ToolButton>
        <ToolButton label="Unmerge cells" disabled={!selHasMerge} onClick={unmerge}><UnmergeIcon /></ToolButton>
        <span className="tool-sep" />
        <ToolButton label="Insert row above" onClick={() => change((sh) => shift(sh, 'r', box.r0, 1))}><RowAddIcon /></ToolButton>
        <ToolButton label={`Delete ${box.r1 > box.r0 ? 'rows' : 'row'} ${box.r0 + 1}${box.r1 > box.r0 ? `–${box.r1 + 1}` : ''}`} onClick={() => change((sh) => shift(sh, 'r', box.r0, -(box.r1 - box.r0 + 1)))}><RowDelIcon /></ToolButton>
        <ToolButton label="Insert column left" onClick={() => change((sh) => shift(sh, 'c', box.c0, 1))}><ColAddIcon /></ToolButton>
        <ToolButton label={`Delete column${box.c1 > box.c0 ? 's' : ''} ${colName(box.c0)}${box.c1 > box.c0 ? `–${colName(box.c1)}` : ''}`} onClick={() => change((sh) => shift(sh, 'c', box.c0, -(box.c1 - box.c0 + 1)))}><ColDelIcon /></ToolButton>
        <ToolButton label="Clear contents (Delete)" onClick={clearSel}><EraseIcon /></ToolButton>
        <ToolButton label="Delete cells and shift up" onClick={deleteCellsUp}><ShiftUpIcon /></ToolButton>
        <span className="tool-sep" />
        <ToolButton label="Chart the selected columns" onClick={addChart}><ChartIcon /></ToolButton>
      </div>
      <div className="formula-bar">
        <span className="cell-ref">{ref}</span>
        <input
          aria-label="Cell contents"
          value={editing && editing.r === sel.r0 && editing.c === sel.c0 ? editing.value : (activeCell?.v ?? '')}
          onFocus={() => !editing && setEditing({ r: sel.r0, c: sel.c0, value: activeCell?.v ?? '' })}
          onChange={(e) => setEditing({ r: sel.r0, c: sel.c0, value: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit(1, 0)
            if (e.key === 'Escape') setEditing(null)
          }}
          onBlur={() => commit()}
        />
        <span className="muted small-text">{rowsSelected ? `${box.r1 - box.r0 + 1} rows selected` : colsSelected ? `${box.c1 - box.c0 + 1} columns selected` : ''}</span>
      </div>
      <div className="sheet-body">
        <div className="sheet-grid" ref={grid} tabIndex={0} onKeyDown={onKey} onPaste={onPaste} onMouseUp={() => (dragging.current = false)}>
          <table>
            <colgroup>
              <col style={{ width: 46 }} />
              {Array.from({ length: s.cols }, (_, c) => <col key={c} style={{ width: s.colWidths[c] ?? DEFAULT_W }} />)}
            </colgroup>
            <thead>
              <tr>
                <th className="corner" onMouseDown={() => setSel({ r0: 0, c0: 0, r1: s.rows - 1, c1: s.cols - 1 })} aria-label="Select all" />
                {Array.from({ length: s.cols }, (_, c) => (
                  <th
                    key={c}
                    className={`col-head${c >= box.c0 && c <= box.c1 ? ' hl' : ''}`}
                    onMouseDown={(e) => setSel(e.shiftKey ? { ...sel, r0: 0, r1: s.rows - 1, c1: c } : { r0: 0, c0: c, r1: s.rows - 1, c1: c })}
                  >
                    {colName(c)}
                    <span className="col-resize" onMouseDown={(e) => resizeCol(c, e)} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: s.rows }, (_, r) => (
                <tr key={r} style={{ height: s.rowHeights[r] ?? DEFAULT_H }}>
                  <th
                    className={`row-head${r >= box.r0 && r <= box.r1 ? ' hl' : ''}`}
                    onMouseDown={(e) => setSel(e.shiftKey ? { ...sel, c0: 0, c1: s.cols - 1, r1: r } : { r0: r, c0: 0, r1: r, c1: s.cols - 1 })}
                  >
                    {r + 1}
                    <span className="row-resize" onMouseDown={(e) => resizeRow(r, e)} />
                  </th>
                  {Array.from({ length: s.cols }, (_, c) => {
                    if (covered.has(key(r, c))) return null
                    const m = mergeAt(r, c)
                    const cell = s.cells[key(r, c)]
                    const cs = cell?.s ?? {}
                    const inSel = r >= box.r0 && r <= box.r1 && c >= box.c0 && c <= box.c1
                    const isActive = r === sel.r0 && c === sel.c0
                    const isEditing = editing && editing.r === r && editing.c === c
                    return (
                      <td
                        key={c}
                        rowSpan={m?.rs}
                        colSpan={m?.cs}
                        className={`${inSel ? 'sel' : ''}${isActive ? ' active' : ''}${cs.wrap ? ' wrap' : ''}`}
                        style={{
                          background: cs.fill,
                          color: cs.color,
                          fontFamily: cs.font,
                          fontSize: cs.size,
                          fontWeight: cs.b ? 700 : undefined,
                          fontStyle: cs.i ? 'italic' : undefined,
                          textDecoration: cs.u ? 'underline' : undefined,
                          textAlign: cs.align ?? (/^-?[\d.,$%]+$/.test(cell?.v ?? '') ? 'right' : undefined)
                        }}
                        onMouseDown={(e) => {
                          if (editing) commit()
                          dragging.current = true
                          setSel(e.shiftKey ? { ...sel, r1: r, c1: c } : { r0: r, c0: c, r1: r, c1: c })
                          grid.current?.focus()
                        }}
                        onMouseEnter={() => dragging.current && setSel((x) => ({ ...x, r1: r, c1: c }))}
                        onDoubleClick={() => setEditing({ r, c, value: cell?.v ?? '' })}
                      >
                        {isEditing ? (
                          <input
                            className="cell-input"
                            autoFocus
                            value={editing.value}
                            onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                            onKeyDown={(e) => {
                              e.stopPropagation()
                              if (e.key === 'Enter') commit(1, 0)
                              else if (e.key === 'Tab') {
                                e.preventDefault()
                                commit(0, e.shiftKey ? -1 : 1)
                              } else if (e.key === 'Escape') {
                                setEditing(null)
                                grid.current?.focus()
                              }
                            }}
                            onBlur={() => commit()}
                          />
                        ) : cs.hl && cell?.v ? (
                          <mark style={{ background: cs.hl }}>{cell.v}</mark>
                        ) : (
                          cell?.v
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="sheet-more">
            <button className="ghost small" onClick={() => change((sh) => ({ ...sh, rows: sh.rows + 20 }))}>Add 20 rows</button>
            <button className="ghost small" onClick={() => change((sh) => ({ ...sh, cols: sh.cols + 1 }))}>Add a column</button>
          </div>
        </div>
        {s.charts.length > 0 && (
          <aside className="sheet-charts" aria-label="Charts">
            {s.charts.map((ch) => {
              const update = (p: Partial<ChartSpec>): void =>
                change((sh) => ({ ...sh, charts: sh.charts.map((x) => (x.id === ch.id ? { ...x, ...p } : x)) }))
              const header = (c: number): string => s.cells[key(0, c)]?.v || colName(c)
              return (
                <section key={ch.id} className="chart-card">
                  <Chart sheet={s} spec={ch} />
                  <div className="chart-controls">
                    <select aria-label="Chart type" value={ch.type} onChange={(e) => update({ type: e.target.value as ChartType })}>
                      {(Object.keys(CHART_LABELS) as ChartType[]).map((t) => <option key={t} value={t}>{CHART_LABELS[t]}</option>)}
                    </select>
                    <select aria-label="Labels column" value={ch.x} onChange={(e) => update({ x: Number(e.target.value) })}>
                      {Array.from({ length: s.cols }, (_, c) => <option key={c} value={c}>Labels: {header(c)}</option>)}
                    </select>
                    <select aria-label="Values column" value={ch.y[0]} onChange={(e) => update({ y: [Number(e.target.value), ...ch.y.slice(1)] })}>
                      {Array.from({ length: s.cols }, (_, c) => <option key={c} value={c}>Values: {header(c)}</option>)}
                    </select>
                    <input aria-label="Chart title" value={ch.title} onChange={(e) => update({ title: e.target.value })} />
                    <button className="icon-button" aria-label="Delete chart" onClick={() => change((sh) => ({ ...sh, charts: sh.charts.filter((x) => x.id !== ch.id) }))}>
                      <TrashIcon size={15} />
                    </button>
                  </div>
                </section>
              )
            })}
          </aside>
        )}
      </div>
    </div>
  )
}
