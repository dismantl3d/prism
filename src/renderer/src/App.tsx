import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { internalRoute, isInternalUrl, searchUrl, type OmniboxAction } from '@shared/omnibox'
import type { ApprovalRequest, Attachment, ChatInfo, ChatMode, DockStatus, PasswordOffer, PermissionAsk, PrismConfig, SearchKind, TabInfo, TabsState, ViewLayout } from '@shared/types'
import { AnswerPanel } from './components/AnswerPanel'
import { ApprovalModal } from './components/ApprovalModal'
import { BookmarkBar } from './components/BookmarkBar'
import { CommandPalette } from './components/CommandPalette'
import { Dock } from './components/Dock'
import { DocEditor } from './components/DocEditor'
import { PageErrorBoundary } from './components/ErrorBoundary'
import { Briefcase, BriefcaseFile } from './components/Briefcase'
import { Presentation } from './components/Presentation'
import { Runnit } from './components/Runnit'
import { SmartBox } from './components/SmartBox'
import { CalendarPage } from './components/CalendarPage'
import { PdfViewer } from './components/PdfViewer'
import { HistoryPage } from './components/HistoryPage'
import { Home } from './components/Home'
import { BackIcon, BookIcon, CloseIcon, HomeIcon, CodeIcon, DotsIcon, DownloadIcon, ForwardIcon, KeyIcon, LensIcon, ReloadIcon, SparkIcon, SwapIcon, UserIcon } from './components/icons'
import { PrismLogo } from './components/PrismLogo'
import { Lens } from './components/Lens'
import { Omnibar, type FocusSignal } from './components/Omnibar'
import { SearchPage } from './components/SearchPage'
import { SettingsPage } from './components/SettingsPage'
import { PasswordManager } from './components/AccountSettings'
import { SpacesPage } from './components/SpacesPage'
import { SheetEditor } from './components/SheetEditor'
import { StorePage } from './components/StorePage'
import { TabIcon } from './components/TabIcon'
import { TabStrip } from './components/TabStrip'
import { ToastHost } from './components/Toasts'
import { Tip } from './components/Tip'
import { Welcome } from './components/Welcome'
import { Hub } from './components/Hub'
import { SecurityPage } from './components/SecurityPage'
import { GroupChips, GroupPanel } from './components/Groups'
import { BookmarkPanel } from './components/BookmarkPanel'
import { Tutorial } from './components/Tutorial'
import { DownloadsPage, SafetyCheck, WarningPage } from './components/DownloadsPage'
import { ReaderView } from './components/ReaderView'
import { ShieldsPanel } from './components/ShieldsPanel'
import { toast } from './components/Toasts'
import { allWorkflows, type DockMessage, type RunView } from './state'
import { BRIEFCASE_VIEWS } from '@shared/services'

const { prism } = window

/** Saved chats carry small previews only; full screenshots stay out of the chat file. */
const forStorage = (msgs: DockMessage[]): DockMessage[] =>
  msgs.map((m) => (m.attachments ? { ...m, attachments: m.attachments.map((a) => (a.thumb && a.thumb.length > 200_000 ? { ...a, thumb: undefined } : a)) } : m))

