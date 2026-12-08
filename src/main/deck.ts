import { randomBytes } from 'node:crypto'
import type { PresentationData, Slide, SlideElement } from '@shared/types'

const id = (): string => randomBytes(5).toString('hex')
const esc = (s: string): string => String(s ?? '').replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))

export interface OutlineSlide {
  layout: 'title' | 'section' | 'bullets' | 'two-column' | 'quote' | 'big-number'
  title?: string
  subtitle?: string
  bullets?: string[]
  left?: string[]
  right?: string[]
  leftTitle?: string
  rightTitle?: string
  quote?: string
  by?: string
  number?: string
  caption?: string
  notes?: string
}

/** Three looks, each a small set of colors and type: Claude picks one; the user can restyle. */
export const THEMES: Record<string, PresentationData['theme']> = {
  light: { font: "'Segoe UI', system-ui, sans-serif", heading: "'Segoe UI Semibold', 'Segoe UI', system-ui, sans-serif", bg: '#ffffff', text: '#1f2328', accent: '#ad521c' },
  dark: { font: "'Segoe UI', system-ui, sans-serif", heading: "'Segoe UI Semibold', 'Segoe UI', system-ui, sans-serif", bg: '#16181d', text: '#eceef2', accent: '#e8935a' },
  paper: { font: "Georgia, 'Times New Roman', serif", heading: "Georgia, 'Times New Roman', serif", bg: '#f7f3ea', text: '#2b2620', accent: '#7a4b2a' }
}

const text = (x: number, y: number, w: number, h: number, html: string, style: SlideElement['style'] = {}): SlideElement => ({ id: id(), type: 'text', x, y, w, h, html, style })
const list = (items: string[] = []): string => `<ul>${items.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>`

/** Lay out slides from an outline on the 960 x 540 canvas. */
export function buildDeck(title: string, outline: OutlineSlide[], themeName = 'light'): PresentationData {
  const theme = THEMES[themeName] ?? THEMES.light
  const muted = themeName === 'dark' ? '#a9adb6' : '#5f6368'
  const slides: Slide[] = outline.map((s) => {
    const els: SlideElement[] = []
    const heading = (y = 48, size = 36): void => {
      if (s.title) els.push(text(64, y, 832, 64, esc(s.title), { fontSize: size, bold: true, font: theme.heading }))
    }
    switch (s.layout) {
      case 'title':
        els.push(text(80, 170, 800, 120, esc(s.title ?? title), { fontSize: 56, bold: true, font: theme.heading, align: 'center', valign: 'bottom' }))
        els.push({ id: id(), type: 'shape', shape: 'rect', x: 440, y: 304, w: 80, h: 5, style: { fill: theme.accent } })
        if (s.subtitle) els.push(text(130, 326, 700, 60, esc(s.subtitle), { fontSize: 24, align: 'center', color: muted }))
        break
      case 'section':
        els.push({ id: id(), type: 'shape', shape: 'rect', x: 64, y: 230, w: 6, h: 80, style: { fill: theme.accent } })
        els.push(text(92, 220, 800, 100, esc(s.title ?? ''), { fontSize: 46, bold: true, font: theme.heading, valign: 'middle' }))
        if (s.subtitle) els.push(text(92, 320, 760, 50, esc(s.subtitle), { fontSize: 22, color: muted }))
        break
      case 'two-column':
        heading()
        if (s.leftTitle) els.push(text(64, 132, 400, 40, esc(s.leftTitle), { fontSize: 22, bold: true, color: theme.accent }))
        els.push(text(64, s.leftTitle ? 176 : 140, 400, 330, list(s.left), { fontSize: 22 }))
        if (s.rightTitle) els.push(text(496, 132, 400, 40, esc(s.rightTitle), { fontSize: 22, bold: true, color: theme.accent }))
        els.push(text(496, s.rightTitle ? 176 : 140, 400, 330, list(s.right), { fontSize: 22 }))
        break
      case 'quote':
        els.push(text(120, 130, 720, 220, `“${esc(s.quote ?? s.title ?? '')}”`, { fontSize: 38, font: theme.heading, align: 'center', valign: 'middle' }))
        if (s.by) els.push(text(120, 370, 720, 40, `— ${esc(s.by)}`, { fontSize: 22, align: 'center', color: muted }))
        break
      case 'big-number':
        heading(48, 30)
        els.push(text(64, 150, 832, 170, esc(s.number ?? ''), { fontSize: 120, bold: true, align: 'center', color: theme.accent, font: theme.heading }))
        if (s.caption) els.push(text(140, 340, 680, 80, esc(s.caption), { fontSize: 24, align: 'center', color: muted }))
        break
      default:
        heading()
        els.push(text(64, 140, 832, 360, list(s.bullets), { fontSize: 24 }))
    }
    return { id: id(), elements: els, notes: s.notes }
  })
  return { title, theme, slides: slides.length ? slides : [{ id: id(), elements: [] }] }
}
