import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { Terminal, type ITheme } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'

export interface XTermHandle {
  size: () => { cols: number; rows: number }
  write: (data: string) => void
  clear: () => void
  focus: () => void
}

const v = (name: string, fallback: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

function dark(): boolean {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(v('--surface', '#ffffff'))
  if (!m) return false
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16))
  return r * 0.299 + g * 0.587 + b * 0.114 < 128
}

/** Terminal colors follow Prism's theme; the 16 ANSI colors are tuned for light or dark backgrounds. */
function theme(): ITheme {
  const d = dark()
  return {
    background: v('--surface', d ? '#1e1f22' : '#ffffff'),
    foreground: v('--text', d ? '#e6e6e6' : '#1f1f1f'),
    cursor: v('--accent', '#ad521c'),
    cursorAccent: v('--surface', '#ffffff'),
    selectionBackground: d ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.16)',
    black: d ? '#3b3f45' : '#1f1f1f',
    red: d ? '#f2807a' : '#c22f2a',
    green: d ? '#8fcf7d' : '#2f7d32',
    yellow: d ? '#e8c46a' : '#946200',
    blue: d ? '#7cb0f5' : '#1f5fbf',
    magenta: d ? '#d19af2' : '#8e3bb3',
    cyan: d ? '#6fd0d8' : '#11707a',
    white: d ? '#d6d6d6' : '#5f6368',
    brightBlack: d ? '#8b9097' : '#80868b',
    brightRed: '#ff6b62',
    brightGreen: d ? '#a6e39a' : '#3c9142',
    brightYellow: d ? '#ffd77a' : '#b07700',
    brightBlue: d ? '#9dc4ff' : '#2b74e0',
    brightMagenta: d ? '#e0b3ff' : '#a54fd1',
    brightCyan: d ? '#8ee4ea' : '#16868f',
    brightWhite: d ? '#ffffff' : '#202124'
  }
}

/**
 * A terminal view. `initial` is replayed first (output from before the page opened); new output
 * arrives through `subscribe`. Typing goes to `onInput`, and size changes to `onResize`.
 */
export const XTerm = forwardRef<
  XTermHandle,
  {
    initial?: string
    subscribe: (write: (data: string) => void) => () => void
    onInput: (data: string) => void
    onResize: (cols: number, rows: number) => void
    visible: boolean
    label: string
  }
>(function XTerm({ initial, subscribe, onInput, onResize, visible, label }, ref) {
  const host = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal | null>(null)
  const fit = useRef<FitAddon | null>(null)
  const cb = useRef({ onInput, onResize })
  cb.current = { onInput, onResize }

  useImperativeHandle(ref, () => ({
    size: () => ({ cols: term.current?.cols ?? 100, rows: term.current?.rows ?? 24 }),
    write: (d) => term.current?.write(d),
    clear: () => term.current?.reset(),
    focus: () => term.current?.focus()
  }))

  useEffect(() => {
    const t = new Terminal({
      theme: theme(),
      fontFamily: v('--font-mono', 'Consolas, "Cascadia Mono", monospace'),
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      scrollback: 5000,
      allowProposedApi: false,
      convertEol: false,
      screenReaderMode: false
    })
    const f = new FitAddon()
    t.loadAddon(f)
    t.open(host.current!)
    t.textarea?.setAttribute('aria-label', label)
    term.current = t
    fit.current = f
    if (initial) t.write(initial)
    const offInput = t.onData((d) => cb.current.onInput(d))
    const offResize = t.onResize(({ cols, rows }) => cb.current.onResize(cols, rows))
    const unsub = subscribe((d) => t.write(d))
    // Ctrl+C copies when text is selected (otherwise it interrupts the program); Ctrl+V pastes.
    t.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown') return true
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'c' && t.hasSelection()) {
        void navigator.clipboard.writeText(t.getSelection())
        t.clearSelection()
        return false
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'v') {
        void navigator.clipboard.readText().then((x) => x && cb.current.onInput(x))
        return false
      }
      return true
    })
    const ro = new ResizeObserver(() => {
      if (host.current && host.current.offsetWidth > 0 && host.current.offsetHeight > 0) {
        try {
          f.fit()
        } catch {
          // not laid out yet
        }
      }
    })
    ro.observe(host.current!)
    // Follow theme changes.
    const mo = new MutationObserver(() => (t.options.theme = theme()))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] })
    return () => {
      ro.disconnect()
      mo.disconnect()
      unsub()
      offInput.dispose()
      offResize.dispose()
      t.dispose()
    }
    // One terminal per mount; the parent keys this component by session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!visible) return
    requestAnimationFrame(() => {
      try {
        fit.current?.fit()
      } catch {
        // hidden
      }
    })
  }, [visible])

  return <div className="xterm-host" ref={host} hidden={!visible} />
})
