import { useEffect, useRef } from 'react'
import { basicSetup } from 'codemirror'
import { indentWithTab } from '@codemirror/commands'
import { cpp } from '@codemirror/lang-cpp'
import { css } from '@codemirror/lang-css'
import { go } from '@codemirror/lang-go'
import { html } from '@codemirror/lang-html'
import { java } from '@codemirror/lang-java'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { php } from '@codemirror/lang-php'
import { python } from '@codemirror/lang-python'
import { rust } from '@codemirror/lang-rust'
import { HighlightStyle, StreamLanguage, syntaxHighlighting, type LanguageSupport, type StreamParser } from '@codemirror/language'
import { csharp, dart, kotlin, scala } from '@codemirror/legacy-modes/mode/clike'
import { clojure } from '@codemirror/legacy-modes/mode/clojure'
import { d as dlang } from '@codemirror/legacy-modes/mode/d'
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile'
import { fortran } from '@codemirror/legacy-modes/mode/fortran'
import { groovy } from '@codemirror/legacy-modes/mode/groovy'
import { haskell } from '@codemirror/legacy-modes/mode/haskell'
import { julia } from '@codemirror/legacy-modes/mode/julia'
import { lua } from '@codemirror/legacy-modes/mode/lua'
import { fSharp, oCaml } from '@codemirror/legacy-modes/mode/mllike'
import { pascal } from '@codemirror/legacy-modes/mode/pascal'
import { perl } from '@codemirror/legacy-modes/mode/perl'
import { powerShell } from '@codemirror/legacy-modes/mode/powershell'
import { properties } from '@codemirror/legacy-modes/mode/properties'
import { r } from '@codemirror/legacy-modes/mode/r'
import { ruby } from '@codemirror/legacy-modes/mode/ruby'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { standardSQL } from '@codemirror/legacy-modes/mode/sql'
import { swift } from '@codemirror/legacy-modes/mode/swift'
import { toml } from '@codemirror/legacy-modes/mode/toml'
import { yaml } from '@codemirror/legacy-modes/mode/yaml'
import { Compartment, EditorState, Prec, StateEffect, StateField, type Extension } from '@codemirror/state'
import { Decoration, EditorView, keymap, WidgetType } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'

/** Syntax colors for light and dark themes (code colors, not interface colors). */
const LIGHT = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: '#a626a4' },
  { tag: [t.string, t.special(t.string), t.regexp], color: '#50a14f' },
  { tag: [t.number, t.bool, t.null, t.atom], color: '#b76b01' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#8a8f98', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#4078f2' },
  { tag: [t.typeName, t.className, t.namespace], color: '#c18401' },
  { tag: [t.tagName], color: '#e45649' },
  { tag: [t.attributeName, t.propertyName], color: '#986801' },
  { tag: [t.definition(t.variableName)], color: '#383a42' }
])
const DARK = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: '#c678dd' },
  { tag: [t.string, t.special(t.string), t.regexp], color: '#98c379' },
  { tag: [t.number, t.bool, t.null, t.atom], color: '#d19a66' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#7f848e', fontStyle: 'italic' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#61afef' },
  { tag: [t.typeName, t.className, t.namespace], color: '#e5c07b' },
  { tag: [t.tagName], color: '#e06c75' },
  { tag: [t.attributeName, t.propertyName], color: '#d19a66' }
])

/** The editor follows Prism's theme through its CSS variables. */
const chrome = EditorView.theme({
  '&': { height: '100%', fontSize: '13.5px', backgroundColor: 'var(--surface)', color: 'var(--text)' },
  '.cm-scroller': { fontFamily: 'var(--font-mono, Consolas, monospace)', lineHeight: '1.55' },
  '.cm-gutters': { backgroundColor: 'var(--surface)', color: 'var(--text-muted)', border: 'none', borderRight: '1px solid var(--border)' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--accent) 6%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text)' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'color-mix(in srgb, var(--accent) 24%, transparent) !important' },
  '.cm-matchingBracket': { backgroundColor: 'color-mix(in srgb, var(--accent) 20%, transparent)', outline: 'none' },
  '&.cm-focused': { outline: 'none' },
  '.cm-tooltip': { backgroundColor: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' },
  '.cm-panels': { backgroundColor: 'var(--surface-2)', color: 'var(--text)' },
  '.cm-ghost': { color: 'var(--text-muted)', opacity: '0.75', whiteSpace: 'pre', pointerEvents: 'none' },
  '.cm-ghost-hint': {
    marginLeft: '10px',
    fontFamily: 'var(--font)',
    fontSize: '11px',
    padding: '1px 6px',
    borderRadius: '4px',
    border: '1px solid var(--border)',
    color: 'var(--text-muted)'
  }
})

