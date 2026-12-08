import { BrowserWindow, session, type WebContents } from 'electron'

/** Claude's own tab ids start here, so they never collide with the user's tabs. */
export const AGENT_TAB_BASE = 10000
export const AGENT_PARTITION = 'persist:prism-agent'
const WIDTH = 1280
const HEIGHT = 900
const MAX_TABS = 8

interface AgentTab {
  id: number
  win: BrowserWindow
  lastUsed: number
  console: string[]
}

/**
 * Claude's private browser. Pages Claude opens, searches it runs and anything it clicks or types
 * happen here: offscreen windows in their own profile, never shown to the user and separate from
 * their cookies and sign-ins.
 */
export class AgentBrowser {
  private tabs = new Map<number, AgentTab>()
  private nextId = AGENT_TAB_BASE + 1

  constructor(private userAgent: string) {
    const ses = session.fromPartition(AGENT_PARTITION)
    ses.setUserAgent(userAgent)
    // Claude's browser never gets camera, microphone, location or notification access.
    ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
    ses.on('will-download', (e) => e.preventDefault())
  }

  static isAgentTab(id: number): boolean {
    return id > AGENT_TAB_BASE
  }

  list(): { id: number; title: string; url: string }[] {
    return [...this.tabs.values()].map((t) => ({ id: t.id, title: t.win.webContents.getTitle(), url: t.win.webContents.getURL() }))
  }

  contents(id: number): WebContents | undefined {
    const t = this.tabs.get(id)
    if (!t || t.win.isDestroyed()) return undefined
    t.lastUsed = Date.now()
    return t.win.webContents
  }

  consoleOf(id: number): string[] {
    return this.tabs.get(id)?.console ?? []
  }

  open(url: string): number {
    if (this.tabs.size >= MAX_TABS) {
      // Recycle the least recently used tab instead of piling up hidden windows.
      const oldest = [...this.tabs.values()].sort((a, b) => a.lastUsed - b.lastUsed)[0]
      this.close(oldest.id)
    }
    const id = this.nextId++
    const win = new BrowserWindow({
      show: false,
      width: WIDTH,
      height: HEIGHT,
      webPreferences: {
        partition: AGENT_PARTITION,
        offscreen: true,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        // No popups, no plugins: this browser only exists for Claude to read and act in.
        javascript: true,
        webgl: false
      }
    })
    win.webContents.setFrameRate(15)
    win.webContents.setAudioMuted(true)
    win.webContents.setWindowOpenHandler(({ url: next }) => {
      // Links that open new windows stay in the same hidden tab.
      void win.webContents.loadURL(next).catch(() => {})
      return { action: 'deny' }
    })
    const tab: AgentTab = { id, win, lastUsed: Date.now(), console: [] }
    win.webContents.on('console-message', (e) => {
      const level = (e as unknown as { level?: string }).level ?? 'info'
      if (level === 'error' || level === 'warning') {
        tab.console.push(`[${level}] ${String((e as unknown as { message?: string }).message ?? '').slice(0, 300)}`)
        if (tab.console.length > 60) tab.console.shift()
      }
    })
    this.tabs.set(id, tab)
    void win.webContents.loadURL(url).catch(() => {})
    return id
  }

  navigate(id: number, url: string): boolean {
    const wc = this.contents(id)
    if (!wc) return false
    void wc.loadURL(url).catch(() => {})
    return true
  }

  close(id: number): void {
    const t = this.tabs.get(id)
    if (!t) return
    this.tabs.delete(id)
    if (!t.win.isDestroyed()) t.win.destroy()
  }

  closeAll(): void {
    for (const id of [...this.tabs.keys()]) this.close(id)
  }

  waitForLoad(id: number, timeoutMs = 15000): Promise<void> {
    const wc = this.contents(id)
    if (!wc || !wc.isLoading()) return Promise.resolve()
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer)
        wc.off('did-stop-loading', done)
        resolve()
      }
      const timer = setTimeout(done, timeoutMs)
      wc.on('did-stop-loading', done)
    })
  }
}
