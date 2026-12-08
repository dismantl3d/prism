import { BrowserWindow, WebContentsView, type Input, type WebContents } from 'electron'
import { EventEmitter } from 'node:events'
import { INTERNAL_PAGES, isInternalUrl, isKnownInternal } from '@shared/omnibox'
import { randomBytes } from 'node:crypto'
import type { Rect, SplitState, TabGroup, TabInfo, TabsState, ViewLayout } from '@shared/types'
import { hostOf } from './history'
import { isReadable } from './reader'
import { formsPreloadPath } from './paths'
import { openPopup } from './popups'
import { isSignInPopup } from './googleSignIn'

export const HOME_URL = 'prism://home'
export const PARTITION = 'persist:prism'

interface Tab {
  id: number
  url: string
  title: string
  favicon?: string
  loading: boolean
  view?: WebContentsView
  devtools?: WebContentsView
  console: string[]
  /** When the current navigation started, so history shows when you clicked, not when the page answered. */
  navStarted?: number
  /** Virtual browser id; undefined = the user's main profile. */
  space?: string
  group?: string
  /** Set while the tab sleeps (no page loaded); it wakes on activate. */
  asleep?: boolean
  lastActive: number
  readable?: boolean
}

/** Saved between runs so Prism can reopen your tabs. */
export interface SessionSnapshot {
  tabs: { url: string; title: string; space?: string; group?: string }[]
  active: number
  groups: TabGroup[]
}

const GROUP_COLORS = ['#1a73e8', '#d93025', '#f9ab00', '#188038', '#d01884', '#a142f4', '#007b83', '#5f6368']

export type ShortcutHandler = (input: Input) => boolean
const ZERO: Rect = { x: 0, y: 0, width: 0, height: 0 }

/**
 * Owns the user's browser tabs. Website tabs are real Chromium WebContentsViews layered over the
 * shell UI inside the rectangles the renderer reports; Prism pages (prism://...) are drawn by the
 * renderer itself, so their tabs have no view. Two tabs can share the window in split view, and
 * developer tools dock inside the window.
 */
export class TabManager extends EventEmitter {
  private tabs = new Map<number, Tab>()
  private order: number[] = []
  private nextId = 1
  private activeId = 0
  private split: SplitState | null = null
  private layoutRects: ViewLayout = { main: ZERO }
  private suppressed = false
  private updateTimer?: NodeJS.Timeout

  constructor(
    private win: BrowserWindow,
    private onShortcut: ShortcutHandler,
    /** Titles for Prism pages that have their own (sheets, docs, searches). */
    private titleFor: (url: string) => string | undefined,
    /** The browser profile for a virtual browser (or the main one), set up on first use. */
    private partitionFor: (space?: string) => string,
    /** Minutes before an unused tab sleeps (0 = never). */
    private sleepAfter: () => number
  ) {
    super()
    setInterval(() => this.sleepIdle(), 60_000).unref()
  }

  private groups = new Map<string, TabGroup>()
  /** Ads and trackers blocked on each page, reported by SiteSecurity. */
  blockedCount: (webContentsId: number) => number = () => 0

  /**
   * Sends a user tab somewhere else before it opens a page (mail.google.com → SmartBox).
   * Returns the new address, or null to open the page as asked.
   */
  rewrite: (url: string, space?: string) => string | null = () => null
  /** Tabs where the user chose "open the site anyway", until they leave that site. */
  private passThrough = new Map<number, string>()

  /**
   * Let this tab open `url`'s site without being rewritten, until it goes to another site. The
   * site is the last two labels of the host, so Gmail's sign-in detour (accounts.google.com, then
   * back to mail.google.com) stays allowed.
   */
  allowSite(id: number, url: string): void {
    const site = siteOf(url)
    if (site) this.passThrough.set(id, site)
  }

