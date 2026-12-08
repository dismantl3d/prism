import { useEffect, useRef, useState } from 'react'
import type { DocData } from '@shared/types'
import { sanitizeHtml } from '../sanitize'
import { ClaudeButton, type QuickAction } from './ClaudeButton'
import { ColorMenu, FONTS, HIGHLIGHTS, SIZES, TitleField, ToolButton, useAutosave } from './editorKit'
import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  BoldIcon,
  EraseIcon,
  HighlightIcon,
  HrIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  NumListIcon,
  QuoteIcon,
  RedoIcon,
  ShapesIcon,
  SigmaIcon,
  StrikeIcon,
  TableIcon,
  TextColorIcon,
  UnderlineIcon,
  UndoIcon
} from './editorIcons'
import { DocIcon, DownloadIcon, ImageIcon, TrashIcon } from './icons'

/** Shapes as small SVGs, inserted as images so they move with the text. `c` is the fill color. */
const SHAPES: { name: string; svg: (c: string) => string }[] = [
  { name: 'Crescent moon', svg: (c) => `<path d="M62 10a42 42 0 1 0 28 72A34 34 0 1 1 62 10z" fill="${c}"/>` },
  { name: 'Circle', svg: (c) => `<circle cx="50" cy="50" r="42" fill="${c}"/>` },
  { name: 'Square', svg: (c) => `<rect x="10" y="10" width="80" height="80" rx="6" fill="${c}"/>` },
  { name: 'Triangle', svg: (c) => `<path d="M50 8l44 82H6z" fill="${c}"/>` },
  { name: 'Diamond', svg: (c) => `<path d="M50 6l42 44-42 44L8 50z" fill="${c}"/>` },
  { name: 'Pentagon', svg: (c) => `<path d="M50 6l44 32-17 52H23L6 38z" fill="${c}"/>` },
  { name: 'Hexagon', svg: (c) => `<path d="M27 10h46l23 40-23 40H27L4 50z" fill="${c}"/>` },
  { name: 'Octagon', svg: (c) => `<path d="M32 6h36l26 26v36L68 94H32L6 68V32z" fill="${c}"/>` },
  { name: 'Star', svg: (c) => `<path d="M50 6l13 29 31 3-23 21 7 31-28-16-28 16 7-31L6 38l31-3z" fill="${c}"/>` },
  { name: 'Heart', svg: (c) => `<path d="M50 88S8 62 8 34a21 21 0 0 1 42-6 21 21 0 0 1 42 6c0 28-42 54-42 54z" fill="${c}"/>` },
  { name: 'Arrow', svg: (c) => `<path d="M6 38h52V18l36 32-36 32V62H6z" fill="${c}"/>` },
  { name: 'Speech bubble', svg: (c) => `<path d="M14 12h72a8 8 0 0 1 8 8v44a8 8 0 0 1-8 8H42L22 90V72h-8a8 8 0 0 1-8-8V20a8 8 0 0 1 8-8z" fill="${c}"/>` }
]
const SHAPE_COLORS = ['#1a73e8', '#188038', '#f9ab00', '#d93025', '#7b3fe4', '#202124']

const SYMBOLS = ['=', '≠', '≈', '≡', '<', '>', '≤', '≥', '±', '×', '÷', '·', '√', '∛', '∑', '∏', '∫', '∂', '∞', 'π', 'θ', 'λ', 'μ', 'σ', 'Δ', 'Ω', 'α', 'β', '→', '⇒', '⇔', '∈', '∉', '⊂', '∪', '∩', '∀', '∃', '°', '²', '³', '½']

const BLOCKS = [
  { tag: 'p', label: 'Normal text' },
  { tag: 'h1', label: 'Title' },
  { tag: 'h2', label: 'Heading' },
  { tag: 'h3', label: 'Subheading' },
  { tag: 'blockquote', label: 'Quote' }
]

function svgImage(svg: string, name: string, size: number): string {
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${svg}</svg>`)}`
  return `<img src="${src}" alt="${name}" width="${size}" height="${size}" class="doc-shape">`
}

