import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type {
  AgentActivity,
  PrismAccountState,
  PrismCloudSettings,
  PrismMe,
  PrismPlanInfo,
  PrismUsage,
  ProjectEntry,
  ProjectFile,
  ProjectMeta,
  TerminalShell,
  ChromeProfile,
  DriveFile,
  PasswordHealth,
  PermissionAsk,
  SiteData,
  SitePermission,
  AddressEntry,
  LoginInfo,
  PasswordOffer,
  ApprovalDecision,
  ApprovalRequest,
  Attachment,
  Bookmark,
  ChatInfo,
  ChatMode,
  ClaudeAuth,
  DockEvent,
  DockStatus,
  DocData,
  FileInfo,
  FileKind,
  HistoryEntry,
  Layout,
  LearningPlan,
  PrismConfig,
  Profile,
  PromptEntry,
  Rect,
  RunEvent,
  SearchKind,
  SearchResults,
  Settings,
  SheetData,
  ShoppingFilters,
  Shortcut,
  TabsState,
  ViewLayout,
  AlertEvent,
  DownloadItem,
  FileReport,
  FileView,
  FlowDef,
  FlowRun,
  ReaderArticle,
  SiteReport,
  Space,
  Tracker,
  UpdateState,
  PresentationData,
  ProjectData,
  RunnitLanguage,
  SmartboxState,
  SmartboxSettings,
  MailBody,
  MailMessage,
  MailAddress,
  MailLevel,
  MailTask,
  CalEvent,
  CalSuggestion,
  CalendarState
} from '@shared/types'

const on =
  <T>(channel: string) =>
  (cb: (value: T) => void): (() => void) => {
    const handler = (_e: IpcRendererEvent, value: T): void => cb(value)
    ipcRenderer.on(channel, handler)
    return () => ipcRenderer.removeListener(channel, handler)
  }

/** What an account call answers when it fails. */
type AccountFail = { error: string; code: string }

const invoke = <T = void>(channel: string, ...args: unknown[]): Promise<T> =>
  ipcRenderer.invoke(channel, ...args) as Promise<T>

