import { randomBytes } from 'node:crypto'
import type { PresentationData, Slide, SlideElement, SlideShape } from '@shared/types'

/* Google Slides API shapes (only the parts Prism reads). */
interface Dim {
  magnitude?: number
  unit?: string
}
interface RGB {
  red?: number
  green?: number
  blue?: number
}
interface Fill {
  solidFill?: { color?: { rgbColor?: RGB; themeColor?: string }; alpha?: number }
}
interface TextRun {
  content?: string
  style?: { bold?: boolean; italic?: boolean; underline?: boolean; fontSize?: Dim; fontFamily?: string; foregroundColor?: { opaqueColor?: { rgbColor?: RGB } } }
}
interface TextElement {
  textRun?: TextRun
  paragraphMarker?: { style?: { alignment?: string }; bullet?: unknown }
}
interface PageElement {
  objectId: string
  size?: { width?: Dim; height?: Dim }
  transform?: { scaleX?: number; scaleY?: number; translateX?: number; translateY?: number; shearX?: number; shearY?: number }
  shape?: { shapeType?: string; text?: { textElements?: TextElement[] }; shapeProperties?: { shapeBackgroundFill?: Fill; outline?: { outlineFill?: Fill; weight?: Dim; propertyState?: string } } }
  image?: { contentUrl?: string }
  elementGroup?: { children?: PageElement[] }
  line?: unknown
}
interface Page {
  pageElements?: PageElement[]
  pageProperties?: { pageBackgroundFill?: Fill }
  slideProperties?: { notesPage?: { pageElements?: PageElement[] } }
}
export interface GooglePresentation {
  title?: string
  pageSize?: { width?: Dim; height?: Dim }
  slides?: Page[]
}

const id = (): string => randomBytes(5).toString('hex')
const hex = (c?: RGB): string | undefined =>
  c ? `#${[c.red ?? 0, c.green ?? 0, c.blue ?? 0].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}` : undefined
const esc = (s: string): string => s.replace(/[&<>]/g, (ch) => (ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : '&gt;'))

const SHAPES: Record<string, SlideShape> = {
  RECTANGLE: 'rect', ROUND_RECTANGLE: 'roundRect', ELLIPSE: 'ellipse', TRIANGLE: 'triangle', DIAMOND: 'diamond', RIGHT_ARROW: 'arrow', STAR_5: 'star'
}

/** Text runs → limited HTML, plus the first run's size/font/alignment for the element style. */
function textOf(els: TextElement[] = [], ptToPx: number): { html: string; fontSize?: number; font?: string; color?: string; align?: 'left' | 'center' | 'right' } {
  let html = ''
  let fontSize: number | undefined
  let font: string | undefined
  let color: string | undefined
  let align: 'left' | 'center' | 'right' | undefined
  for (const e of els) {
    const a = e.paragraphMarker?.style?.alignment
    if (a && !align) align = a === 'CENTER' ? 'center' : a === 'END' ? 'right' : 'left'
    const r = e.textRun
    if (!r?.content) continue
    const s = r.style ?? {}
    if (fontSize === undefined && s.fontSize?.magnitude) fontSize = Math.round(s.fontSize.magnitude * ptToPx)
    if (!font && s.fontFamily) font = `'${s.fontFamily}', system-ui, sans-serif`
    const c = hex(s.foregroundColor?.opaqueColor?.rgbColor)
    if (!color && c) color = c
    let t = esc(r.content).replace(/\n/g, '<br>')
    if (s.bold) t = `<b>${t}</b>`
    if (s.italic) t = `<i>${t}</i>`
    if (s.underline) t = `<u>${t}</u>`
    html += t
  }
  return { html: html.replace(/(<br>)+$/, ''), fontSize, font, color, align }
}

/**
 * Converts a Google Slides presentation into Prism's Presentation format, on a 960 x 540 canvas.
 * Images are fetched with `getImage` (their links expire, so they're copied in).
 */
export async function fromGoogleSlides(g: GooglePresentation, getImage: (url: string) => Promise<string | null>): Promise<PresentationData> {
  const pageW = g.pageSize?.width?.magnitude ?? 9144000 // EMU
  const k = 960 / pageW // EMU → px
  const ptToPx = 960 / (pageW / 12700) // points → px on our canvas
  const slides: Slide[] = []

  const convert = async (pe: PageElement, out: SlideElement[]): Promise<void> => {
    if (pe.elementGroup?.children) {
      for (const c of pe.elementGroup.children) await convert(c, out)
      return
    }
    const t = pe.transform ?? {}
    const w = (pe.size?.width?.magnitude ?? 0) * (t.scaleX ?? 1) * k
    const h = (pe.size?.height?.magnitude ?? 0) * (t.scaleY ?? 1) * k
    const x = (t.translateX ?? 0) * k
    const y = (t.translateY ?? 0) * k
    const box = { x: Math.round(x), y: Math.round(y), w: Math.max(4, Math.round(w)), h: Math.max(4, Math.round(h)) }
    if (pe.image?.contentUrl) {
      const src = await getImage(pe.image.contentUrl)
      if (src) out.push({ id: id(), type: 'image', ...box, src })
      return
    }
    if (pe.shape) {
      const text = textOf(pe.shape.text?.textElements, ptToPx)
      const props = pe.shape.shapeProperties
      const fill = hex(props?.shapeBackgroundFill?.solidFill?.color?.rgbColor)
      const stroke = props?.outline?.propertyState === 'NOT_RENDERED' ? undefined : hex(props?.outline?.outlineFill?.solidFill?.color?.rgbColor)
      const kind = pe.shape.shapeType ?? 'TEXT_BOX'
      const isText = kind === 'TEXT_BOX' || (!fill && !stroke)
      out.push({
        id: id(),
        type: isText ? 'text' : 'shape',
        ...box,
        shape: isText ? undefined : (SHAPES[kind] ?? 'rect'),
        html: text.html || undefined,
        style: {
          fill: isText ? undefined : fill,
          stroke: isText ? undefined : stroke,
          strokeWidth: stroke ? Math.max(1, Math.round((props?.outline?.weight?.magnitude ?? 1) * ptToPx)) : undefined,
          fontSize: text.fontSize ?? 18,
          font: text.font,
          color: text.color,
          align: text.align,
          valign: isText ? 'top' : 'middle'
        }
      })
    }
  }

  for (const page of g.slides ?? []) {
    const elements: SlideElement[] = []
    for (const pe of page.pageElements ?? []) await convert(pe, elements)
    const notes = (page.slideProperties?.notesPage?.pageElements ?? [])
      .map((pe) => textOf(pe.shape?.text?.textElements, 1).html.replace(/<[^>]+>/g, ' ').trim())
      .filter(Boolean)
      .join('\n')
    slides.push({ id: id(), background: hex(page.pageProperties?.pageBackgroundFill?.solidFill?.color?.rgbColor), elements, notes: notes || undefined })
  }
  return {
    title: g.title ?? 'Imported presentation',
    theme: { font: "'Segoe UI', system-ui, sans-serif", heading: "'Segoe UI Semibold', 'Segoe UI', system-ui, sans-serif", bg: '#ffffff', text: '#1f2328', accent: '#ad521c' },
    slides: slides.length ? slides : [{ id: id(), elements: [] }]
  }
}
