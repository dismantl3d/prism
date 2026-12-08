import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { PresentationData, SheetData, SlideElement } from '@shared/types'
import type { BrowserTool } from './browserTools'
import type { Library } from './library'

/**
 * Claude's tools for changing the user's sheets and slides from the dock (docs have edit_doc).
 * Reading is free; every change asks first (tier navigate, like edit_doc). The open editor
 * reloads when Claude saves, so nothing the user sees goes stale.
 */

const text = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }] })
const fail = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }], isError: true })

/** "B3" → { r: 2, c: 1 }. */
export function cellRef(ref: string): { r: number; c: number } | null {
  const m = /^\s*([A-Z]{1,3})(\d{1,6})\s*$/i.exec(ref)
  if (!m) return null
  let c = 0
  for (const ch of m[1].toUpperCase()) c = c * 26 + (ch.charCodeAt(0) - 64)
  return { r: Number(m[2]) - 1, c: c - 1 }
}
const colName = (c: number): string => {
  let s = ''
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}
const esc = (s: string): string => s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))
const plain = (html = ''): string =>
  html
    .replace(/<(br|\/li|\/p|\/div)[^>]*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\n{2,}/g, '\n')
    .trim()

/** Markdown-ish slide text → the limited HTML slides use: bullets become a list, **bold** stays. */
export function slideHtml(md: string): string {
  const inline = (t: string): string => esc(t).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>')
  const out: string[] = []
  let list: string[] = []
  const flush = (): void => {
    if (list.length) out.push(`<ul>${list.map((li) => `<li>${li}</li>`).join('')}</ul>`)
    list = []
  }
  for (const l of md.replace(/\r/g, '').split('\n').filter((x) => x.trim())) {
    const b = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(l)
    if (b) list.push(inline(b[1]))
    else {
      flush()
      out.push(inline(l.replace(/^#+\s*/, '')))
    }
  }
  flush()
  return out.join('<br>')
}

const uid = (): string => Math.random().toString(36).slice(2, 10)

export function createEditTools(deps: { library: Library; changed: (kind: 'sheet' | 'slides', id: string) => void }): BrowserTool[] {
  const { library, changed } = deps
  return [
    {
      name: 'edit_sheet',
      tier: 'navigate',
      internalOnly: true,
      description:
        "Change cells in one of the user's Prism sheets (id from the tab or list_files; read it first with read_page). Give a start cell and rows of values, e.g. start \"D2\" with [[\"Positive\"],[\"Negative\"]] fills D2:D3. " +
        'Values are text or numbers as text; an empty string clears a cell. Use it to fill a column, clean up values, add rows or write totals.',
      shape: {
        id: z.string(),
        start: z.string().describe('Top-left cell, like "A1" or "D2"'),
        values: z.array(z.array(z.string())).min(1).max(500),
        title: z.string().optional()
      },
      summarize: (a) => {
        const v = (a.values as string[][]) ?? []
        return `Change ${v.length * Math.max(1, ...v.map((r) => r.length))} cell(s) from ${String(a.start)} in the sheet "${library.title('sheet', String(a.id)) ?? String(a.id)}"`
      },
      async run(a) {
        const id = String(a.id)
        const sheet = library.get('sheet', id) as SheetData | undefined
        if (!sheet) return fail('No sheet with that id.')
        const at = cellRef(String(a.start))
        if (!at) return fail('start must be a cell like "B2".')
        const values = a.values as string[][]
        const cells = { ...sheet.cells }
        let n = 0
        values.forEach((row, i) =>
          row.forEach((v, j) => {
            const k = `${at.r + i},${at.c + j}`
            cells[k] = { ...(cells[k] ?? {}), v: String(v) }
            n++
          })
        )
        const rows = Math.max(sheet.rows, at.r + values.length + 1)
        const cols = Math.max(sheet.cols, at.c + Math.max(...values.map((r) => r.length)) + 1)
        library.save('sheet', id, { ...sheet, cells, rows, cols, title: a.title ? String(a.title) : sheet.title })
        changed('sheet', id)
        const end = `${colName(at.c + Math.max(...values.map((r) => r.length)) - 1)}${at.r + values.length}`
        return text(`Updated ${n} cell(s), ${String(a.start).toUpperCase()}:${end}.`)
      }
    },
    {
      name: 'read_slides',
      tier: 'read',
      internalOnly: true,
      description: "Read one of the user's Prism presentations: each slide's text boxes (with element ids), and speaker notes. Use before edit_slides.",
      shape: { id: z.string() },
      summarize: (a) => `Read the presentation "${library.title('slides', String(a.id)) ?? String(a.id)}"`,
      async run(a) {
        const d = library.get('slides', String(a.id)) as PresentationData | undefined
        if (!d) return fail('No presentation with that id.')
        const lines = d.slides.map((s, i) => {
          const boxes = s.elements.filter((e) => e.html !== undefined && e.type !== 'image').map((e) => `  [${e.id}] ${plain(e.html).replace(/\n/g, ' / ').slice(0, 400)}`)
          return `Slide ${i + 1}:\n${boxes.join('\n') || '  (no text)'}${s.notes ? `\n  notes: ${s.notes.slice(0, 600)}` : ''}`
        })
        return text(`"${d.title}", ${d.slides.length} slides.\n${lines.join('\n')}`)
      }
    },
    {
      name: 'edit_slides',
      tier: 'navigate',
      internalOnly: true,
      description:
        "Change one of the user's Prism presentations. set_text: replace a text box's text (element id from read_slides) with Markdown-ish text (\"- \" lines become bullets, **bold**). " +
        'notes: replace a slide\'s speaker notes. add_slides: new title-and-bullets slides inserted after a slide number (0 = at the start). delete_slides: slide numbers to remove.',
      shape: {
        id: z.string(),
        set_text: z.array(z.object({ slide: z.number().int().min(1), element: z.string(), text: z.string() })).optional(),
        notes: z.array(z.object({ slide: z.number().int().min(1), text: z.string() })).optional(),
        add_slides: z.array(z.object({ after: z.number().int().min(0), title: z.string(), bullets: z.array(z.string()).optional(), notes: z.string().optional() })).optional(),
        delete_slides: z.array(z.number().int().min(1)).optional()
      },
      summarize: (a) =>
        `Presentation "${library.title('slides', String(a.id)) ?? String(a.id)}": ${[
          a.set_text && `rewrite ${(a.set_text as unknown[]).length} text box(es)`,
          a.notes && `write notes on ${(a.notes as unknown[]).length} slide(s)`,
          a.add_slides && `add ${(a.add_slides as unknown[]).length} slide(s)`,
          a.delete_slides && `delete ${(a.delete_slides as unknown[]).length} slide(s)`
        ]
          .filter(Boolean)
          .join(', ')}`,
      async run(a) {
        const id = String(a.id)
        const d = library.get('slides', id) as PresentationData | undefined
        if (!d) return fail('No presentation with that id.')
        const next: PresentationData = JSON.parse(JSON.stringify(d))
        const problems: string[] = []
        for (const t of (a.set_text as { slide: number; element: string; text: string }[]) ?? []) {
          const el = next.slides[t.slide - 1]?.elements.find((e: SlideElement) => e.id === t.element)
          if (!el) problems.push(`no text box ${t.element} on slide ${t.slide}`)
          else el.html = slideHtml(t.text)
        }
        for (const n of (a.notes as { slide: number; text: string }[]) ?? []) {
          if (next.slides[n.slide - 1]) next.slides[n.slide - 1].notes = n.text
          else problems.push(`no slide ${n.slide}`)
        }
        // Add from the last position first, so earlier slide numbers stay right.
        for (const s of [...((a.add_slides as { after: number; title: string; bullets?: string[]; notes?: string }[]) ?? [])].sort((x, y) => y.after - x.after)) {
          next.slides.splice(Math.min(s.after, next.slides.length), 0, {
            id: uid(),
            notes: s.notes,
            elements: [
              { id: uid(), type: 'text', x: 64, y: 48, w: 832, h: 70, html: esc(s.title), style: { fontSize: 36, bold: true } },
              { id: uid(), type: 'text', x: 64, y: 140, w: 832, h: 340, html: slideHtml((s.bullets ?? []).map((b) => `- ${b}`).join('\n')) || '<ul><li></li></ul>', style: { fontSize: 24 } }
            ]
          })
        }
        const del = new Set(((a.delete_slides as number[]) ?? []).map((n) => n - 1))
        if (del.size) next.slides = next.slides.filter((_s, i) => !del.has(i))
        if (!next.slides.length) return fail('A presentation needs at least one slide.')
        library.save('slides', id, next)
        changed('slides', id)
        return text(`Saved. ${next.slides.length} slides now.${problems.length ? ` Skipped: ${problems.join('; ')}.` : ''}`)
      }
    }
  ]
}
