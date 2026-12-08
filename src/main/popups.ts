import { BaseWindow, WebContentsView, type BrowserWindowConstructorOptions, type WebContents } from 'electron'

/** Height of the read-only address strip at the top of every popup. */
const STRIP = 34

/** The strip: a lock (or warning) and the page's address. Plain text only; nothing here is page-controlled HTML. */
const STRIP_HTML = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
  :root { color-scheme: light dark; --bg: #f1f3f4; --fg: #202124; --muted: #5f6368; --warn: #b3261e; }
  @media (prefers-color-scheme: dark) { :root { --bg: #292a2d; --fg: #e8eaed; --muted: #9aa0a6; --warn: #f2b8b5; } }
  html, body { margin: 0; height: 100%; background: var(--bg); color: var(--fg); font: 13px 'Segoe UI', system-ui, sans-serif; user-select: text; }
  body { display: flex; align-items: center; gap: 8px; padding: 0 12px; box-sizing: border-box; border-bottom: 1px solid color-mix(in srgb, var(--fg) 14%, transparent); overflow: hidden; }
  svg { flex: none; }
  #host { font-weight: 600; white-space: nowrap; }
  #rest { color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .insecure #host, .insecure svg, #warn { color: var(--warn); }
  #warn { display: none; font-weight: 600; white-space: nowrap; }
  .insecure #warn { display: inline; }
</style>
<svg id="icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
<span id="warn">Not secure</span><span id="host"></span><span id="rest"></span>
<script>
  window.show = (host, rest, secure) => {
    document.getElementById('host').textContent = host
    document.getElementById('rest').textContent = rest
    document.body.className = secure ? '' : 'insecure'
    document.title = host
  }
</script>`

/**
 * A real popup window for `window.open` calls that ask for one (sign-in with Google, Microsoft,
 * Apple, payment pages…). Unlike a tab, it keeps `window.opener`, so the popup can hand its result
 * back to the page that opened it. It shares the opener's browser profile, and shows a read-only
 * address strip so a page can't pass itself off as another site.
 */
export function openPopup(
  options: BrowserWindowConstructorOptions & { webContents?: WebContents },
  parent: BaseWindow,
  setup: (wc: WebContents) => void
): WebContents {
  const width = Math.max(320, Math.min(1400, options.width ?? 520))
  const height = Math.max(260, Math.min(1000, options.height ?? 640))
  const win = new BaseWindow({
    width,
    height: height + STRIP,
    x: options.x,
    y: options.y,
    minWidth: 320,
    minHeight: 200,
    parent,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    title: 'Loading…'
  })
  // Prism's own HTML, no preload. executeJavaScript runs in the page's main world, so the strip
  // works with context isolation on like every other view; it can't navigate or open windows.
  const strip = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true } })
  strip.webContents.on('will-navigate', (e) => e.preventDefault())
  strip.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  void strip.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(STRIP_HTML)}`)
  // The page: Chromium's own web contents for this popup, so the opener link stays intact.
  const page = new WebContentsView({ webPreferences: options.webPreferences, webContents: options.webContents })
  win.contentView.addChildView(strip)
  win.contentView.addChildView(page)
  const layout = (): void => {
    const [w, h] = win.getContentSize()
    strip.setBounds({ x: 0, y: 0, width: w, height: STRIP })
    page.setBounds({ x: 0, y: STRIP, width: w, height: Math.max(0, h - STRIP) })
  }
  layout()
  win.on('resize', layout)

  const wc = page.webContents
  const showUrl = (): void => {
    let host = ''
    let rest = ''
    let secure = false
    try {
      const u = new URL(wc.getURL())
      host = u.host || u.protocol
      rest = `${u.pathname === '/' ? '' : u.pathname}${u.search}`.slice(0, 200)
      secure = u.protocol === 'https:'
    } catch {
      host = 'about:blank'
    }
    if (!strip.webContents.isDestroyed()) {
      void strip.webContents.executeJavaScript(`window.show && window.show(${JSON.stringify(host)}, ${JSON.stringify(rest)}, ${secure})`).catch(() => {})
    }
    win.setTitle(`${host}${wc.getTitle() && wc.getTitle() !== wc.getURL() ? ` · ${wc.getTitle()}` : ''}`)
  }
  strip.webContents.on('did-finish-load', showUrl)
  wc.on('did-navigate', showUrl)
  wc.on('did-navigate-in-page', showUrl)
  wc.on('page-title-updated', showUrl)
  // Popups load only web pages: no prism://, file: or other schemes.
  wc.on('will-navigate', (e) => {
    if (!/^(https?:|about:blank)/.test(e.url)) e.preventDefault()
  })
  wc.on('destroyed', () => {
    if (!win.isDestroyed()) win.close()
  })
  win.on('closed', () => {
    if (!wc.isDestroyed()) wc.close()
    if (!strip.webContents.isDestroyed()) strip.webContents.close()
  })
  setup(wc)
  return wc
}
