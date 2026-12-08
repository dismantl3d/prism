import { useEffect, useMemo, useState } from 'react'
import type { ReaderArticle } from '@shared/types'
import { CloseIcon, GlobeIcon, StopIcon, TextSizeIcon } from './icons'

type Look = 'light' | 'sepia' | 'dark'
const LOOKS: Record<Look, { bg: string; fg: string; muted: string; link: string }> = {
  light: { bg: '#ffffff', fg: '#1f1f1f', muted: '#5f6368', link: '#0b57d0' },
  sepia: { bg: '#f6efe3', fg: '#3b2f22', muted: '#7a6a55', link: '#8a4b14' },
  dark: { bg: '#1c1c1e', fg: '#e8e6e3', muted: '#9aa0a6', link: '#8ab4f8' }
}

const esc = (t?: string | null): string => (t ?? '').replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`)

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}
function keep(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    /* storage is off: settings last until Prism closes */
  }
}

/**
 * Reading mode: the page's article without ads, menus or clutter. The article is page content,
 * so it's drawn in a sandboxed frame with scripts off, never in Prism's own UI.
 */
export function ReaderView({ tabId, onClose, onAsk }: { tabId: number; onClose: () => void; onAsk: (text: string) => void }) {
  const { prism } = window
  const [article, setArticle] = useState<ReaderArticle | null | undefined>(undefined)
  const [size, setSize] = useState(() => load('reader.size', 19))
  const [look, setLook] = useState<Look>(() => load('reader.look', 'light'))
  const [speaking, setSpeaking] = useState<'off' | 'on' | 'paused'>('off')
  const [rate, setRate] = useState(() => load('reader.rate', 1))

  useEffect(() => {
    void prism.view.setSuppressed(true)
    void prism.reader.article(tabId).then(setArticle)
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('keydown', esc)
      void prism.reader.speak('stop', 1, tabId)
      void prism.view.setSuppressed(false)
    }
  }, [tabId])

  useEffect(() => keep('reader.size', size), [size])
  useEffect(() => keep('reader.look', look), [look])
  useEffect(() => keep('reader.rate', rate), [rate])

  const doc = useMemo(() => {
    if (!article) return ''
    const c = LOOKS[look]
    return `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>
      html{background:${c.bg};color:${c.fg}}
      body{max-width:68ch;margin:0 auto;padding:8px 24px 80px;font:${size}px/1.65 Georgia,'Iowan Old Style',serif}
      h1,h2,h3{font-family:system-ui,'Segoe UI',sans-serif;line-height:1.25}
      img,video,figure{max-width:100%;height:auto;border-radius:6px}
      figcaption{color:${c.muted};font-size:.8em}
      a{color:${c.link}}
      pre,code{font-family:ui-monospace,Consolas,monospace;font-size:.85em;white-space:pre-wrap}
      blockquote{margin:1em 0;padding-left:1em;border-left:3px solid ${c.muted};color:${c.muted}}
      table{border-collapse:collapse}td,th{border:1px solid ${c.muted}55;padding:4px 8px}
      .head{margin:32px 0 28px;font-family:system-ui,'Segoe UI',sans-serif}.head h1{font-size:1.9em;margin:.2em 0}.head small{color:${c.muted};font-size:.75em}
    </style></head><body><header class="head">${article.siteName ? `<small>${esc(article.siteName)}</small>` : ''}<h1>${esc(article.title)}</h1><small>${esc([article.byline, `${article.minutes} min read`].filter(Boolean).join(' · '))}</small></header>${article.content}</body></html>`
  }, [article, size, look])

  const speak = (action: 'start' | 'pause' | 'resume' | 'stop'): void => {
    void prism.reader.speak(action, rate, tabId)
    setSpeaking(action === 'stop' ? 'off' : action === 'pause' ? 'paused' : 'on')
  }

  const c = LOOKS[look]
  return (
    <div className="reader" style={{ ['--reader-bg' as string]: c.bg, ['--reader-fg' as string]: c.fg, ['--reader-muted' as string]: c.muted }} role="dialog" aria-label="Reading mode">
      <div className="reader-bar">
        <div className="reader-group" role="group" aria-label="Text size">
          <button className="icon-button small" aria-label="Smaller text" onClick={() => setSize((s) => Math.max(14, s - 1))}><TextSizeIcon size={13} /></button>
          <button className="icon-button small" aria-label="Larger text" onClick={() => setSize((s) => Math.min(28, s + 1))}><TextSizeIcon size={17} /></button>
        </div>
        <div className="reader-group" role="radiogroup" aria-label="Colors">
          {(Object.keys(LOOKS) as Look[]).map((k) => (
            <button key={k} role="radio" aria-checked={look === k} aria-label={k} className={`reader-swatch${look === k ? ' on' : ''}`} style={{ background: LOOKS[k].bg }} onClick={() => setLook(k)} />
          ))}
        </div>
        <div className="reader-group" role="group" aria-label="Read aloud">
          {speaking === 'off' ? (
            <button className="ghost small" onClick={() => speak('start')}>Read aloud</button>
          ) : (
            <>
              <button className="ghost small" onClick={() => speak(speaking === 'on' ? 'pause' : 'resume')}>{speaking === 'on' ? 'Pause' : 'Resume'}</button>
              <button className="icon-button small" aria-label="Stop reading" onClick={() => speak('stop')}><StopIcon size={12} /></button>
            </>
          )}
          <select aria-label="Reading speed" value={rate} onChange={(e) => setRate(Number(e.target.value))}>
            {[0.8, 1, 1.25, 1.5, 2].map((r) => (
              <option key={r} value={r}>{r}×</option>
            ))}
          </select>
        </div>
        <span className="spacer" />
        <button className="ghost small" onClick={() => { void prism.reader.translate(tabId); onClose() }}><GlobeIcon size={14} /> Translate</button>
        {article && (
          <button className="ghost small" onClick={() => onAsk(`Summarize this article in 5 bullet points, then the one thing to remember: "${article.title}"`)}>
            Summarize
          </button>
        )}
        <button className="icon-button small" aria-label="Close reading mode" onClick={onClose}><CloseIcon size={14} /></button>
      </div>
      {article === undefined ? (
        <div className="reader-empty">Getting the article…</div>
      ) : article === null ? (
        <div className="reader-empty">This page doesn't have an article to read.</div>
      ) : (
        <iframe className="reader-frame" title={article.title} sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} />
      )}
    </div>
  )
}