export function App() {
  const [tabs, setTabs] = useState<TabsState>({ tabs: [], activeId: 0 })
  const [config, setConfig] = useState<PrismConfig>()
  // Search-bar answers belong to the tab they were asked from.
  const [runs, setRuns] = useState<Record<number, RunView>>({})
  const activeRef = useRef(0)
  const startRun = (view: RunView): void => {
    setAnswers((n) => n + 1)
    setRuns((all) => ({ ...all, [activeRef.current]: view }))
  }
  const updateRun = (id: string, fn: (r: RunView) => RunView): void =>
    setRuns((all) => {
      const tab = Object.keys(all).find((k) => all[Number(k)].id === id)
      return tab === undefined ? all : { ...all, [tab]: fn(all[Number(tab)]) }
    })
  const [dockOpen, setDockOpen] = useState(false)
  // Collapsed: the dock shrinks to a rail; its conversation keeps running in the main process.
  const [dockCollapsed, setDockCollapsed] = useState(false)
  const [dockMessages, setDockMessages] = useState<DockMessage[]>([])
  const [dockStatus, setDockStatus] = useState<{ status: DockStatus; message?: string }>({ status: 'starting' })
  const [dockFocus, setDockFocus] = useState(0)
  const [chats, setChats] = useState<ChatInfo[]>([])
  const [chat, setChat] = useState<ChatInfo>()
  const [mode, setMode] = useState<ChatMode>('chat')
  const [pending, setPending] = useState<Attachment[]>([])
  const [seed, setSeed] = useState<{ n: number; text: string }>({ n: 0, text: '' })
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([])
  const [omniFocus, setOmniFocus] = useState<FocusSignal>({ n: 0, ask: false })
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [lens, setLens] = useState<string | null>(null)
  const [still, setStill] = useState<string | null>(null)
  const [pwOffer, setPwOffer] = useState<PasswordOffer | null>(null)
  const [permAsk, setPermAsk] = useState<PermissionAsk | null>(null)
  const [googleBlocked, setGoogleBlocked] = useState(false)
  const [shieldsOpen, setShieldsOpen] = useState(false)
  const [readerTab, setReaderTab] = useState<number | null>(null)
  const [downloading, setDownloading] = useState<{ active: number; pct: number; recent: boolean }>({ active: 0, pct: 0, recent: false })
  const [renaming, setRenaming] = useState<string | null>(null)
  const [hoverCard, setHoverCard] = useState(false)
  const [omniOpen, setOmniOpen] = useState(false)
  const [groupPanel, setGroupPanel] = useState<string | null>(null)
  const [bookmarkPanel, setBookmarkPanel] = useState<string | null>(null)
  // The interactive tutorial: its throwaway virtual browser, and counters it watches.
  const [tour, setTour] = useState<{ space: string; chats: string[] } | null>(null)
  const [answers, setAnswers] = useState(0)
  const [lensOpened, setLensOpened] = useState(0)
  const content = useRef<HTMLElement>(null)
  const pageArea = useRef<HTMLDivElement>(null)
  const paneBodies = useRef<(HTMLDivElement | null)[]>([null, null])
  const devtoolsBody = useRef<HTMLDivElement>(null)
  const chatRef = useRef<string>('')

  const loadChat = useCallback(async () => {
    const cur = await prism.dock.current()
    chatRef.current = cur.chat?.id ?? ''
    setChat(cur.chat)
    setMode(cur.mode)
    setDockMessages((cur.messages as DockMessage[]) ?? [])
    setChats(await prism.dock.chats())
  }, [])

  const openDock = useCallback(() => {
    setDockOpen(true)
    setDockCollapsed(false)
    setDockFocus((n) => n + 1)
  }, [])

  // Initial state and live updates from the main process.
  useEffect(() => {
    void prism.tabs.state().then(setTabs)
    void prism.config.get().then((c) => {
      setConfig(c)
      if (c.layout.dockOpenOnStart) setDockOpen(true)
    })
    void prism.approvals.list().then(setApprovals)
    void prism.dock.status().then(setDockStatus)
    void loadChat()
    const offs = [
      prism.tabs.onChange(setTabs),
      prism.config.onChange(setConfig),
      prism.approvals.onChange(setApprovals),
      prism.onShortcut((s) => {
        if (s === 'toggle-dock') {
          setDockCollapsed(false)
          setDockOpen((open) => !open)
          setDockFocus((n) => n + 1)
        } else if (s === 'command-palette') setPaletteOpen(true)
        else if (s === 'lens') void startLens()
        else if (s === 'reader') setReaderTab((r) => (r === null ? -1 : null))
        else if (s === 'toggle-bookmarks') {
          void prism.config.get().then((c) => prism.config.updateLayout({ bookmarksBar: c.layout.bookmarksBar === 'always' ? 'newtab' : 'always' }))
        } else setOmniFocus((f) => ({ n: f.n + 1, ask: s === 'ask-claude' }))
      }),
      prism.passwords.onOffer(setPwOffer),
      prism.alerts.onAlert((a) => toast(`${a.title}: ${a.body}`)),
      // Step workflows started from the search bar report into the answer panel.
      prism.flows.onRun((r) => {
        updateRun(r.id, (cur) => ({
                ...cur,
                tools: r.steps.map((s) => ({ name: s.label, detail: s.detail ?? '' })),
                text: r.status === 'done' ? (r.output ?? '') : '',
                running: r.status === 'running',
                error: r.error,
                stats: r.finished ? { seconds: (r.finished - r.started) / 1000, costUsd: r.costUsd || undefined } : undefined
              }))
      }),
      prism.tabs.onRenameGroup(setRenaming),
      prism.tabs.onGroupPanel(setGroupPanel),
      prism.bookmarks.onPanel(setBookmarkPanel),
      prism.onResetAsk(() => void prism.resetEverything()),
      prism.tutorial.onOpen(() => window.dispatchEvent(new Event('prism-tutorial'))),
      (() => {
        const h = (): void => {
          void Promise.all([prism.tutorial.start(), prism.dock.chats()]).then(([space, list]) => setTour({ space, chats: list.map((c) => c.id) }))
        }
        window.addEventListener('prism-tutorial', h)
        return () => window.removeEventListener('prism-tutorial', h)
      })(),
      (() => {
        const h = (): void => openDock()
        window.addEventListener('prism-open-dock', h)
        return () => window.removeEventListener('prism-open-dock', h)
      })(),
      (() => {
        const h = (): void => setPaletteOpen(true)
        window.addEventListener('prism-palette', h)
        return () => window.removeEventListener('prism-palette', h)
      })(),
      (() => {
        // The search bar's suggestion list overlays the page, like other popups.
        const h = (e: Event): void => setOmniOpen((e as CustomEvent<boolean>).detail)
        window.addEventListener('prism-omni-suggest', h)
        return () => window.removeEventListener('prism-omni-suggest', h)
      })(),
      (() => {
        const h = (e: Event): void => setGroupPanel((e as CustomEvent<string>).detail)
        window.addEventListener('prism-group-panel', h)
        return () => window.removeEventListener('prism-group-panel', h)
      })(),
      (() => {
        const h = (e: Event): void => setRenaming((e as CustomEvent<string>).detail)
        window.addEventListener('prism-rename-group', h)
        return () => window.removeEventListener('prism-rename-group', h)
      })(),
      (() => {
        const h = (e: Event): void => setHoverCard((e as CustomEvent<boolean>).detail)
        window.addEventListener('prism-hovercard', h)
        return () => window.removeEventListener('prism-hovercard', h)
      })(),
      prism.downloads.onChange((list) => {
        const live = list.filter((d) => d.state === 'progressing')
        const got = live.reduce((n, d) => n + d.received, 0)
        const total = live.reduce((n, d) => n + (d.total || 0), 0)
        setDownloading({ active: live.length, pct: total ? got / total : 0, recent: list.some((d) => Date.now() - d.started < 30 * 60_000) })
        const done = list[0]
        if (done?.report?.verdict === 'danger') toast(`${done.name} looks dangerous, so Prism won't open it.`)
      }),
      prism.permissions.onAsk(setPermAsk),
      prism.google.onBlocked(() => setGoogleBlocked(true)),
      prism.onLensImage(async (url) => {
        try {
          const a = await prism.dock.attachUrl(url)
          setPending((p) => [...p, a])
          openDock()
        } catch {
          /* the image couldn't be fetched; nothing to attach */
        }
      }),
      prism.claude.onRun((e) => {
        if (e.kind === 'start') {
          if (e.channel !== 'answer') return
          startRun({ id: e.runId, title: e.title, text: '', tools: [], ui: [], running: true, started: Date.now() })
          return
        }
        updateRun(e.runId, (r) => {
          if (e.kind === 'text') return { ...r, text: r.text + e.text }
          if (e.kind === 'tool') return { ...r, tools: [...r.tools, { name: e.name, detail: e.detail }] }
          if (e.kind === 'ui') return { ...r, ui: [...r.ui, e.payload] }
          return { ...r, running: false, error: e.error, stats: e.stats }
        })
      }),
      prism.dock.onEvent((e) => {
        if (e.kind === 'status') {
          setDockStatus({ status: e.status, message: e.message })
          return
        }
        if (e.kind === 'reset') {
          void loadChat()
          return
        }
        setDockMessages((msgs) => {
          const last = msgs[msgs.length - 1]
          const open = last?.role === 'assistant' && !last.done ? last : undefined
          const current: DockMessage = open ?? { role: 'assistant', text: '', tools: [], done: false }
          const rest = open ? msgs.slice(0, -1) : msgs
          let next: DockMessage
          if (e.kind === 'text') next = { ...current, text: current.text + e.text }
          else if (e.kind === 'tool') next = { ...current, tools: [...current.tools, { name: e.name, detail: e.detail }] }
          else if (e.kind === 'ui') next = { ...current, ui: [...(current.ui ?? []), e.payload] }
          else next = { ...current, done: true, error: e.error, stats: e.stats }
          const out = [...rest, next]
          if (e.kind === 'turn-end' && chatRef.current) {
            void prism.dock.saveMessages(chatRef.current, forStorage(out))
            void prism.dock.chats().then(setChats)
          }
          return out
        })
      })
    ]
    return () => offs.forEach((off) => off())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Apply the theme as CSS variables, and enabled modules' CSS.
  useEffect(() => {
    if (!config) return
    const root = document.documentElement
    for (const [k, v] of Object.entries(config.theme.tokens)) root.style.setProperty(`--${k}`, v)
    root.style.setProperty('--dock-width', `${config.layout.dockWidth}px`)
    root.dataset.preset = config.theme.preset
    let style = document.getElementById('module-css')
    if (!style) {
      style = document.createElement('style')
      style.id = 'module-css'
      document.head.appendChild(style)
    }
    style.textContent = config.moduleCss
  }, [config])

  const active = tabs.tabs.find((t) => t.id === tabs.activeId)
  activeRef.current = tabs.activeId
  const run = runs[tabs.activeId]
  const split = tabs.split && (tabs.activeId === tabs.split.left || tabs.activeId === tabs.split.right) ? tabs.split : null
  const paneTabs: TabInfo[] = split
    ? ([tabs.tabs.find((t) => t.id === split.left), tabs.tabs.find((t) => t.id === split.right)].filter(Boolean) as TabInfo[])
    : active
      ? [active]
      : []
  const devtoolsOpen = Boolean(active?.devtools)
  const dtSide = config?.layout.devtools.side ?? 'bottom'

  // Keep website views glued to their panes, and the docked DevTools to its area.
  useLayoutEffect(() => {
    const report = (): void => {
      const rect = (el: Element | null | undefined) => {
        const r = el?.getBoundingClientRect()
        return r ? { x: r.left, y: r.top, width: r.width, height: r.height } : { x: 0, y: 0, width: 0, height: 0 }
      }
      const layout: ViewLayout = { main: rect(paneBodies.current[0]) }
      if (split) layout.panes = [rect(paneBodies.current[0]), rect(paneBodies.current[1])]
      if (devtoolsOpen) layout.devtools = rect(devtoolsBody.current)
      prism.view.setLayout(layout)
    }
    report()
    const ro = new ResizeObserver(report)
    for (const el of [content.current, pageArea.current, ...paneBodies.current, devtoolsBody.current]) if (el) ro.observe(el)
    window.addEventListener('resize', report)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', report)
    }
  }, [config === undefined, split?.left, split?.right, split?.ratio, devtoolsOpen, dtSide, tabs.activeId, config?.layout.bookmarksBar, run !== undefined, dockOpen, dockCollapsed, pwOffer !== null, permAsk !== null, googleBlocked, Boolean(active?.claude), tour !== null])

  const overlay = paletteOpen || approvals.length > 0 || lens !== null || shieldsOpen || hoverCard || omniOpen || groupPanel !== null || bookmarkPanel !== null
  // Alt+R asks for reading mode on whatever tab is active; -1 means "the active one".
  const readerFor = readerTab === -1 ? (active?.readable ? active.id : null) : readerTab
  useEffect(() => setLens(null), [tabs.activeId])
  useEffect(() => {
    if (readerTab !== null && readerTab !== -1 && readerTab !== tabs.activeId) setReaderTab(null)
  }, [tabs.activeId])

  // Website views draw above the shell, so while an overlay is up the live page is swapped for a
  // still of itself: the overlay sits on the page the user was looking at, not on a blank area.
  useEffect(() => {
    let cancelled = false
    if (overlay) {
      const capture = lens ? Promise.resolve(null) : active && !active.internal ? prism.view.snapshot() : Promise.resolve(null)
      void capture.then((url) => {
        if (cancelled) return
        setStill(url)
        prism.view.setSuppressed(true)
      })
    } else {
      prism.view.setSuppressed(false)
      setStill(null)
    }
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlay])

  async function startLens(): Promise<void> {
    const el = paneBodies.current[0] && split ? (tabs.activeId === split.right ? paneBodies.current[1] : paneBodies.current[0]) : paneBodies.current[0]
    const r = (el ?? content.current)?.getBoundingClientRect()
    if (!r) return
    const shot = await prism.view.capture({ x: r.left, y: r.top, width: r.width, height: r.height })
    if (shot) {
      setLens(shot)
      setLensOpened((n) => n + 1)
    }
  }

  const go = useCallback(
    (url: string, newTab = false) => {
      if (newTab || !tabs.activeId) void prism.tabs.create(url)
      else void prism.tabs.navigate(tabs.activeId, url)
    },
    [tabs.activeId]
  )

  const onAction = useCallback(
    (action: OmniboxAction, raw: string) => {
      switch (action.kind) {
        case 'navigate':
        case 'search':
          go(action.url)
          break
        case 'ask':
          void prism.claude.ask(action.prompt)
          break
        case 'workflow':
          if (config?.flows.some((f) => f.name === action.name) && !config.workflows.some((w) => w.name === action.name)) {
            void prism.flows.start(action.name, action.input).then((r) => {
              startRun({ id: r.id, title: raw, text: '', tools: [], ui: [], running: true, started: Date.now() })
            })
          } else if (config?.workflows.some((w) => w.name === action.name)) {
            prism.claude.runWorkflow(action.name, action.input).catch((err: Error) =>
              startRun({ id: 'error', title: raw, text: '', tools: [], ui: [], running: false, error: err.message, started: Date.now() })
            )
          } else go(searchUrl(raw, config?.settings.search.engine))
          break
      }
    },
    [go, config]
  )

  const sendToDock = (text: string, attachments: Attachment[] = pending): void => {
    const msg: DockMessage = { role: 'user', text, tools: [], done: true, attachments: attachments.length ? attachments : undefined }
    // Show Claude working right away, before the first word or tool arrives.
    const reply: DockMessage = { role: 'assistant', text: '', tools: [], done: false, started: Date.now() }
    setDockMessages((m) => {
      const out = [...m.filter((x) => x.done || x.text || x.tools.length), msg, reply]
      if (chatRef.current) void prism.dock.saveMessages(chatRef.current, forStorage(out))
      return out
    })
    void prism.dock.send(text, attachments.map((a) => a.id)).then(() => prism.dock.chats().then(setChats))
    setPending([])
  }

  const ask = (prompt: string, title?: string): void => void prism.claude.ask(prompt, title)
  const draft = (text: string): void => {
    setSeed((s) => ({ n: s.n + 1, text }))
    openDock()
  }
  const draftIn = (text: string, learn?: boolean): void => {
    if (learn && mode !== 'learn') {
      setMode('learn')
      void prism.dock.setMode('learn')
    }
    draft(text)
  }

  /**
   * Claude from a Prism app: each tab of an app is its own session with its own chat, filed in a
   * folder named after the app. The first request from that tab makes the chat; later ones reuse it.
   */
  const serviceChats = useRef(new Map<string, string>())
  const inService = async (folder: string, key: string): Promise<void> => {
    const known = serviceChats.current.get(key)
    const list = await prism.dock.chats()
    if (known && list.some((c) => c.id === known)) {
      if (chatRef.current !== known) await prism.dock.openChat(known)
    } else serviceChats.current.set(key, await prism.dock.newChat('chat', folder))
    await loadChat()
  }
  const forService = (folder: string, tab: TabInfo) => {
    const key = `${tab.id}:${tab.url.split(/[?#]/)[0]}`
    return {
      draft: (text: string): void => void inService(folder, key).then(() => draft(text)),
      send: (text: string): void => void inService(folder, key).then(() => dockSend(text))
    }
  }

  /** Contextual Claude actions in Prism's apps hand bigger requests to the dock. */
  const dockSend = (text: string): void => {
    openDock()
    sendToDock(text, [])
  }

  if (!config) return <div className="boot" />

  /** The Claude conversation: beside the page as the dock, or inside Prism Dashboard. */
  const dockView = (extra: { embedded?: boolean } = {}) => (
    <Dock
      permissionMode={config.settings.ai.permissionMode === 'auto' ? 'auto' : 'manual'}
      onPermissionMode={(permissionMode) => void prism.config.updateSettings({ ai: { ...config.settings.ai, permissionMode } })}
      messages={dockMessages}
      status={dockStatus.status}
      statusMessage={dockStatus.message}
      activeTab={active}
      width={config.layout.dockWidth}
      focusSignal={dockFocus}
      seed={seed}
      onSeedUsed={() => setSeed((s) => ({ n: s.n, text: '' }))}
      chats={chats}
      chat={chats.find((c) => c.id === chat?.id) ?? chat}
      mode={mode}
      pending={pending}
      onPending={setPending}
      onSend={(text, atts) => sendToDock(text, atts)}
      onMode={(m) => {
        setMode(m)
        void prism.dock.setMode(m)
      }}
      onLens={() => void startLens()}
      onClose={() => setDockOpen(false)}
      onCollapse={() => setDockCollapsed(true)}
      onResize={(w) => void prism.config.updateLayout({ dockWidth: Math.round(w) })}
      {...extra}
    />
  )

  const renderPage = (tab: TabInfo) => {
    if (!tab.internal) return null
    const { page, arg, params } = internalRoute(tab.url)
    switch (page) {
      case 'home':
        return <Home config={config} onAction={onAction} onAsk={ask} onDraft={draft} />
      case 'settings':
        return <SettingsPage config={config} section={arg} go={go} />
      case 'history':
        return <HistoryPage config={config} go={go} />
      case 'passwords':
        return <PasswordManager config={config} tab={arg} go={go} />
      case 'spaces':
        return <SpacesPage config={config} />
      case 'welcome':
        return <Welcome config={config} />
      case 'workflows':
      case 'hub':
        return <Hub config={config} tab={page === 'hub' ? arg : 'workflows'} go={go} onDraft={draftIn} chat={dockView({ embedded: true })} onAsk={forService('Prism Dashboard', tab).send} />
      case 'security':
        return <SecurityPage config={config} tab={arg} go={go} />
      case 'downloads':
        return <DownloadsPage config={config} />
      case 'safety':
        return <div className="page"><SafetyCheck sandbox={config.sandbox} /></div>
      case 'warning':
        return <WarningPage url={params.get('url') ?? ''} go={go} canBack={Boolean(tab.canGoBack)} />
      case 'store':
        return <StorePage config={config} onAsk={ask} />
      case 'files':
      case 'briefcase':
        return arg.startsWith('file/') ? <BriefcaseFile id={arg.slice(5)} go={go} /> : <Briefcase config={config} go={go} kind={BRIEFCASE_VIEWS[arg]} />
      case 'slides':
        return <Presentation key={arg} id={arg} go={go} onDock={forService('Slides', tab).draft} onAsk={forService('Slides', tab).send} />
      case 'pdf':
        return <PdfViewer key={params.get('src') ?? ''} tabId={tab.id} src={params.get('src') ?? ''} onDock={forService('PDF', tab).draft} onAsk={forService('PDF', tab).send} />
      case 'calendar':
        return <CalendarPage go={go} params={params} onDock={forService('Calendar', tab).draft} onAsk={forService('Calendar', tab).send} />
      case 'smartbox':
        return <SmartBox config={config} go={go} onAsk={forService('SmartBox', tab).send} onDock={forService('SmartBox', tab).draft} params={params} />
      case 'runnit':
        return <Runnit id={arg || undefined} startNew={params.get('new') === '1'} go={go} onDock={forService('Runnit', tab).draft} onAsk={forService('Runnit', tab).send} completions={config.settings.runnit?.inlineCompletions !== false} />
      case 'sheet':
        return <SheetEditor key={arg} id={arg} onDock={forService('Sheets', tab).draft} onAsk={forService('Sheets', tab).send} />
      case 'doc':
        return <DocEditor key={arg} id={arg} onDock={forService('Docs', tab).draft} onAsk={forService('Docs', tab).send} />
      case 'search':
        return <SearchPage query={params.get('q') ?? ''} kind={(params.get('t') as SearchKind) || 'all'} config={config} go={go} onAsk={ask} />
      default:
        return null
    }
  }

  const vertical = config.layout.tabs === 'side'
  const bar = config.layout.bookmarksBar
  const showBookmarks = bar === 'always' || (bar === 'newtab' && active?.url === 'prism://home')
  const searchQuery = active?.url.startsWith('prism://search') ? (internalRoute(active.url).params.get('q') ?? '') : ''
  const addressShown = active && !active.internal ? active.url : searchQuery
  const bookmarkable = active && (!active.internal || /^prism:\/\/(sheet|doc|search)/.test(active.url))
  const initial = (config.profile.nickname || config.profile.firstName || '').slice(0, 1).toUpperCase()

  const startSplitDrag = (e: React.MouseEvent): void => {
    e.preventDefault()
    const area = pageArea.current?.getBoundingClientRect()
    if (!area) return
    const move = (ev: MouseEvent): void => void prism.tabs.setSplitRatio((ev.clientX - area.left) / area.width)
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  const startDevtoolsDrag = (e: React.MouseEvent): void => {
    e.preventDefault()
    const box = content.current?.getBoundingClientRect()
    if (!box) return
    let size = config.layout.devtools.size
    const move = (ev: MouseEvent): void => {
      size = Math.round(dtSide === 'bottom' ? Math.min(box.height - 120, Math.max(140, box.bottom - ev.clientY)) : Math.min(box.width - 240, Math.max(260, box.right - ev.clientX)))
      document.documentElement.style.setProperty('--devtools-size', `${size}px`)
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      void prism.config.updateLayout({ devtools: { ...config.layout.devtools, size } })
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  return (
    <div className="app" style={{ ['--devtools-size' as string]: `${config.layout.devtools.size}px` }}>
      {vertical ? (
        <div className="tabstrip side-mode">
          <div className="brand" aria-hidden="true">
            <PrismLogo size={18} />
          </div>
          <span className="side-mode-title">{active?.title ?? 'Prism'}</span>
        </div>
      ) : (
        <TabStrip state={tabs} spaces={config.spaces} renaming={renaming} onRenamed={() => setRenaming(null)} />
      )}
      <nav className="toolbar" aria-label="Browser controls">
        <Tip label="Back" shortcut="Alt+←" placement="right">
          <button className="icon-button round" aria-label="Back" disabled={!active?.canGoBack} onClick={() => void prism.tabs.back()}>
            <BackIcon />
          </button>
        </Tip>
        <Tip label="Forward" shortcut="Alt+→" placement="right">
          <button className="icon-button round" aria-label="Forward" disabled={!active?.canGoForward} onClick={() => void prism.tabs.forward()}>
            <ForwardIcon />
          </button>
        </Tip>
        <Tip label={active?.loading ? 'Stop loading' : 'Reload'} shortcut={active?.loading ? undefined : 'F5'} placement="right">
          <button
            className="icon-button round"
            aria-label={active?.loading ? 'Stop loading' : 'Reload'}
            disabled={!active || active.internal}
            onClick={() => void (active?.loading ? prism.tabs.stop() : prism.tabs.reload())}
          >
            {active?.loading ? <CloseIcon size={16} /> : <ReloadIcon />}
          </button>
        </Tip>
        <Omnibar
          variant="bar"
          currentUrl={addressShown}
          workflows={allWorkflows(config)}
          focusSignal={omniFocus}
          suggest={{ config }}
          onAction={onAction}
          options={{ engine: config.settings.search.engine, shortcuts: config.searchShortcuts }}
          star={bookmarkable ? { on: config.bookmarks.some((b) => b.url === active!.url), toggle: () => void prism.bookmarks.toggle() } : undefined}
        />
        {active?.readable && !active.internal && (
          <Tip label={readerFor === active.id ? 'Close reading mode' : 'Reading mode'} shortcut="Alt+R" placement="left">
            <button className={`icon-button round${readerFor === active.id ? ' on' : ''}`} aria-label="Reading mode" aria-pressed={readerFor === active.id} onClick={() => setReaderTab(readerFor === active.id ? null : active.id)}>
              <BookIcon size={18} />
            </button>
          </Tip>
        )}
        {active && !active.internal && /^https?:/.test(active.url) && (
          <Tip label={config.settings.shields.adblock ? `${active.blocked ?? 0} ads and trackers blocked` : 'Site protection'} placement="left">
            <button className={`icon-button round shields-button${shieldsOpen ? ' on' : ''}`} aria-label="Site protection" aria-haspopup="dialog" onClick={() => setShieldsOpen((o) => !o)}>
              <ShieldBarIcon />
              {config.settings.shields.adblock && (active.blocked ?? 0) > 0 && <span className="shield-count">{(active.blocked ?? 0) > 99 ? '99+' : active.blocked}</span>}
            </button>
          </Tip>
        )}
        {(downloading.active > 0 || downloading.recent) && (
          <Tip label={downloading.active ? `Downloading ${downloading.active} file${downloading.active > 1 ? 's' : ''}` : 'Downloads'} shortcut="Ctrl+J" placement="left">
            <button className="icon-button round download-button" aria-label="Downloads" onClick={() => go('prism://downloads', true)}>
              {downloading.active > 0 && (
                <svg className="download-ring" viewBox="0 0 36 36" aria-hidden="true">
                  <circle cx="18" cy="18" r="16" strokeDasharray={`${downloading.pct * 100.5} 100.5`} />
                </svg>
              )}
              <DownloadIcon size={17} />
            </button>
          </Tip>
        )}
        <Tip label="Ask about part of the screen" shortcut="Ctrl+Shift+Space" placement="left">
          <button className="icon-button round" aria-label="Ask about part of the screen" onClick={() => void startLens()}>
            <LensIcon size={18} />
          </button>
        </Tip>
        <Tip label="Prism Dashboard" placement="left">
          <button className={`icon-button round${active?.url.startsWith('prism://hub') ? ' on' : ''}`} aria-label="Prism Dashboard" onClick={() => go('prism://hub')}>
            <HomeIcon size={18} />
          </button>
        </Tip>
        <Tip label={dockOpen ? 'Close Claude' : 'Open Claude'} shortcut="Ctrl+Space" placement="left">
          <button
            className={`icon-button round claude-button${dockOpen ? ' on' : ''}`}
            aria-label="Claude dock"
            aria-pressed={dockOpen}
            onClick={() => {
              if (dockOpen && dockCollapsed) setDockCollapsed(false)
              else setDockOpen((o) => !o)
              setDockFocus((n) => n + 1)
            }}
          >
            <SparkIcon size={18} />
          </button>
        </Tip>
        <span className="toolbar-sep" />
        <Tip label={initial ? 'You' : 'Set up your profile'} placement="left">
          <button className={`avatar-button${initial ? '' : ' blank'}`} aria-label="Your profile" onClick={() => go('prism://settings/you')}>
            {initial || <UserIcon size={16} />}
          </button>
        </Tip>
        <Tip label="Customize and control Prism" placement="left">
          <button
            className="icon-button round"
            aria-label="Menu"
            aria-haspopup="menu"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              void prism.appMenu(r.right - 4, r.bottom + 2)
            }}
          >
            <DotsIcon />
          </button>
        </Tip>
      </nav>
      {showBookmarks && <BookmarkBar bookmarks={config.bookmarks} onOpen={(url, newTab) => go(url, newTab)} lead={<GroupChips state={tabs} />} />}
      {tour && (
        <Tutorial
          signals={{
            url: active?.url ?? '',
            readable: Boolean(active?.readable && !active.internal),
            answers,
            dockOpen,
            dockSent: dockMessages.filter((m) => m.role === 'user').length,
            readerOpen: readerFor !== null,
            lensOpened,
            tabCount: tabs.tabs.length,
            groups: tabs.groups?.length ?? 0
          }}
          onExit={() => {
            const t = tour
            setTour(null)
            setReaderTab(null)
            void prism.tutorial.end(t.space)
            // Chats started during the tutorial go too.
            void prism.dock.chats().then((list) => list.filter((c) => !t.chats.includes(c.id)).forEach((c) => void prism.dock.deleteChat(c.id)))
          }}
        />
      )}
      {active?.claude && (
        <div className="infobar claude-bar" role="status">
          <span className="infobar-icon claude-pulse">
            <SparkIcon size={16} />
          </span>
          <span className="infobar-text">
            <strong>Claude is using this tab.</strong> You'll see a ring where it clicks. You can keep browsing other tabs; it keeps working here.
          </span>
          <button className="ghost small" onClick={() => void prism.tabs.setControl(active.id, false)}>
            Take back control
          </button>
        </div>
      )}
      {permAsk && (
        <div className="infobar" role="dialog" aria-label="Site permission">
          <span className="infobar-icon">
            <ShieldBarIcon />
          </span>
          <span className="infobar-text">
            <strong>{permAsk.origin.replace(/^https?:\/\/(www\.)?/, '')}</strong> wants to {permAsk.what}
          </span>
          <button
            className="ghost small"
            onClick={() => {
              void prism.permissions.answer(permAsk.id, false)
              setPermAsk(null)
            }}
          >
            Block
          </button>
          <button
            className="primary small"
            onClick={() => {
              void prism.permissions.answer(permAsk.id, true)
              setPermAsk(null)
            }}
          >
            Allow
          </button>
        </div>
      )}
      {googleBlocked && (
        <div className="infobar" role="status">
          <span className="infobar-icon">
            <ShieldBarIcon />
          </span>
          <span className="infobar-text">
            <strong>Google refused to sign you in here.</strong>
            <span className="muted">
              {config.settings.google.signInCompat !== false
                ? ' Google spotted Prism anyway. Open this page in your usual browser instead.'
                : ' Turn on “Sign in to Google in Prism tabs” in Settings → Google account, or open this page in your usual browser.'}
            </span>
          </span>
          <button
            className="ghost small"
            onClick={() => {
              setGoogleBlocked(false)
              void prism.google.openBlocked()
            }}
          >
            Open in your browser
          </button>
          <button
            className="primary small"
            onClick={() => {
              setGoogleBlocked(false)
              go('prism://settings/google')
            }}
          >
            Google settings
          </button>
          <button className="icon-button small-icon" aria-label="Dismiss" onClick={() => setGoogleBlocked(false)}>
            <CloseIcon size={13} />
          </button>
        </div>
      )}
      {pwOffer && (
        <div className="infobar" role="dialog" aria-label={pwOffer.update ? 'Update password' : 'Save password'}>
          <span className="infobar-icon">
            <KeyIcon size={16} />
          </span>
          <span className="infobar-text">
            <strong>{pwOffer.update ? 'Update the saved password' : 'Save password'}</strong> for {pwOffer.origin.replace(/^https?:\/\/(www\.)?/, '')}
            {pwOffer.username && <span className="muted"> · {pwOffer.username}</span>}
            <span className="muted"> · encrypted on this computer, never shared with Claude</span>
          </span>
          <button
            className="primary small"
            onClick={() => {
              void prism.passwords.respond(pwOffer.id, 'save')
              setPwOffer(null)
            }}
          >
            {pwOffer.update ? 'Update' : 'Save'}
          </button>
          {!pwOffer.update && (
            <button
              className="ghost small"
              onClick={() => {
                void prism.passwords.respond(pwOffer.id, 'never')
                setPwOffer(null)
              }}
            >
              Never for this site
            </button>
          )}
          <button
            className="icon-button small-icon"
            aria-label="Not now"
            onClick={() => {
              void prism.passwords.respond(pwOffer.id, 'dismiss')
              setPwOffer(null)
            }}
          >
            <CloseIcon size={13} />
          </button>
        </div>
      )}
      <div className={`body dock-${config.layout.dockSide}${vertical ? ' with-side-tabs' : ''}`}>
        {vertical && <TabStrip state={tabs} spaces={config.spaces} vertical renaming={renaming} onRenamed={() => setRenaming(null)} />}
        <div className="main-col">
          {run && (
            <AnswerPanel
              run={run}
              onDock={(prompt) => {
                openDock()
                sendToDock(prompt, [])
              }}
              onClose={() =>
                setRuns((all) => {
                  const next = { ...all }
                  delete next[tabs.activeId]
                  return next
                })
              }
            />
          )}
          <main className={`content devtools-${devtoolsOpen ? dtSide : 'off'}`} ref={content}>
            <div className={`page-area${split ? ' split' : ''}`} ref={pageArea} style={split ? { gridTemplateColumns: `${split.ratio}fr 6px ${1 - split.ratio}fr` } : undefined}>
              {paneTabs.map((tab, i) => (
                <div key={i === 0 ? 'left' : 'right'} className={`pane${split && tab.id === tabs.activeId ? ' focused' : ''}`} style={split ? { gridColumn: i === 0 ? 1 : 3 } : undefined}>
                  {split && (
                    <div className="pane-head" onMouseDown={() => tab.id !== tabs.activeId && void prism.tabs.activate(tab.id)}>
                      <span className="pane-icon">
                        <TabIcon tab={tab} size={14} />
                      </span>
                      <span className="pane-title">{tab.title}</span>
                      {i === 0 && (
                        <Tip label="Swap sides" placement="bottom">
                          <button className="icon-button small-icon" aria-label="Swap sides" onClick={() => void prism.tabs.swap()}>
                            <SwapIcon size={14} />
                          </button>
                        </Tip>
                      )}
                      <Tip label="Close this side" placement="bottom">
                        <button className="icon-button small-icon" aria-label={`Close ${tab.title}`} onClick={() => void prism.tabs.close(tab.id)}>
                          <CloseIcon size={13} />
                        </button>
                      </Tip>
                      {i === 1 && (
                        <button className="ghost small exit-split" onClick={() => void prism.tabs.unsplit()}>
                          Exit split
                        </button>
                      )}
                    </div>
                  )}
                  <div className="pane-body" ref={(el) => {
                      paneBodies.current[i] = el
                    }}>
                    <PageErrorBoundary resetKey={tab.url}>{renderPage(tab)}</PageErrorBoundary>
                    {readerFor === tab.id && tab.id === tabs.activeId && (
                      <ReaderView tabId={tab.id} onClose={() => setReaderTab(null)} onAsk={(t) => { setReaderTab(null); draft(t) }} />
                    )}
                    {overlay && still && tab.id === tabs.activeId && !isInternalUrl(tab.url) && <img className="page-still" src={still} alt="" />}
                  </div>
                </div>
              ))}
              {split && <div className="split-divider" style={{ gridColumn: 2 }} onMouseDown={startSplitDrag} role="separator" aria-label="Resize split" />}
            </div>
            {devtoolsOpen && (
              <div className="devtools-dock">
                <div className="devtools-resize" onMouseDown={startDevtoolsDrag} />
                <div className="devtools-head">
                  <CodeIcon size={14} />
                  <span>Developer tools · {active?.title}</span>
                  <span className="spacer" />
                  <button
                    className="ghost small"
                    onClick={() => void prism.config.updateLayout({ devtools: { ...config.layout.devtools, side: dtSide === 'bottom' ? 'right' : 'bottom' } })}
                  >
                    Dock {dtSide === 'bottom' ? 'right' : 'below'}
                  </button>
                  <Tip label="Close developer tools" shortcut="F12" placement="left">
                    <button className="icon-button small-icon" aria-label="Close developer tools" onClick={() => void prism.tabs.toggleDevtools()}>
                      <CloseIcon size={13} />
                    </button>
                  </Tip>
                </div>
                <div className="devtools-body" ref={devtoolsBody} />
              </div>
            )}
            {shieldsOpen && active && <ShieldsPanel tab={active} config={config} onClose={() => setShieldsOpen(false)} go={go} />}
            {approvals.length > 0 && <ApprovalModal request={approvals[0]} queued={approvals.length - 1} />}
            {lens && (
              <Lens
                shot={lens}
                onClose={() => setLens(null)}
                onAsk={async (image, question) => {
                  setLens(null)
                  const a = await prism.dock.attachImage(image, 'Screen selection')
                  openDock()
                  sendToDock(question, [...pending, a])
                }}
              />
            )}
            {paletteOpen && approvals.length === 0 && (
              <CommandPalette
                tabs={tabs}
                config={config}
                onClose={() => setPaletteOpen(false)}
                onAction={onAction}
                onLens={() => {
                  setPaletteOpen(false)
                  setTimeout(() => void startLens(), 120)
                }}
                onToggleDock={() => {
                  setDockOpen((o) => !o)
                  setDockFocus((n) => n + 1)
                }}
              />
            )}
          </main>
        </div>
        {dockOpen && !dockCollapsed && dockView()}
        {dockOpen && dockCollapsed && (
          <aside className="dock-rail" aria-label="Claude dock, collapsed">
            <Tip label="Expand the dock" placement="left">
              <button className="icon-button" aria-label="Expand the Claude dock" onClick={() => setDockCollapsed(false)}>
                <SparkIcon size={18} />
              </button>
            </Tip>
            <span className={`status-dot ${dockStatus.status}`} role="status" aria-label={dockStatus.status === 'busy' ? 'Claude is working' : 'Claude is ready'} />
            {dockStatus.status === 'busy' && <span className="dock-rail-working">Working</span>}
          </aside>
        )}
      </div>
      {groupPanel && tabs.groups?.some((g) => g.id === groupPanel) && (
        <GroupPanel group={tabs.groups.find((g) => g.id === groupPanel)!} onClose={() => setGroupPanel(null)} />
      )}
      {bookmarkPanel && (
        <BookmarkPanel url={bookmarkPanel} bookmarks={config.bookmarks} tab={active?.url === bookmarkPanel ? active : undefined} onClose={() => setBookmarkPanel(null)} />
      )}
      <ToastHost />
    </div>
  )
}

const ShieldBarIcon = () => (
  <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3l7.5 3v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6z" />
  </svg>
)