const legacy = (p: StreamParser<unknown>): Extension => StreamLanguage.define(p)

/** Highlighting for a file name (also works for Dockerfile, Makefile and the like). */
export function languageFor(file: string): LanguageSupport | Extension | [] {
  const base = file.split('/').pop()?.toLowerCase() ?? ''
  if (base === 'dockerfile') return legacy(dockerFile as StreamParser<unknown>)
  if (base === 'makefile') return legacy(shell as StreamParser<unknown>)
  const ext = base.includes('.') ? (base.split('.').pop() ?? '') : ''
  switch (ext) {
    case 'js':
    case 'mjs':
    case 'cjs':
      return javascript()
    case 'jsx':
      return javascript({ jsx: true })
    case 'ts':
    case 'mts':
    case 'cts':
      return javascript({ typescript: true })
    case 'tsx':
      return javascript({ typescript: true, jsx: true })
    case 'py':
    case 'pyw':
      return python()
    case 'c':
    case 'h':
    case 'cpp':
    case 'cc':
    case 'cxx':
    case 'hpp':
    case 'hh':
    case 'zig':
      return cpp()
    case 'java':
      return java()
    case 'rs':
      return rust()
    case 'go':
      return go()
    case 'html':
    case 'htm':
    case 'vue':
    case 'svelte':
    case 'xml':
    case 'svg':
      return html()
    case 'css':
    case 'scss':
    case 'less':
      return css()
    case 'php':
      return php()
    case 'json':
    case 'jsonc':
      return json()
    case 'md':
    case 'markdown':
      return markdown()
    case 'cs':
      return legacy(csharp as StreamParser<unknown>)
    case 'kt':
    case 'kts':
      return legacy(kotlin as StreamParser<unknown>)
    case 'scala':
    case 'sc':
      return legacy(scala as StreamParser<unknown>)
    case 'dart':
      return legacy(dart as StreamParser<unknown>)
    case 'swift':
      return legacy(swift as StreamParser<unknown>)
    case 'rb':
    case 'ex':
    case 'exs':
      return legacy(ruby as StreamParser<unknown>)
    case 'lua':
      return legacy(lua as StreamParser<unknown>)
    case 'pl':
    case 'pm':
      return legacy(perl as StreamParser<unknown>)
    case 'sh':
    case 'bash':
    case 'zsh':
    case 'bat':
    case 'cmd':
      return legacy(shell as StreamParser<unknown>)
    case 'ps1':
    case 'psm1':
      return legacy(powerShell as StreamParser<unknown>)
    case 'r':
      return legacy(r as StreamParser<unknown>)
    case 'jl':
      return legacy(julia as StreamParser<unknown>)
    case 'hs':
    case 'lhs':
      return legacy(haskell as StreamParser<unknown>)
    case 'ml':
    case 'mli':
      return legacy(oCaml as StreamParser<unknown>)
    case 'fs':
    case 'fsx':
      return legacy(fSharp as StreamParser<unknown>)
    case 'clj':
    case 'cljs':
    case 'edn':
      return legacy(clojure as StreamParser<unknown>)
    case 'groovy':
    case 'gradle':
      return legacy(groovy as StreamParser<unknown>)
    case 'd':
      return legacy(dlang as StreamParser<unknown>)
    case 'f90':
    case 'f95':
    case 'f':
      return legacy(fortran as StreamParser<unknown>)
    case 'pas':
    case 'pp':
      return legacy(pascal as StreamParser<unknown>)
    case 'sql':
      return legacy(standardSQL as StreamParser<unknown>)
    case 'yml':
    case 'yaml':
      return legacy(yaml as StreamParser<unknown>)
    case 'toml':
      return legacy(toml as StreamParser<unknown>)
    case 'ini':
    case 'cfg':
    case 'conf':
    case 'properties':
    case 'env':
      return legacy(properties as StreamParser<unknown>)
    case 'nim':
      return python()
    default:
      return []
  }
}