/** Everything the shell UI can ask the main process to do. */
const api = {
  tabs: {
    state: () => invoke<TabsState>('tabs:state'),
    create: (url?: string) => invoke<number>('tabs:create', url),
    close: (id: number) => invoke('tabs:close', id),
    activate: (id: number) => invoke('tabs:activate', id),
    navigate: (id: number, url: string) => invoke('tabs:navigate', id, url),
    back: () => invoke('tabs:back'),
    forward: () => invoke('tabs:forward'),
    reload: () => invoke('tabs:reload'),
    stop: () => invoke('tabs:stop'),
    menu: (id: number) => invoke('tabs:menu', id),
    move: (id: number, index: number) => invoke('tabs:move', id, index),
    split: (id: number) => invoke('tabs:split', id),
    swap: () => invoke('tabs:swap'),
    unsplit: (keep?: number) => invoke('tabs:unsplit', keep),
    setSplitRatio: (ratio: number) => invoke('tabs:split-ratio', ratio),
    toggleDevtools: (id?: number) => invoke('tabs:devtools', id),
    group: (ids: number[], name?: string) => invoke<string>('tabs:group', ids, name),
    addToGroup: (ids: number[], group: string) => invoke('tabs:add-to-group', ids, group),
    ungroup: (ids: number[]) => invoke('tabs:ungroup', ids),
    updateGroup: (id: string, patch: { name?: string; color?: string; collapsed?: boolean }) => invoke('tabs:update-group', id, patch),
    closeGroup: (id: string) => invoke('tabs:close-group', id),
    autoGroup: () => invoke<number>('tabs:auto-group'),
    createIn: (url: string, space?: string) => invoke<number>('tabs:create-in', url, space),
    setControl: (id: number, on: boolean) => invoke('tabs:control', id, on),
    onRenameGroup: on<string>('tabs:rename-group'),
    onGroupPanel: on<string>('tabs:group-panel'),
    savedGroups: () => invoke<{ name: string; color: string; urls: string[]; closed: number }[]>('groups:saved'),
    reopenGroup: (index: number) => invoke('groups:reopen', index),
    forgetGroup: (index: number) => invoke('groups:forget', index),
    onSavedGroups: on<{ name: string; color: string; urls: string[]; closed: number }[]>('groups:saved'),
    onChange: on<TabsState>('tabs:changed')
  },
  view: {
    setLayout: (layout: ViewLayout) => ipcRenderer.send('view:layout', layout),
    setSuppressed: (suppressed: boolean) => ipcRenderer.send('view:suppress', suppressed),
    snapshot: () => invoke<string | null>('view:snapshot'),
    capture: (rect: Rect) => invoke<string | null>('view:capture', rect)
  },
  appMenu: (x: number, y: number) => invoke('app:menu', x, y),
  bookmarks: {
    onPanel: on<string>('bookmarks:panel'),
    toggle: () => invoke('bookmarks:toggle'),
    set: (list: Bookmark[]) => invoke('bookmarks:set', list),
    menu: (id: string) => invoke('bookmarks:menu', id),
    overflow: (ids: string[], x: number, y: number) => invoke('bookmarks:overflow', ids, x, y),
    onRename: on<string>('bookmarks:rename')
  },
  claude: {
    ask: (prompt: string, title?: string) => invoke<string>('claude:ask', prompt, title),
    runWorkflow: (name: string, input: string) => invoke<string>('claude:workflow', name, input),
    cancel: (runId: string) => invoke('claude:cancel', runId),
    authStatus: () => invoke<ClaudeAuth>('claude:auth-status'),
    signIn: () => invoke<boolean>('claude:sign-in'),
    setApiKey: (key: string) => invoke<{ error?: string }>('claude:set-api-key', key),
    clearApiKey: () => invoke('claude:clear-api-key'),
    finishOnboarding: () => invoke('onboarding:done'),
    onRun: on<RunEvent>('run:event')
  },
  dock: {
    send: (text: string, attachments?: string[]) => invoke('dock:send', text, attachments),
    reset: () => invoke('dock:reset'),
    stop: () => invoke('dock:stop'),
    status: () => invoke<{ status: DockStatus; message?: string }>('dock:status'),
    chats: () => invoke<ChatInfo[]>('dock:chats'),
    current: () => invoke<{ chat?: ChatInfo; messages: unknown[]; mode: ChatMode }>('dock:current'),
    openChat: (id: string) => invoke('dock:open-chat', id),
    /** A new chat; `folder` files it under a Prism app (SmartBox, Runnit…). */
    newChat: (mode?: ChatMode, folder?: string) => invoke<string>('dock:new-chat', mode, folder),
    deleteChat: (id: string) => invoke('dock:delete-chat', id),
    setMode: (mode: ChatMode) => invoke('dock:set-mode', mode),
    saveMessages: (id: string, messages: unknown[]) => invoke('dock:save-messages', id, messages),
    pick: (kind: 'files' | 'folder') => invoke<Attachment[]>('dock:pick', kind),
    attachPaths: (files: File[]) => invoke<Attachment[]>('dock:attach-paths', files.map((f) => webUtils.getPathForFile(f)).filter(Boolean)),
    attachImage: (dataUrl: string, name: string) => invoke<Attachment>('dock:attach-image', dataUrl, name),
    attachUrl: (url: string) => invoke<Attachment>('dock:attach-url', url),
    forgetAttachment: (id: string) => invoke('dock:forget-attachment', id),
    onEvent: on<DockEvent>('dock:event')
  },
  files: {
    list: () => invoke<FileInfo[]>('files:list'),
    get: <T extends SheetData | DocData>(kind: 'sheet' | 'doc', id: string) => invoke<T | undefined>('files:get', kind, id),
    save: (kind: 'sheet' | 'doc', id: string, data: SheetData | DocData) => invoke('files:save', kind, id, data),
    create: (kind: 'sheet' | 'doc', title?: string) => invoke<string>('files:create', kind, title),
    remove: (kind: FileKind, id: string) => invoke('files:delete', kind, id),
    exportPdf: (title: string, html: string) => invoke<string | null>('files:export-pdf', title, html),
    saveCsv: (title: string, csv: string) => invoke<string | null>('files:save-csv', title, csv)
  },
  search: {
    query: (q: string, kind: SearchKind, page = 0) => invoke<SearchResults>('search:query', q, kind, page),
    /** Show Google's robot check in this tab; when it's passed, the tab comes back to `back` (a Prism Search page). */
    verify: (verifyUrl: string, back: string) => invoke('search:verify', verifyUrl, back),
    /** Open connections to Google early (when the address bar gets focus). */
    warm: () => invoke('search:warm'),
    rosa: (q: string, message: string, transcript: { role: 'user' | 'rosa'; text: string }[], filters: ShoppingFilters, photos?: string[]) =>
      invoke<string>('search:rosa', q, message, transcript, filters, photos),
    /** Google's AI Overview, which arrives after the results (null when there isn't one). */
    onOverview: on<{ query: string; overview: SearchResults['overview'] | null }>('search:overview')
  },
  /** Claude changed a doc, sheet or presentation: an open editor reloads it. */
  onFileChanged: on<{ kind: 'doc' | 'sheet' | 'slides'; id: string }>('files:changed'),
  omnibox: {
    history: (q: string) => invoke<{ pages: HistoryEntry[]; searches: string[] }>('omnibox:history', q),
    remote: (q: string) => invoke<string[]>('omnibox:remote', q)
  },
  history: {
    removeMany: (items: { time: number; kind: 'visit' | 'prompt' }[]) => invoke('history:remove-many', items),
    clearSince: (since: number) => invoke('history:clear-since', since),
    list: (q?: string) => invoke<{ visits: HistoryEntry[]; prompts: PromptEntry[] }>('history:list', q),
    remove: (time: number, kind: 'visit' | 'prompt') => invoke('history:remove', time, kind),
    clear: () => invoke('history:clear')
  },
  approvals: {
    list: () => invoke<ApprovalRequest[]>('approval:list'),
    respond: (id: string, decision: ApprovalDecision) => invoke('approval:respond', id, decision),
    onChange: on<ApprovalRequest[]>('approval:changed')
  },
  config: {
    get: () => invoke<PrismConfig>('config:get'),
    updateSettings: (patch: Partial<Settings>) => invoke('config:settings', patch),
    updateLayout: (patch: Partial<Layout>) => invoke('config:layout', patch),
    updateProfile: (patch: Partial<Profile>) => invoke('config:profile', patch),
    setPreset: (name: string) => invoke('config:preset', name),
    setCustomColor: (color: string, mode: 'light' | 'dark') => invoke('config:custom-color', color, mode),
    openFolder: () => invoke<string>('config:open-folder'),
    openFile: (file: string) => invoke<string>('config:open-file', file),
    newWorkflow: () => invoke<string>('config:new-workflow'),
    regenerateToken: () => invoke<PrismConfig>('config:regen-token'),
    onChange: on<PrismConfig>('config:changed')
  },
  widgets: {
    fetch: (url: string) => invoke<string>('widgets:fetch', url),
    ask: (prompt: string, maxAge: number) => invoke<string>('widgets:ask', prompt, maxAge),
    fit: (id: string, h: number) => invoke('widgets:fit', id, h),
    runFlow: (name: string, input: string, maxAge: number) => invoke<{ output?: string; error?: string }>('widgets:run-flow', name, input, maxAge),
    add: (name: string) => invoke('widgets:add', name),
    place: (name: string) => invoke('widgets:place', name),
    data: (instance: string) => invoke<unknown>('widgets:data', instance),
    saveData: (instance: string, data: unknown) => invoke('widgets:save-data', instance, data),
    openFolder: (name: string) => invoke<string>('widgets:open-folder', name)
  },
  plans: {
    save: (plan: LearningPlan) => invoke('plans:save', plan),
    remove: (id: string) => invoke('plans:remove', id)
  },
  modules: {
    install: (id: string) => invoke('modules:install', id),
    uninstall: (id: string) => invoke('modules:uninstall', id),
    enable: (id: string, on: boolean) => invoke('modules:enable', id, on)
  },
  /** The Prism account (Prism Cloud). Calls answer { error, code } when something goes wrong. */
  account: {
    state: () => invoke<PrismAccountState>('account:state'),
    onChange: on<PrismAccountState>('account:changed'),
    signUp: (email: string, password: string) => invoke<PrismAccountState | AccountFail>('account:sign-up', email, password),
    signIn: (email: string, password: string) => invoke<PrismAccountState | AccountFail>('account:sign-in', email, password),
    signInWithGoogle: () => invoke<PrismAccountState | AccountFail>('account:google'),
    cancel: () => invoke('account:cancel'),
    resetPassword: (email: string) => invoke<{ ok: true } | AccountFail>('account:reset-password', email),
    sendVerification: () => invoke<{ ok: true } | AccountFail>('account:send-verification'),
    checkVerified: () => invoke<PrismAccountState | AccountFail>('account:check-verified'),
    signOut: () => invoke('account:sign-out'),
    me: () => invoke<PrismMe | AccountFail>('account:me'),
    usage: () => invoke<PrismUsage | AccountFail>('account:usage'),
    plans: () => invoke<{ plans: PrismPlanInfo[] } | AccountFail>('account:plans'),
    /** Opens Stripe Checkout in the user's browser, for Pro (monthly or yearly) or a credit pack. */
    checkout: (what: { kind: 'subscription'; interval: 'month' | 'year' } | { kind: 'credits'; pack: string }) => invoke<{ ok: true } | AccountFail>('account:checkout', what),
    /** Opens Stripe's Customer Portal in the user's browser. */
    portal: () => invoke<{ ok: true } | AccountFail>('account:portal'),
    updateSettings: (patch: Partial<PrismCloudSettings>) => invoke<{ settings: PrismCloudSettings } | AccountFail>('account:update-settings', patch),
    exportData: () => invoke<{ ok: boolean; file?: string } | AccountFail>('account:export'),
    signOutEverywhere: () => invoke<{ ok: true } | AccountFail>('account:sign-out-everywhere'),
    /** Deletes the account after signing in again: with the password, or with Google when it's left out. */
    deleteAccount: (password?: string) => invoke<{ ok: true } | AccountFail>('account:delete', password)
  },
  google: {
    connect: (extras?: boolean | ('sync' | 'gmail' | 'drive')[]) => invoke<{ error?: string; cancelled?: boolean }>('google:connect', extras),
    cancel: () => invoke('google:cancel'),
    /** Saves the OAuth client. The secret goes one way, into encrypted storage; leave it empty to keep the saved one. */
    setClient: (id: string, secret?: string) => invoke<{ error?: string }>('google:set-client', id, secret),
    /** Opens a Google account or Cloud console page in the user's normal browser (sign-in is blocked in Prism tabs). */
    openExternal: (url: string) => invoke('google:open-external', url),
    /** Opens the page a tab couldn't sign in to, in the user's normal browser. */
    openBlocked: () => invoke('google:open-blocked'),
    diagnose: () => invoke<{ step: string; ok: boolean; detail: string }[]>('google:diagnose'),
    webSignIn: () => invoke('google:web-sign-in'),
    onBlocked: on<null>('google:blocked'),
    disconnect: () => invoke('google:disconnect'),
    refresh: () => invoke('google:refresh')
  },
  passwords: {
    list: () => invoke<{ logins: LoginInfo[]; never: string[]; available: boolean; locked: boolean; count?: number }>('passwords:list'),
    reveal: (id: string) => invoke<string | null>('passwords:reveal', id),
    copy: (id: string) => invoke('passwords:copy', id),
    update: (id: string, patch: { username?: string; password?: string }) => invoke('passwords:update', id, patch),
    add: (site: string, username: string, password: string) => invoke<{ error?: string }>('passwords:add', site, username, password),
    remove: (id: string) => invoke('passwords:remove', id),
    allow: (origin: string) => invoke('passwords:allow', origin),
    respond: (id: string, choice: 'save' | 'never' | 'dismiss') => invoke('passwords:respond', id, choice),
    importCsv: () => invoke<{ imported?: number; file?: string; error?: string } | null>('passwords:import-csv'),
    deleteFile: (file: string) => invoke('passwords:delete-file', file),
    health: () => invoke<PasswordHealth & { logins: LoginInfo[] }>('passwords:health'),
    export: () => invoke<{ exported?: number; file?: string; error?: string } | null>('passwords:export'),
    leaked: () => invoke<{ leaked?: string[]; logins?: LoginInfo[]; error?: string }>('passwords:leaked'),
    onOffer: on<PasswordOffer>('passwords:offer')
  },
  vault: {
    status: () => invoke<{ open: boolean; until: number }>('vault:status'),
    unlock: () => invoke<{ ok: boolean; error?: string }>('vault:unlock'),
    lock: () => invoke('vault:lock')
  },
  drive: {
    sync: () => invoke('briefcase:sync-drive'),
    onSynced: on<{ added: number }>('briefcase:synced'),
    list: (q: string, kind?: 'all' | 'doc' | 'sheet' | 'slides' | 'file') => invoke<{ files: DriveFile[]; error?: string }>('drive:list', q, kind),
    import: (id: string, kind: 'doc' | 'sheet', name: string) => invoke<{ error?: string }>('drive:import', id, kind, name)
  },
  chrome: {
    profiles: () => invoke<ChromeProfile[]>('chrome:profiles'),
    import: (dir: string, what: { bookmarks?: boolean; history?: boolean }) =>
      invoke<{ bookmarks?: number; history?: number; error?: string }>('chrome:import', dir, what)
  },
  permissions: {
    list: () => invoke<SitePermission[]>('permissions:list'),
    set: (origin: string, permission: string, decision: 'allow' | 'block' | 'ask') => invoke('permissions:set', origin, permission, decision),
    answer: (id: string, allow: boolean) => invoke('permissions:answer', id, allow),
    onAsk: on<PermissionAsk>('permissions:ask')
  },
  siteData: {
    list: () => invoke<SiteData[]>('sitedata:list'),
    clear: (site: string) => invoke('sitedata:clear', site),
    clearAll: () => invoke('sitedata:clear-all')
  },
  addresses: {
    list: () => invoke<AddressEntry[]>('addresses:list'),
    save: (a: AddressEntry) => invoke<AddressEntry>('addresses:save', a),
    remove: (id: string) => invoke('addresses:remove', id)
  },
  reader: {
    article: (tabId?: number) => invoke<ReaderArticle | null>('reader:article', tabId),
    speak: (action: 'start' | 'pause' | 'resume' | 'stop', rate?: number, tabId?: number) => invoke('reader:speak', action, rate, tabId),
    translate: (tabId?: number) => invoke('reader:translate', tabId)
  },
  site: {
    report: (url: string) => invoke<SiteReport | null>('site:report', url),
    allowAds: (host: string, allow: boolean) => invoke('site:allow-ads', host, allow),
    proceed: (url: string) => invoke('site:proceed', url)
  },
  downloads: {
    list: () => invoke<DownloadItem[]>('downloads:list'),
    cancel: (id: string) => invoke('downloads:cancel', id),
    open: (id: string) => invoke<string | null>('downloads:open', id),
    show: (id: string) => invoke('downloads:show', id),
    remove: (id: string, deleteFile: boolean) => invoke('downloads:remove', id, deleteFile),
    clear: () => invoke('downloads:clear'),
    onChange: on<DownloadItem[]>('downloads:changed')
  },
  safety: {
    pick: () => invoke<string | null>('files:pick-check'),
    check: (file: string) => invoke<FileReport>('files:check', file),
    view: (file: string) => invoke<FileView>('files:view', file),
    sandbox: (file: string) => invoke('files:sandbox', file),
    pathOf: (f: File) => webUtils.getPathForFile(f)
  },
  spaces: {
    create: (name: string, ephemeral: boolean) => invoke<Space>('spaces:create', name, ephemeral),
    update: (id: string, patch: Partial<Omit<Space, 'id'>>) => invoke('spaces:update', id, patch),
    remove: (id: string) => invoke('spaces:remove', id)
  },
  trackers: {
    list: () => invoke<Tracker[]>('trackers:list'),
    add: (t: { name: string; url?: string; query?: string; target?: number; kind?: Tracker['kind']; every?: number }) => invoke<Tracker>('trackers:add', t),
    update: (id: string, patch: Partial<Tracker>) => invoke('trackers:update', id, patch),
    remove: (id: string) => invoke('trackers:remove', id),
    check: (id: string) => invoke<Tracker | undefined>('trackers:check', id),
    onChange: on<Tracker[]>('trackers:changed')
  },
  alerts: {
    list: () => invoke<AlertEvent[]>('alerts:list'),
    clear: () => invoke('alerts:clear'),
    test: (topic: string) => invoke('notify:test', topic),
    onAlert: on<AlertEvent>('alert')
  },
  flows: {
    runs: () => invoke<FlowRun[]>('flows:runs'),
    start: (name: string, input?: string) => invoke<FlowRun>('flows:start', name, input),
    stop: (runId: string) => invoke('flows:stop', runId),
    save: (def: FlowDef) => invoke<FlowDef>('flows:save', def),
    remove: (name: string) => invoke('flows:remove', name),
    onRun: on<FlowRun>('flow:run')
  },
  tools: () => invoke<{ name: string; tier: 'read' | 'navigate' | 'interact'; description: string }[]>('tools:list'),
  skills: {
    toggle: (name: string, on: boolean) => invoke('skills:toggle', name, on),
    save: (name: string, title: string, description: string, body: string) => invoke('skills:save', name, title, description, body),
    body: (name: string) => invoke<string>('skills:body', name),
    /** A /command's Markdown (workflows/<name>.md in the Prism folder). */
    readCommand: (file: string) => invoke<string>('skills:read-command', file),
    saveCommand: (name: string, markdown: string, oldFile?: string) => invoke<{ error?: string } | undefined>('skills:save-command', name, markdown, oldFile)
  },
  sync: {
    status: () => invoke<{ passphrase: boolean; connected: boolean }>('sync:status'),
    setPassphrase: (p: string) => invoke('sync:passphrase', p),
    now: () => invoke<{ pulled: boolean; time: number }>('sync:now')
  },
  updates: {
    status: () => invoke<UpdateState>('update:status'),
    check: () => invoke<UpdateState>('update:check'),
    install: () => invoke('update:install'),
    onChange: on<UpdateState>('update:changed')
  },
  tutorial: {
    start: () => invoke<string>('tutorial:start'),
    end: (spaceId: string) => invoke('tutorial:end', spaceId),
    onOpen: on<null>('tutorial:open')
  },
  resetEverything: () => invoke<boolean>('app:reset'),
  onResetAsk: on<null>('app:reset-ask'),
  pdf: {
    fetch: (src: string) => invoke<Uint8Array>('pdf:fetch', src),
    save: (name: string, bytes: Uint8Array) => invoke<string | null>('pdf:save', name, bytes),
    openFile: () => invoke<string | null>('pdf:open-file'),
    /** Tell Claude what this viewer has open (text and fillable spots); null when it closes. */
    register: (tabId: number, info: unknown) => invoke('pdf:register', tabId, info),
    /** Claude filled spots (fill_pdf). */
    onFill: on<{ tabId: number; values: { id: string; value: string | boolean }[] }>('pdf:fill')
  },
  calendar: {
    state: () => invoke<CalendarState>('calendar:state'),
    list: (from: number, to: number) => invoke<CalEvent[] | { error: string }>('calendar:list', from, to),
    add: (ev: Omit<CalEvent, 'id' | 'source'>) => invoke<CalEvent | { error: string }>('calendar:add', ev),
    update: (id: string, patch: Partial<CalEvent>) => invoke<CalEvent | { error: string }>('calendar:update', id, patch),
    remove: (id: string) => invoke<void | { error: string }>('calendar:remove', id),
    connect: () => invoke<void | { error: string }>('calendar:connect'),
    accept: (id: string, patch?: Partial<CalEvent>) => invoke<CalEvent | { error: string }>('calendar:accept', id, patch),
    dismiss: (id: string) => invoke('calendar:dismiss', id),
    fromEmail: (mailId: string) => invoke<CalSuggestion | null | { error: string }>('calendar:from-email', mailId),
    onChange: on<CalendarState>('calendar:changed')
  },
  smartbox: {
    state: () => invoke<SmartboxState>('smartbox:state'),
    openGmail: (url?: string) => invoke('smartbox:open-gmail', url),
    viewing: (id: string | null) => invoke('smartbox:viewing', id),
    presets: () => invoke<{ id: string; label: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number; help: string }[]>('smartbox:presets'),
    connectGmail: () => invoke<void | { error: string }>('smartbox:connect-gmail'),
    connectImap: (s: { name?: string; address: string; user: string; pass: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number }) =>
      invoke<void | { error: string }>('smartbox:connect-imap', s),
    disconnect: () => invoke('smartbox:disconnect'),
    sync: () => invoke('smartbox:sync'),
    body: (id: string) => invoke<MailBody | { error: string }>('smartbox:body', id),
    change: (id: string, c: { read?: boolean; starred?: boolean; archive?: boolean; trash?: boolean; spam?: boolean; inbox?: boolean }) => invoke<void | { error: string }>('smartbox:change', id, c),
    search: (q: string) => invoke<MailMessage[] | { error: string }>('smartbox:search', q),
    list: (box: 'sent' | 'spam' | 'trash' | 'starred') => invoke<MailMessage[] | { error: string }>('smartbox:list', box),
    send: (m: { to: MailAddress[]; cc?: MailAddress[]; bcc?: MailAddress[]; subject: string; html: string; text: string; inReplyTo?: string; references?: string; threadId?: string }) =>
      invoke<void | { error: string }>('smartbox:send', m),
    addTask: (t: { title: string; due?: number; level?: MailLevel; mailId?: string; from?: string }) => invoke<MailTask>('smartbox:task', 'add', t),
    updateTask: (id: string, patch: Partial<MailTask>) => invoke('smartbox:task', 'update', id, patch),
    removeTask: (id: string) => invoke('smartbox:task', 'remove', id),
    dismiss: (key: string, undo?: boolean) => invoke('smartbox:dismiss', key, undo),
    settings: (patch: Partial<SmartboxSettings>) => invoke('smartbox:settings', patch),
    /** Learn from the user's habits now (normally about once a day). */
    learn: () => invoke<Record<string, { delta: number; why: string; n: number }> | { error: string }>('smartbox:learn'),
    forgetLearning: (history?: boolean) => invoke('smartbox:forget-learning', history),
    digest: (range: 'day' | 'week') => invoke<string | { error: string }>('smartbox:digest', range),
    explain: (id: string) => invoke<string | { error: string }>('smartbox:explain', id),
    replies: (id: string) => invoke<string[] | { error: string }>('smartbox:replies', id),
    write: (o: { instructions: string; draft?: string; replyTo?: string; tone?: string }) => invoke<{ subject?: string; html: string } | { error: string }>('smartbox:write', o),
    saveAttachment: (id: string, attachmentId: string, name: string, mime: string) => invoke<string | { error: string }>('smartbox:attachment', id, attachmentId, name, mime),
    onChange: on<SmartboxState>('smartbox:changed')
  },
  runnit: {
    languages: (refresh?: boolean) => invoke<RunnitLanguage[]>('runnit:languages', refresh),
    templates: () => invoke<{ id: string; name: string; main: string; files: { path: string; content: string }[] }[]>('runnit:templates'),
    create: (title: string, language: string) => invoke<string>('runnit:create', title, language),
    fromText: (name: string, text: string) => invoke<string>('runnit:from-text', name, text),
    get: (id: string) => invoke<ProjectData | null>('runnit:get', id),
    save: (id: string, data: ProjectData) => invoke('runnit:save', id, data),
    meta: (id: string) => invoke<ProjectMeta | null>('runnit:meta', id),
    saveMeta: (id: string, meta: Partial<ProjectMeta>) => invoke<ProjectMeta>('runnit:save-meta', id, meta),
    list: (id: string, path?: string) => invoke<ProjectEntry[]>('runnit:list', id, path),
    read: (id: string, path: string) => invoke<ProjectFile>('runnit:read', id, path),
    write: (id: string, path: string, text: string) => invoke('runnit:write', id, path, text),
    mkdir: (id: string, path: string) => invoke('runnit:mkdir', id, path),
    rename: (id: string, from: string, to: string) => invoke('runnit:rename', id, from, to),
    remove: (id: string, path: string) => invoke('runnit:delete', id, path),
    search: (id: string, q: string) => invoke<{ path: string; line: number; text: string }[]>('runnit:search', id, q),
    unzip: (id: string, path: string) => invoke<string>('runnit:unzip', id, path),
    /** Upload from the computer through a file (or folder) picker. */
    upload: (id: string, dest: string, folder: boolean) => invoke<string[]>('runnit:import', id, dest, folder),
    /** Files dropped from the desktop. */
    drop: async (id: string, dest: string, files: File[]): Promise<string[]> => {
      const paths = files.map((f) => webUtils.getPathForFile(f)).filter(Boolean)
      if (paths.length) return invoke<string[]>('runnit:import-paths', id, dest, paths)
      const out: string[] = []
      for (const f of files) out.push(await invoke<string>('runnit:import-bytes', id, dest, f.name, new Uint8Array(await f.arrayBuffer())))
      return out
    },
    download: (id: string, path?: string) => invoke<string | null>('runnit:export', id, path),
    reveal: (id: string, path?: string) => invoke('runnit:reveal', id, path),
    watch: (id: string) => invoke('runnit:watch', id),
    unwatch: (id: string) => invoke('runnit:unwatch', id),
    onChanged: on<{ id: string; paths: string[] }>('runnit:changed'),
    run: (id: string, file: string, cols: number, rows: number) => invoke<string>('runnit:run', id, file, cols, rows),
    lastRun: (id: string) => invoke<{ runId: string; buffer: string; exit: { code: number | null; ms: number } | null } | null>('runnit:last-run', id),
    input: (runId: string, data: string) => invoke('runnit:input', runId, data),
    resizeRun: (runId: string, cols: number, rows: number) => invoke('runnit:resize-run', runId, cols, rows),
    stop: (runId: string) => invoke('runnit:stop', runId),
    openFolder: (id: string) => invoke('runnit:open-folder', id),
    onData: on<{ runId: string; data: string }>('runnit:data'),
    onExit: on<{ runId: string; code: number | null; ms: number }>('runnit:exit'),
    /** An AI suggestion for the cursor position ('' when there's none). */
    complete: (req: { file: string; before: string; after: string; language?: string; project?: string }) => invoke<string>('runnit:complete', req),
    cancelComplete: () => invoke('runnit:cancel-complete')
  },
  agentView: {
    onActivity: on<AgentActivity>('agent:activity'),
    frame: (tabId: number) => invoke<string | null>('agent:frame', tabId),
    openTab: (tabId: number) => invoke('agent:open-tab', tabId)
  },
  term: {
    shells: () => invoke<TerminalShell[]>('term:shells'),
    open: (projectId: string, shellId: string | undefined, cols: number, rows: number) => invoke<string>('term:open', projectId, shellId, cols, rows),
    list: (projectId: string) => invoke<{ id: string; title: string; buffer: string }[]>('term:list', projectId),
    write: (id: string, data: string) => invoke('term:write', id, data),
    resize: (id: string, cols: number, rows: number) => invoke('term:resize', id, cols, rows),
    kill: (id: string) => invoke('term:kill', id),
    onData: on<{ id: string; data: string }>('term:data'),
    onExit: on<{ id: string; code: number }>('term:exit')
  },
  slides: {
    create: (title?: string) => invoke<string>('slides:create', title),
    get: (id: string) => invoke<PresentationData | null>('slides:get', id),
    save: (id: string, data: PresentationData) => invoke('slides:save', id, data),
    exportPdf: (title: string, html: string) => invoke<string | null>('slides:export-pdf', title, html)
  },
  briefcase: {
    list: () => invoke<{ items: FileInfo[]; folders: string[] }>('briefcase:list'),
    meta: (kind: FileKind, id: string, patch: { folder?: string; starred?: boolean }) => invoke('briefcase:meta', kind, id, patch),
    rename: (kind: FileKind, id: string, title: string) => invoke('briefcase:rename', kind, id, title),
    folder: (action: 'add' | 'rename' | 'remove', name: string, to?: string) => invoke('briefcase:folder', action, name, to),
    transfer: (files: DriveFile[], folder?: string, again?: boolean) =>
      invoke<{ name: string; ok: boolean; kind?: FileKind; id?: string; skipped?: boolean; error?: string }[]>('briefcase:transfer', files, folder, again),
    importFiles: (paths?: string[], folder?: string) => invoke<{ name: string; ok: boolean; error?: string }[]>('briefcase:import', paths, folder),
    open: (id: string) => invoke<string | null>('briefcase:open', id),
    show: (id: string) => invoke('briefcase:show', id),
    saveCopy: (id: string) => invoke<string | null>('briefcase:save-copy', id),
    fileInfo: (id: string) => invoke<{ title: string; name: string; mime: string; size: number } | null>('briefcase:file-info', id),
    text: (id: string) => invoke<string | null>('briefcase:text', id),
    pathOf: (f: File) => webUtils.getPathForFile(f),
    onProgress: on<{ done: number; total: number; name: string }>('briefcase:progress')
  },
  onHistoryChange: on<null>('history:changed'),
  copy: (text: string) => invoke('clipboard:write', text),
  onShortcut: on<Shortcut>('shortcut'),
  onLensImage: on<string>('lens:image')
}

contextBridge.exposeInMainWorld('prism', api)

export type PrismApi = typeof api