function Pop({ label, icon, children, wide }: { label: string; icon: React.ReactNode; children: (close: () => void) => React.ReactNode; wide?: boolean }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])
  return (
    <div className="color-menu" ref={wrap}>
      <ToolButton label={label} on={open} onClick={() => setOpen((o) => !o)}>
        {icon}
      </ToolButton>
      {open && <div className={`color-pop${wide ? ' wide' : ''}`}>{children(() => setOpen(false))}</div>}
    </div>
  )
}


export function DocEditor({ id, onDock, onAsk }: { id: string; onDock?: (text: string) => void; onAsk?: (text: string) => void }) {
  const { prism } = window
  const [doc, setDoc] = useState<DocData>()
  const [missing, setMissing] = useState(false)
  const [, refresh] = useState(0)
  const [shapeColor, setShapeColor] = useState(SHAPE_COLORS[0])
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [linking, setLinking] = useState<string | null>(null)
  const editor = useRef<HTMLDivElement>(null)
  const savedRange = useRef<Range | null>(null)
  const file = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void prism.files.get<DocData>('doc', id).then((d) => {
      if (!d) return setMissing(true)
      setDoc({ ...d, html: sanitizeHtml(d.html) })
    })
  }, [id])

  // Fill the editor once; afterwards the DOM is the source of truth.
  useEffect(() => {
    if (doc && editor.current && editor.current.dataset.loaded !== id) {
      editor.current.innerHTML = doc.html || '<p><br></p>'
      editor.current.dataset.loaded = id
      document.execCommand('styleWithCSS', false, 'true')
    }
  }, [doc, id])

  const saved = useAutosave(doc, (d) => prism.files.save('doc', id, d))

  // Claude changed this doc (edit_doc): show it, as one undoable edit (Ctrl+Z puts the old text back).
  useEffect(
    () =>
      prism.onFileChanged((f) => {
        if (f.kind !== 'doc' || f.id !== id) return
        void prism.files.get<DocData>('doc', id).then((d) => {
          const el = editor.current
          if (!d || !el) return
          const html = sanitizeHtml(d.html)
          el.focus()
          const r = document.createRange()
          r.selectNodeContents(el)
          const s = window.getSelection()
          s?.removeAllRanges()
          s?.addRange(r)
          if (!document.execCommand('insertHTML', false, html || '<p><br></p>')) el.innerHTML = html
          setDoc({ ...d, html: el.innerHTML })
        })
      }),
    [id]
  )

  const sync = (): void => {
    if (!editor.current) return
    const html = editor.current.innerHTML
    setDoc((d) => (d && d.html !== html ? { ...d, html } : d))
    refresh((n) => n + 1)
  }

  const keepSelection = (): void => {
    const s = window.getSelection()
    if (s && s.rangeCount && editor.current?.contains(s.anchorNode)) savedRange.current = s.getRangeAt(0).cloneRange()
  }
  const restore = (): void => {
    editor.current?.focus()
    const r = savedRange.current
    if (r) {
      const s = window.getSelection()
      s?.removeAllRanges()
      s?.addRange(r)
    }
  }

  const cmd = (name: string, value?: string): void => {
    restore()
    document.execCommand(name, false, value)
    sync()
  }
  const insertHtml = (html: string): void => cmd('insertHTML', html)
  const state = (name: string): boolean => {
    try {
      return document.queryCommandState(name)
    } catch {
      return false
    }
  }

  /** Font size in px: execCommand only knows 1-7, so mark with 7 and rewrite to a real size. */
  const setSize = (px: number): void => {
    cmd('fontSize', '7')
    editor.current?.querySelectorAll('font[size="7"]').forEach((f) => {
      const span = document.createElement('span')
      span.style.fontSize = `${px}px`
      span.innerHTML = f.innerHTML
      f.replaceWith(span)
    })
    editor.current?.querySelectorAll<HTMLElement>('span[style*="xxx-large"]').forEach((el) => (el.style.fontSize = `${px}px`))
    sync()
  }

  const block = (() => {
    try {
      return String(document.queryCommandValue('formatBlock') || 'p').toLowerCase()
    } catch {
      return 'p'
    }
  })()


  // ----- Claude quick actions: the dock does them with edit_doc, on the selection or the whole doc -----
  const selected = (): string => {
    const s = window.getSelection()
    return s && s.rangeCount && editor.current?.contains(s.anchorNode) ? s.toString().trim() : ''
  }
  const head = (): string => `In my Prism doc "${doc?.title ?? ''}" (doc id ${id}, open in this tab)`
  const rewrite = (label: string, how: string): QuickAction => ({
    label,
    prompt: () => {
      const p = selected()
      return p
        ? `${head()}, ${how} this passage, keeping its meaning, and replace only it with replace_in_doc (find = the passage exactly as below). Then tell me briefly what you changed.\n<passage>\n${p.slice(0, 6000)}\n</passage>`
        : `${head()}: read it with read_page, then ${how} the whole doc and save it with edit_doc (mode replace), keeping its headings, lists and structure. Then tell me briefly what you changed.`
    }
  })
  const docActions: QuickAction[] = [
    rewrite('Improve writing', 'improve the writing of'),
    rewrite('Fix spelling and grammar', 'fix only the spelling, grammar and punctuation of'),
    rewrite('Make shorter', 'shorten (to about half, keeping every key point)'),
    rewrite('Make longer', 'expand with useful detail and examples'),
    rewrite('Simpler language', 'rewrite in plain, simple language'),
    rewrite('More professional', 'rewrite in a professional tone'),
    {
      label: 'Summarize at the top',
      prompt: () => `${head()}: read it with read_page, then add a short summary (a one-line gist and 3 to 6 bullets)${selected() ? ' of this part' : ''} at the top with edit_doc (mode prepend).${selected() ? `\n<passage>\n${selected().slice(0, 6000)}\n</passage>` : ''}`
    },
    { label: 'List action items', prompt: () => `${head()}: read it with read_page, then add an "Action items" section at the end with edit_doc (mode append): tasks, owners and dates the doc mentions, and open questions.` },
    { label: 'Continue writing', prompt: () => `${head()}: read it with read_page, then continue it with one or two paragraphs in the same style, added with edit_doc (mode append).` },
    { label: 'Translate…', draft: true, prompt: () => `${head()}, translate ${selected() ? 'this passage' : 'the whole doc'} into ` }
  ]

  if (missing) return <div className="page"><p className="muted">This doc was deleted or moved.</p></div>
  if (!doc) return <div className="editor-loading"><span className="spinner" /></div>

  return (
    <div className="editor doc-editor">
      <header className="editor-head">
        <span className="editor-badge doc"><DocIcon size={18} /></span>
        <TitleField value={doc.title} onChange={(title) => setDoc({ ...doc, title })} />
        <span className="save-state" role="status">{saved === 'saving' ? 'Saving…' : 'Saved'}</span>
        <span className="spacer" />
        <ClaudeButton
          onDock={onDock}
          onAsk={onAsk}
          actions={docActions}
          scope={() => (selected() ? 'On the selected text' : 'On the whole doc (select text to work on part of it)')}
          seed={() => `About my doc "${doc.title}" (open in this tab)${selected() ? `, this part: "${selected().slice(0, 1500)}"` : ''}: `}
        />
        <button className="ghost small" onClick={() => void prism.files.exportPdf(doc.title, sanitizeHtml(editor.current?.innerHTML ?? doc.html))}>
          <DownloadIcon size={14} /> Export PDF
        </button>
      </header>
      <div className="editor-toolbar" role="toolbar" aria-label="Formatting" onMouseDown={keepSelection}>
        <ToolButton label="Undo (Ctrl+Z)" onClick={() => cmd('undo')}><UndoIcon /></ToolButton>
        <ToolButton label="Redo (Ctrl+Y)" onClick={() => cmd('redo')}><RedoIcon /></ToolButton>
        <span className="tool-sep" />
        <select className="tool-select block" aria-label="Text style" value={BLOCKS.some((b) => b.tag === block) ? block : 'p'} onMouseDown={keepSelection} onChange={(e) => cmd('formatBlock', e.target.value)}>
          {BLOCKS.map((b) => <option key={b.tag} value={b.tag}>{b.label}</option>)}
        </select>
        <select className="tool-select font" aria-label="Font" defaultValue="" onMouseDown={keepSelection} onChange={(e) => e.target.value && cmd('fontName', e.target.value)}>
          <option value="" disabled>Font</option>
          {FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
        </select>
        <select className="tool-select size" aria-label="Font size" defaultValue="" onMouseDown={keepSelection} onChange={(e) => e.target.value && setSize(Number(e.target.value))}>
          <option value="" disabled>Size</option>
          {SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <span className="tool-sep" />
        <ToolButton label="Bold (Ctrl+B)" on={state('bold')} onClick={() => cmd('bold')}><BoldIcon /></ToolButton>
        <ToolButton label="Italic (Ctrl+I)" on={state('italic')} onClick={() => cmd('italic')}><ItalicIcon /></ToolButton>
        <ToolButton label="Underline (Ctrl+U)" on={state('underline')} onClick={() => cmd('underline')}><UnderlineIcon /></ToolButton>
        <ToolButton label="Strikethrough" on={state('strikeThrough')} onClick={() => cmd('strikeThrough')}><StrikeIcon /></ToolButton>
        <ColorMenu label="Text color" icon={<TextColorIcon />} allowNone={false} onPick={(c) => c && cmd('foreColor', c)} />
        <ColorMenu label="Highlighter" icon={<HighlightIcon />} swatches={HIGHLIGHTS} onPick={(c) => cmd('hiliteColor', c ?? 'transparent')} />
        <span className="tool-sep" />
        <ToolButton label="Align left" on={state('justifyLeft')} onClick={() => cmd('justifyLeft')}><AlignLeftIcon /></ToolButton>
        <ToolButton label="Align center" on={state('justifyCenter')} onClick={() => cmd('justifyCenter')}><AlignCenterIcon /></ToolButton>
        <ToolButton label="Align right" on={state('justifyRight')} onClick={() => cmd('justifyRight')}><AlignRightIcon /></ToolButton>
        <ToolButton label="Bulleted list" on={state('insertUnorderedList')} onClick={() => cmd('insertUnorderedList')}><ListIcon /></ToolButton>
        <ToolButton label="Numbered list" on={state('insertOrderedList')} onClick={() => cmd('insertOrderedList')}><NumListIcon /></ToolButton>
        <ToolButton label="Quote" on={block === 'blockquote'} onClick={() => cmd('formatBlock', block === 'blockquote' ? 'p' : 'blockquote')}><QuoteIcon /></ToolButton>
        <span className="tool-sep" />
        <ToolButton label="Link" onClick={() => setLinking('https://')}><LinkIcon /></ToolButton>
        <ToolButton label="Image" onClick={() => file.current?.click()}><ImageIcon /></ToolButton>
        <Pop label="Shapes" icon={<ShapesIcon />} wide>
          {(close) => (
            <>
              <div className="shape-grid">
                {SHAPES.map((sh) => (
                  <button
                    key={sh.name}
                    className="shape-btn"
                    aria-label={sh.name}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      insertHtml(svgImage(sh.svg(shapeColor), sh.name, 72))
                      close()
                    }}
                    dangerouslySetInnerHTML={{ __html: `<svg viewBox="0 0 100 100" width="26" height="26">${sh.svg(shapeColor)}</svg>` }}
                  />
                ))}
              </div>
              <div className="shape-colors" role="radiogroup" aria-label="Shape color">
                {SHAPE_COLORS.map((c) => (
                  <button key={c} role="radio" aria-checked={shapeColor === c} aria-label={c} className={`swatch-btn${shapeColor === c ? ' on' : ''}`} style={{ background: c }} onMouseDown={(e) => e.preventDefault()} onClick={() => setShapeColor(c)} />
                ))}
                <label className="custom-color">
                  <input type="color" value={shapeColor} onChange={(e) => setShapeColor(e.target.value)} />
                  Custom…
                </label>
              </div>
            </>
          )}
        </Pop>
        <Pop label="Math symbols" icon={<SigmaIcon />} wide>
          {(close) => (
            <div className="symbol-grid">
              {SYMBOLS.map((sym) => (
                <button key={sym} className="symbol-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => { cmd('insertText', sym); close() }}>
                  {sym}
                </button>
              ))}
            </div>
          )}
        </Pop>
        <ToolButton
          label="Table"
          onClick={() =>
            insertHtml(`<table><tbody>${Array.from({ length: 3 }, () => `<tr>${'<td><br></td>'.repeat(3)}</tr>`).join('')}</tbody></table><p><br></p>`)
          }
        >
          <TableIcon />
        </ToolButton>
        <ToolButton label="Divider" onClick={() => insertHtml('<hr><p><br></p>')}><HrIcon /></ToolButton>
        <ToolButton label="Clear formatting" onClick={() => cmd('removeFormat')}><EraseIcon /></ToolButton>
        {image && (
          <>
            <span className="tool-sep" />
            <span className="tool-label">Image</span>
            {[{ l: 'Small', w: 96 }, { l: 'Medium', w: 240 }, { l: 'Large', w: 480 }].map(({ l, w }) => (
              <button
                key={l}
                className="tool-text"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  image.width = w
                  image.removeAttribute('height')
                  if (image.classList.contains('doc-shape')) image.height = w
                  sync()
                }}
              >
                {l}
              </button>
            ))}
            <ToolButton label="Delete image" onClick={() => { image.remove(); setImage(null); sync() }}><TrashIcon size={15} /></ToolButton>
          </>
        )}
      </div>
      {linking !== null && (
        <form
          className="link-bar"
          onSubmit={(e) => {
            e.preventDefault()
            if (/^https?:\/\/\S+\.\S+/.test(linking)) cmd('createLink', linking)
            setLinking(null)
          }}
        >
          <LinkIcon />
          <input autoFocus value={linking} aria-label="Link address" onChange={(e) => setLinking(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setLinking(null)} />
          <button className="primary small" type="submit">Add link</button>
          <button className="ghost small" type="button" onClick={() => setLinking(null)}>Cancel</button>
        </form>
      )}
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (!f) return
          const reader = new FileReader()
          reader.onload = () => insertHtml(`<img src="${reader.result}" alt="${f.name.replace(/"/g, '')}" width="360">`)
          reader.readAsDataURL(f)
          e.target.value = ''
        }}
      />
      <div className="doc-scroll" onMouseDown={(e) => e.target === e.currentTarget && editor.current?.focus()}>
        <div
          ref={editor}
          className="doc-page"
          contentEditable
          suppressContentEditableWarning
          spellCheck
          role="textbox"
          aria-multiline="true"
          aria-label={doc.title}
          onInput={sync}
          onKeyUp={() => refresh((n) => n + 1)}
          onMouseUp={() => refresh((n) => n + 1)}
          onClick={(e) => setImage(e.target instanceof HTMLImageElement ? e.target : null)}
          onBlur={keepSelection}
          onPaste={(e) => {
            // Paste formatted text cleaned of anything that isn't formatting.
            const html = e.clipboardData.getData('text/html')
            if (!html) return
            e.preventDefault()
            document.execCommand('insertHTML', false, sanitizeHtml(html))
            sync()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Tab') {
              e.preventDefault()
              document.execCommand(e.shiftKey ? 'outdent' : 'indent')
            }
          }}
        />
      </div>
    </div>
  )
}