const isDark = (): boolean => {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim()
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(bg)
  if (!m) return false
  const [rr, g, b] = m.slice(1).map((x) => parseInt(x, 16))
  return rr * 0.299 + g * 0.587 + b * 0.114 < 128
}

// ---------- Inline AI suggestions ("ghost text") ----------

type Ghost = { pos: number; text: string } | null
const setGhost = StateEffect.define<Ghost>()

class GhostWidget extends WidgetType {
  constructor(readonly text: string) {
    super()
  }
  eq(o: GhostWidget): boolean {
    return o.text === this.text
  }
  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'cm-ghost'
    span.textContent = this.text
    const hint = document.createElement('span')
    hint.className = 'cm-ghost-hint'
    hint.textContent = 'Tab'
    span.appendChild(hint)
    return span
  }
  ignoreEvent(): boolean {
    return true
  }
}

const ghostField = StateField.define<Ghost>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setGhost)) return e.value
    if (!value) return null
    if (tr.docChanged) {
      // Typing the start of the suggestion keeps the rest of it.
      let typed = ''
      let ok = true
      tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
        if (fromA !== value.pos || toA !== fromA) ok = false
        typed += inserted.toString()
      })
      if (ok && typed && value.text.startsWith(typed) && typed.length < value.text.length) return { pos: value.pos + typed.length, text: value.text.slice(typed.length) }
      return null
    }
    if (tr.selection && tr.state.selection.main.head !== value.pos) return null
    return value
  },
  provide: (f) => EditorView.decorations.from(f, (g) => (g ? Decoration.set([Decoration.widget({ widget: new GhostWidget(g.text), side: 1 }).range(g.pos)]) : Decoration.none))
})

function acceptGhost(view: EditorView): boolean {
  const g = view.state.field(ghostField, false)
  if (!g) return false
  view.dispatch({ changes: { from: g.pos, insert: g.text }, selection: { anchor: g.pos + g.text.length }, effects: setGhost.of(null), userEvent: 'input.complete' })
  return true
}

/** Ctrl+Right: take the suggestion one word at a time. */
function acceptWord(view: EditorView): boolean {
  const g = view.state.field(ghostField, false)
  if (!g) return false
  const m = /^(\s*[\w$]+|\s*[^\w$\s]+|\s+)/.exec(g.text)
  const part = m ? m[0] : g.text
  // The ghost field keeps the rest of the suggestion when what's inserted is its start.
  view.dispatch({ changes: { from: g.pos, insert: part }, selection: { anchor: g.pos + part.length }, userEvent: 'input.type' })
  return true
}

function clearGhost(view: EditorView): boolean {
  if (!view.state.field(ghostField, false)) return false
  view.dispatch({ effects: setGhost.of(null) })
  return true
}

/**
 * Asks for a suggestion after a short pause in typing. Typing on cancels a request in flight, and
 * recent suggestions are remembered, so backspacing and retyping shows them again at once.
 */