  private rewriteFor(tab: Tab, url: string): string | null {
    const pass = this.passThrough.get(tab.id)
    if (pass) {
      if (pass === siteOf(url)) return null
      this.passThrough.delete(tab.id)
    }
    return /^(https?|file):/i.test(url) ? this.rewrite(url, tab.space) : null
  }

  state(): TabsState {
    return {
      tabs: this.order.map((id) => this.info(this.tabs.get(id)!)),
      activeId: this.activeId,
      split: this.split,
      groups: [...this.groups.values()]
    }
  }

  /** The tab showing a given page's web contents. */
  tabOf(webContentsId: number): number | undefined {
    for (const t of this.tabs.values()) if (t.view && !t.view.webContents.isDestroyed() && t.view.webContents.id === webContentsId) return t.id
    return undefined
  }

  // ---------- Sleeping tabs ----------

  /** Unload tabs left unused for a while; they keep their place, title and icon, and reload when opened. */
  private sleepIdle(): void {
    const minutes = this.sleepAfter()
    if (!minutes) return
    const cutoff = Date.now() - minutes * 60_000
    for (const t of this.tabs.values()) {
      if (t.asleep || !t.view || t.id === this.activeId || t.lastActive > cutoff || t.devtools) continue
      if (this.split && (this.split.left === t.id || this.split.right === t.id)) continue
      const wc = t.view.webContents
      if (wc.isDestroyed() || wc.isCurrentlyAudible() || isInternalUrl(t.url)) continue
      this.win.contentView.removeChildView(t.view)
      wc.close()
      t.view = undefined
      t.asleep = true
    }
    this.changed()
  }

  // ---------- Groups ----------

  group(ids: number[], name = 'Group'): string {
    const id = randomBytes(4).toString('hex')
    this.groups.set(id, { id, name, color: GROUP_COLORS[this.groups.size % GROUP_COLORS.length], collapsed: false })
    this.addToGroup(ids, id)
    return id
  }

  addToGroup(ids: number[], group: string): void {
    if (!this.groups.has(group)) return
    // Keep a group's tabs next to each other.
    const members = this.order.filter((t) => this.tabs.get(t)?.group === group)
    let at = members.length ? this.order.indexOf(members[members.length - 1]) + 1 : this.order.indexOf(ids[0])
    for (const id of ids) {
      const t = this.tabs.get(id)
      if (!t) continue
      t.group = group
      const i = this.order.indexOf(id)
      this.order.splice(i, 1)
      if (i < at) at--
      this.order.splice(at++, 0, id)
    }
    this.changed()
  }

  ungroup(ids: number[]): void {
    for (const id of ids) {
      const t = this.tabs.get(id)
      if (t) t.group = undefined
    }
    this.pruneGroups()
    this.changed()
  }

  updateGroup(id: string, patch: Partial<Omit<TabGroup, 'id'>>): void {
    const g = this.groups.get(id)
    if (!g) return
    Object.assign(g, patch)
    // A collapsed group can't hold the tab you're looking at.
    if (g.collapsed && this.tabs.get(this.activeId)?.group === id) {
      const next = this.order.find((t) => this.tabs.get(t)?.group !== id)
      if (next) this.activate(next)
    }
    this.changed()
  }

  closeGroup(id: string): void {
    const g = this.groups.get(id)
    if (g) this.emit('group-closed', { name: g.name, color: g.color, urls: this.order.map((t) => this.tabs.get(t)!).filter((t) => t.group === id).map((t) => t.url) })
    for (const t of [...this.tabs.values()]) if (t.group === id) this.close(t.id)
    this.groups.delete(id)
    this.changed()
  }

  private pruneGroups(): void {
    for (const g of this.groups.keys()) if (![...this.tabs.values()].some((t) => t.group === g)) this.groups.delete(g)
  }

  // ---------- Session restore ----------

  snapshot(): SessionSnapshot {
    const tabs = this.order
      .map((id) => this.tabs.get(id)!)
      .filter((t) => !t.space || !this.partitionFor(t.space).startsWith('space-tmp'))
      // The page actually showing, not a link that turned out to be a download.
      .map((t) => {
        const live = t.view && !t.view.webContents.isDestroyed() ? t.view.webContents.getURL() : ''
        const url = t.view && !t.asleep && !isInternalUrl(t.url) ? live || HOME_URL : t.url
        return { url, title: t.title, space: t.space, group: t.group }
      })
    return { tabs, active: Math.max(0, this.order.indexOf(this.activeId)), groups: [...this.groups.values()] }
  }

  /** Reopen tabs from last time. Only the active one loads now; the rest wait asleep until opened. */
  restore(s: SessionSnapshot): void {
    for (const g of s.groups ?? []) this.groups.set(g.id, { ...g })
    s.tabs.forEach((t, i) => {
      const id = this.nextId++
      const asleep = i !== s.active && !isInternalUrl(t.url)
      this.tabs.set(id, { id, url: t.url, title: t.title, loading: false, console: [], space: t.space, group: t.group, asleep, lastActive: Date.now() })
      this.order.push(id)
      if (i === s.active) this.activeId = id
      if (!asleep) this.navigate(id, t.url)
    })
    this.pruneGroups()
    this.changed()
  }

  readableTabs(): number[] {
    return [...this.tabs.values()].filter((t) => t.readable).map((t) => t.id)
  }

  activeTab(): TabInfo | undefined {
    const tab = this.tabs.get(this.activeId)
    return tab && this.info(tab)
  }

  get(id: number): TabInfo | undefined {
    const tab = this.tabs.get(id)
    return tab && this.info(tab)
  }

  /** The web contents of a website tab (undefined for Prism pages). */
  contents(id: number): WebContents | undefined {
    const tab = this.tabs.get(id)
    return tab?.view && !isInternalUrl(tab.url) ? tab.view.webContents : undefined
  }

  /** True for the web contents of one of the user's website tabs. */
  ownsContents(webContentsId: number): boolean {
    for (const t of this.tabs.values()) if (t.view && t.view.webContents.id === webContentsId) return true
    return false
  }

  /** Popup windows that pages opened (sign-in and the like), by web contents id → opener tab. */
  private popups = new Map<number, number>()

  /** Whether this web contents is a popup a user tab opened. */
  isPopup(webContentsId: number): boolean {
    return this.popups.has(webContentsId)
  }

  /**
   * `window.open` with a size ("new-window") is a popup the page means to talk to, usually a
   * sign-in: it opens as a real popup so `window.opener` works. So do OAuth pages opened like a
   * tab (`isSignInPopup`). Everything else (links with target=_blank, plain window.open) opens
   * as a tab next to the opener, as before.
   */
  private openHandler(tab: Tab): (d: Electron.HandlerDetails) => Electron.WindowOpenHandlerResponse {
    return ({ url, disposition }) => {
      if ((disposition === 'new-window' && /^(https?:|about:blank)/.test(url)) || isSignInPopup(url)) {
        return {
          action: 'allow',
          createWindow: (options) =>
            openPopup(options, this.win, (wc) => {
              this.popups.set(wc.id, tab.id)
              wc.once('destroyed', () => this.popups.delete(wc.id))
              // A popup's own links and popups go to tabs.
              wc.setWindowOpenHandler(({ url: next }) => {
                if (/^https?:/.test(next)) this.create(next, { activate: true, afterId: tab.id })
                return { action: 'deny' }
              })
            }),
          overrideBrowserWindowOptions: {
            webPreferences: {
              partition: this.partitionFor(tab.space),
              sandbox: true,
              contextIsolation: true,
              nodeIntegration: false,
              preload: formsPreloadPath()
            }
          }
        }
      }
      this.create(url, { activate: true, afterId: tab.id })
      return { action: 'deny' }
    }
  }

  consoleOf(id: number): string[] {
    return this.tabs.get(id)?.console ?? []
  }

  get activeTabId(): number {
    return this.activeId
  }