function suggestions(get: () => ((before: string, after: string) => Promise<string>) | undefined, enabled: () => boolean, cancel: () => void): Extension {
  let timer: ReturnType<typeof setTimeout> | undefined
  let ticket = 0
  let inflight = false
  const cache = new Map<string, string>()
  const keyOf = (before: string, after: string): string => `${before.slice(-600)}\u0000${after.slice(0, 160)}`
  const stale = (): void => {
    ticket++
    if (inflight) {
      inflight = false
      cancel()
    }
  }
  const ask = (view: EditorView, manual: boolean): void => {
    const fn = get()
    if (!fn || (!manual && !enabled())) return
    const { state } = view
    const sel = state.selection.main
    if (!sel.empty) return
    const line = state.doc.lineAt(sel.head)
    const rest = state.doc.sliceString(sel.head, line.to)
    // Only where code would continue: at the end of a line, or before closing brackets.
    if (!manual && !/^[\s)\]}'"`;,]*$/.test(rest)) return
    const before = state.doc.sliceString(0, sel.head)
    if (!manual && !before.trim()) return
    const after = state.doc.sliceString(sel.head)
    const key = keyOf(before, after)
    const hit = cache.get(key)
    if (hit) {
      view.dispatch({ effects: setGhost.of({ pos: sel.head, text: hit }) })
      return
    }
    const mine = ++ticket
    const doc = state.doc
    inflight = true
    void fn(before, after).then((text) => {
      if (mine === ticket) inflight = false
      if (text.trim()) {
        cache.set(key, text)
        if (cache.size > 60) cache.delete(cache.keys().next().value!)
      }
      if (mine !== ticket || !text.trim() || view.state.doc !== doc || view.state.selection.main.head !== sel.head) return
      view.dispatch({ effects: setGhost.of({ pos: sel.head, text }) })
    })
  }
  return [
    ghostField,
    Prec.highest(
      keymap.of([
        { key: 'Tab', run: acceptGhost },
        { key: 'Mod-ArrowRight', run: acceptWord },
        { key: 'Escape', run: clearGhost },
        { key: 'Alt-\\', preventDefault: true, run: (v) => (ask(v, true), true) }
      ])
    ),
    EditorView.updateListener.of((u) => {
      if (!u.docChanged || !u.transactions.some((tr) => tr.isUserEvent('input.type') || tr.isUserEvent('delete'))) {
        if (u.selectionSet && !u.docChanged) stale()
        return
      }
      stale()
      clearTimeout(timer)
      // Still showing the rest of a suggestion the user is typing through: no new request.
      if (u.state.field(ghostField, false)) return
      timer = setTimeout(() => ask(u.view, false), 420)
    }),
    EditorView.domEventHandlers({ blur: () => void (stale(), clearTimeout(timer)) })
  ]
}

export interface CodeEditorHandle {
  selection: () => string
}

/** CodeMirror for one file. `file` picks the language; changing it swaps documents. */
export function CodeEditor({
  file,
  value,
  onChange,
  onRun,
  onSave,
  suggest,
  suggestOn = true,
  cancelSuggest,
  handle
}: {
  file: string
  value: string
  onChange: (v: string) => void
  onRun: () => void
  onSave?: () => void
  /** Returns text to insert at the cursor (AI suggestions). */
  suggest?: (before: string, after: string) => Promise<string>
  suggestOn?: boolean
  /** Cancels a suggestion request in flight (the user kept typing). */
  cancelSuggest?: () => void
  handle?: (h: CodeEditorHandle | null) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const lang = useRef(new Compartment())
  const cb = useRef({ onChange, onRun, onSave, suggest, suggestOn, cancelSuggest })
  cb.current = { onChange, onRun, onSave, suggest, suggestOn, cancelSuggest }

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          suggestions(
            () => cb.current.suggest,
            () => cb.current.suggestOn,
            () => cb.current.cancelSuggest?.()
          ),
          basicSetup,
          keymap.of([
            indentWithTab,
            { key: 'Mod-Enter', preventDefault: true, run: () => (cb.current.onRun(), true) },
            { key: 'Mod-s', preventDefault: true, run: () => (cb.current.onSave?.(), true) }
          ]),
          lang.current.of(languageFor(file)),
          syntaxHighlighting(isDark() ? DARK : LIGHT),
          chrome,
          EditorView.updateListener.of((u) => u.docChanged && cb.current.onChange(u.state.doc.toString()))
        ]
      })
    })
    view.current = v
    handle?.({ selection: () => v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to) })
    v.focus()
    return () => {
      handle?.(null)
      v.destroy()
    }
    // One editor per file: the parent keys this component by file name.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Outside changes (Claude edits, a file changed on disk) replace the text.
  useEffect(() => {
    const v = view.current
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } })
  }, [value])

  return <div className="code-editor" ref={host} />
}