  create(url = HOME_URL, opts: { activate?: boolean; afterId?: number; space?: string; group?: string } = {}): number {
    const id = this.nextId++
    const after0 = this.tabs.get(opts.afterId ?? this.activeId)
    // New tabs opened from a tab stay in its virtual browser and its group.
    const space = 'space' in opts ? opts.space : after0?.space
    const tab: Tab = { id, url, title: INTERNAL_PAGES[url] ?? url, loading: false, console: [], space, group: opts.group, lastActive: Date.now() }
    this.tabs.set(id, tab)
    const after = opts.afterId ?? this.activeId
    const pos = this.order.indexOf(after)
    this.order.splice(pos >= 0 ? pos + 1 : this.order.length, 0, id)
    if (opts.activate ?? true) this.activeId = id
    this.navigate(id, url)
    return id
  }

  navigate(id: number, url: string): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    if (isInternalUrl(url)) {
      tab.url = isKnownInternal(url) ? url : HOME_URL
      tab.title = this.titleFor(tab.url) ?? INTERNAL_PAGES[tab.url] ?? 'Prism'
      tab.favicon = undefined
      tab.loading = false
      if (tab.devtools) this.closeDevtools(id)
      if (tab.url.startsWith('prism://search')) this.emit('visit', tab.id, tab.url, tab.title, Date.now())
    } else {
      const to = this.rewriteFor(tab, url)
      if (to) return this.navigate(id, to)
      const view = this.ensureView(tab)
      tab.url = url
      tab.loading = true
      view.webContents.loadURL(url).catch(() => {
        /* load failures surface as did-fail-load; nothing to do here */
      })
    }
    this.layout()
    this.changed()
  }

  /** Refresh the title of Prism pages (e.g. after a sheet is renamed). */
  retitle(): void {
    for (const tab of this.tabs.values()) {
      if (isInternalUrl(tab.url)) tab.title = this.titleFor(tab.url) ?? INTERNAL_PAGES[tab.url] ?? tab.title
    }
    this.changed()
  }

  activate(id: number): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    this.activeId = id
    tab.lastActive = Date.now()
    if (tab.group && this.groups.get(tab.group)?.collapsed) this.groups.get(tab.group)!.collapsed = false
    if (tab.asleep) {
      tab.asleep = false
      this.navigate(id, tab.url)
      return
    }
    this.layout()
    this.changed()
  }

  cycle(step: 1 | -1): void {
    const i = this.order.indexOf(this.activeId)
    const next = this.order[(i + step + this.order.length) % this.order.length]
    if (next) this.activate(next)
  }

  move(id: number, toIndex: number): void {
    const i = this.order.indexOf(id)
    if (i < 0) return
    this.order.splice(i, 1)
    this.order.splice(Math.max(0, Math.min(this.order.length, toIndex)), 0, id)
    this.changed()
  }

  duplicate(id: number): number | undefined {
    const tab = this.tabs.get(id)
    return tab ? this.create(tab.url, { afterId: id }) : undefined
  }

  /** User tabs Claude may act in, granted by the user per tab. */
  controlled = new Set<number>()

  setControlled(id: number, on: boolean): void {
    if (on) this.controlled.add(id)
    else this.controlled.delete(id)
    this.changed()
  }

  close(id: number): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    this.controlled.delete(id)
    if (this.split && (this.split.left === id || this.split.right === id)) {
      const other = this.split.left === id ? this.split.right : this.split.left
      this.split = null
      if (this.activeId === id) this.activeId = other
    }
    this.closeDevtools(id, false)
    if (tab.view) {
      this.win.contentView.removeChildView(tab.view)
      tab.view.webContents.close()
    }
    const i = this.order.indexOf(id)
    this.order.splice(i, 1)
    this.tabs.delete(id)
    this.pruneGroups()
    if (tab.space && ![...this.tabs.values()].some((t) => t.space === tab.space)) this.emit('space-empty', tab.space)
    if (this.order.length === 0) {
      this.create(HOME_URL)
      return
    }
    if (this.activeId === id) this.activeId = this.order[Math.min(i, this.order.length - 1)]
    this.layout()
    this.changed()
  }

  closeOthers(id: number): void {
    for (const other of [...this.order]) if (other !== id) this.close(other)
  }

  closeToRight(id: number): void {
    const i = this.order.indexOf(id)
    for (const other of this.order.slice(i + 1)) this.close(other)
  }

  // ---------- Split view ----------

  /** Show `withId` next to the active tab. */
  splitWith(withId: number): void {
    if (!this.tabs.has(withId)) return
    let left = this.activeId
    if (left === withId) {
      // Splitting the active tab with itself: pair it with its neighbour, or a new tab.
      const i = this.order.indexOf(left)
      const neighbour = this.order[i + 1] ?? this.order[i - 1]
      left = neighbour ?? this.create(HOME_URL, { activate: false })
      ;[left, withId] = [withId, left]
    }
    this.split = { left, right: withId, ratio: 0.5 }
    this.activeId = withId
    this.layout()
    this.changed()
  }

  swapSplit(): void {
    if (!this.split) return
    this.split = { ...this.split, left: this.split.right, right: this.split.left, ratio: 1 - this.split.ratio }
    this.layout()
    this.changed()
  }

  setSplitRatio(ratio: number): void {
    if (!this.split) return
    this.split = { ...this.split, ratio: Math.max(0.2, Math.min(0.8, ratio)) }
    this.changed()
  }

  /** Leave split view, keeping `keep` (default: the active pane) in front. */
  unsplit(keep = this.activeId): void {
    if (!this.split) return
    this.split = null
    if (this.tabs.has(keep)) this.activeId = keep
    this.layout()
    this.changed()
  }

  // ---------- Developer tools, docked inside the window ----------

  toggleDevtools(id = this.activeId): void {
    const tab = this.tabs.get(id)
    if (!tab) return
    if (tab.devtools) this.closeDevtools(id)
    else this.openDevtools(id)
  }

  openDevtools(id = this.activeId, inspect?: { x: number; y: number }): void {
    const tab = this.tabs.get(id)
    const wc = this.contents(id)
    if (!tab || !wc) return
    if (!tab.devtools) {
      const dt = new WebContentsView()
      dt.setBackgroundColor('#ffffff')
      this.win.contentView.addChildView(dt)
      wc.setDevToolsWebContents(dt.webContents)
      wc.openDevTools({ mode: 'detach', activate: false })
      dt.webContents.on('before-input-event', (event, input) => {
        if (this.onShortcut(input)) event.preventDefault()
      })
      wc.once('devtools-closed', () => this.closeDevtools(id))
      tab.devtools = dt
    }
    if (inspect) wc.inspectElement(inspect.x, inspect.y)
    this.layout()
    this.changed()
  }

  closeDevtools(id: number, notify = true): void {
    const tab = this.tabs.get(id)
    const dt = tab?.devtools
    if (!tab || !dt) return
    tab.devtools = undefined
    const wc = tab.view?.webContents
    if (wc && !wc.isDestroyed() && wc.isDevToolsOpened()) wc.closeDevTools()
    this.win.contentView.removeChildView(dt)
    if (!dt.webContents.isDestroyed()) dt.webContents.close()
    if (notify) {
      this.layout()
      this.changed()
    }
  }

  back(id = this.activeId): void {
    const h = this.contents(id)?.navigationHistory
    if (h?.canGoBack()) h.goBack()
  }

  forward(id = this.activeId): void {
    const h = this.contents(id)?.navigationHistory
    if (h?.canGoForward()) h.goForward()
  }

  reload(id = this.activeId): void {
    this.contents(id)?.reload()
  }

  stop(id = this.activeId): void {
    this.contents(id)?.stop()
  }

  zoom(step: number): void {
    const wc = this.contents(this.activeId)
    if (!wc) return
    wc.setZoomLevel(step === 0 ? 0 : Math.max(-5, Math.min(5, wc.getZoomLevel() + step)))
  }

  setLayout(rects: ViewLayout): void {
    const round = (r: Rect): Rect => ({
      x: Math.round(r.x),
      y: Math.round(r.y),
      width: Math.max(0, Math.round(r.width)),
      height: Math.max(0, Math.round(r.height))
    })
    this.layoutRects = {
      main: round(rects.main),
      panes: rects.panes && [round(rects.panes[0]), round(rects.panes[1])],
      devtools: rects.devtools && round(rects.devtools)
    }
    this.layout()
  }

  /** Hide website views while an overlay (an approval prompt, the palette) is up. */
  setSuppressed(suppressed: boolean): void {
    this.suppressed = suppressed
    this.layout()
  }

  /** Resolves when the tab finishes loading, or after the timeout. */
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

  private ensureView(tab: Tab): WebContentsView {
    if (tab.view) return tab.view
    const view = new WebContentsView({
      webPreferences: {
        partition: this.partitionFor(tab.space),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        // Keep pages live while Prism is in the background.
        backgroundThrottling: false,
        // Offers to save passwords and fills saved logins and addresses. Runs isolated from the page.
        preload: formsPreloadPath()
      }
    })
    view.setBackgroundColor('#ffffff')
    view.setVisible(false)
    const wc = view.webContents
    const sync = (): void => {
      if (isInternalUrl(tab.url)) return
      tab.url = wc.getURL() || tab.url
      this.changed()
    }
    wc.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) tab.navStarted = Date.now()
    })
    // Links and redirects inside the page (e.g. Google's sign-in sending you on to Gmail).
    const intercept = (e: { url: string; isMainFrame: boolean; preventDefault: () => void }): void => {
      if (!e.isMainFrame) return
      const to = this.rewriteFor(tab, e.url)
      if (!to) return
      e.preventDefault()
      setImmediate(() => this.navigate(tab.id, to))
    }
    wc.on('will-navigate', intercept)
    wc.on('will-redirect', intercept)
    wc.on('did-navigate', () => {
      sync()
      tab.console = []
      this.emit('visit', tab.id, tab.url, '', tab.navStarted ?? Date.now())
      tab.navStarted = undefined
    })
    wc.on('did-navigate-in-page', (_e, _url, isMainFrame) => {
      sync()
      if (isMainFrame) this.emit('visit', tab.id, tab.url, wc.getTitle(), Date.now())
    })
    wc.on('page-title-updated', (_e, title) => {
      tab.title = title
      this.emit('title', tab.id, title)
      this.changed()
    })
    wc.on('page-favicon-updated', (_e, icons) => {
      tab.favicon = icons[0]
      this.changed()
    })
    wc.on('did-start-loading', () => {
      tab.loading = true
      this.changed()
    })
    wc.on('did-finish-load', () => {
      void isReadable(wc).then((r) => {
        if (tab.readable !== r) {
          tab.readable = r
          this.changed()
        }
      })
    })
    wc.on('did-stop-loading', () => {
      tab.loading = false
      if (!tab.title || tab.title === tab.url) tab.title = wc.getTitle() || tab.url
      this.changed()
    })
    wc.on('console-message', (e) => {
      const ev = e as unknown as { level?: string; message?: string; sourceId?: string; lineNumber?: number }
      if (ev.level !== 'error' && ev.level !== 'warning') return
      tab.console.push(`[${ev.level}] ${String(ev.message ?? '').slice(0, 300)}${ev.sourceId ? ` (${ev.sourceId}:${ev.lineNumber})` : ''}`)
      if (tab.console.length > 80) tab.console.shift()
    })
    wc.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      // -3 = aborted (e.g. a new navigation); -20 = blocked by Prism itself (a dangerous-site warning replaces it)
      if (!isMainFrame || code === -3 || code === -20) return
      if (url.startsWith('https://') && this.listenerCount('load-failed') && code <= -100 && code > -300) {
        // A connection or certificate error: let HTTPS-first fall back to http if it upgraded this page.
        this.emit('load-failed', tab.id, url)
      }
      tab.title = `Can't open ${url}`
      const html = `<!doctype html><meta charset="utf-8"><title>Can't open page</title>
        <body style="font:15px 'Segoe UI',system-ui;padding:72px 64px;color:#202124;max-width:640px">
        <h2 style="font-weight:500;font-size:22px">This page can't be reached</h2>
        <p style="color:#5f6368">${escapeHtml(url)}</p><p style="color:#5f6368;font-size:13px">${escapeHtml(description)} (${code})</p></body>`
      wc.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {})
    })
    wc.setWindowOpenHandler(this.openHandler(tab))
    wc.on('before-input-event', (event, input) => {
      if (this.onShortcut(input)) event.preventDefault()
    })
    wc.on('context-menu', (_e, params) => this.emit('context-menu', tab.id, params))
    wc.on('focus', () => {
      // Clicking into a split pane makes it the active tab.
      if (this.split && (this.split.left === tab.id || this.split.right === tab.id) && this.activeId !== tab.id) {
        this.activeId = tab.id
        this.changed()
      }
    })
    wc.on('render-process-gone', () => {
      tab.title = 'This tab crashed — reload to try again'
      this.changed()
    })
    this.win.contentView.addChildView(view)
    tab.view = view
    return view
  }

  private layout(): void {
    const split = this.split && (this.activeId === this.split.left || this.activeId === this.split.right) ? this.split : null
    const shown = new Map<number, Rect>()
    if (split && this.layoutRects.panes) {
      shown.set(split.left, this.layoutRects.panes[0])
      shown.set(split.right, this.layoutRects.panes[1])
    } else {
      shown.set(this.activeId, this.layoutRects.main)
    }
    for (const tab of this.tabs.values()) {
      if (tab.view) {
        const rect = shown.get(tab.id)
        const show = Boolean(rect) && !isInternalUrl(tab.url) && !this.suppressed
        if (show) tab.view.setBounds(rect!)
        tab.view.setVisible(show)
      }
      if (tab.devtools) {
        const show = tab.id === this.activeId && Boolean(this.layoutRects.devtools) && !this.suppressed
        if (show) tab.devtools.setBounds(this.layoutRects.devtools!)
        tab.devtools.setVisible(show)
      }
    }
  }

  private info(tab: Tab): TabInfo {
    const h = tab.view && !isInternalUrl(tab.url) ? tab.view.webContents.navigationHistory : undefined
    return {
      id: tab.id,
      url: tab.url,
      title: tab.title || tab.url,
      favicon: tab.favicon,
      loading: tab.loading,
      canGoBack: h?.canGoBack() ?? false,
      canGoForward: h?.canGoForward() ?? false,
      internal: isInternalUrl(tab.url),
      devtools: Boolean(tab.devtools),
      space: tab.space,
      group: tab.group,
      asleep: tab.asleep,
      readable: tab.readable,
      blocked: tab.view && !tab.view.webContents.isDestroyed() ? this.blockedCount(tab.view.webContents.id) : undefined,
      claude: this.controlled.has(tab.id) || undefined
    }
  }

  /** Tell the shell something outside the tabs changed (ad block counts). */
  refresh(): void {
    this.changed()
  }

  /** Batches change notifications so a burst of page events sends one update. */
  private changed(): void {
    if (this.updateTimer) return
    this.updateTimer = setTimeout(() => {
      this.updateTimer = undefined
      this.emit('change', this.state())
    }, 16)
  }
}

/** "mail.google.com" → "google.com": close enough to a site for "open it anyway". */
function siteOf(url: string): string {
  return hostOf(url).split('.').slice(-2).join('.')
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}
