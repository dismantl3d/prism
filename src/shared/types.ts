// Types shared by the main process, preload bridge and renderer.

export interface TabInfo {
  id: number
  url: string
  title: string
  favicon?: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  /** True for Prism's own pages (prism://home, prism://settings, ...). */
  internal: boolean
  /** Developer tools are open for this tab, docked inside the window. */
  devtools?: boolean
  /** The virtual browser this tab lives in (its own cookies and storage); none = your main browser. */
  space?: string
  group?: string
  /** Asleep to save memory: it reloads when you switch to it. */
  asleep?: boolean
  /** The page looks like an article, so reading mode can open it. */
  readable?: boolean
  /** Ads and trackers blocked on this page. */
  blocked?: number
  /** The user let Claude click and type in this tab. */
  claude?: boolean
}

export interface TabGroup {
  id: string
  name: string
  color: string
  collapsed: boolean
}

/** Two tabs shown side by side. `ratio` is the left pane's share of the width. */
export interface SplitState {
  left: number
  right: number
  ratio: number
}

export interface TabsState {
  tabs: TabInfo[]
  activeId: number
  split?: SplitState | null
  groups?: TabGroup[]
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Where the renderer wants website views drawn. */
export interface ViewLayout {
  main: Rect
  /** Left and right panes, while two tabs are split. */
  panes?: [Rect, Rect]
  /** The docked developer tools, when open. */
  devtools?: Rect
}

export type RunChannel = 'answer' | 'rosa' | 'widget' | 'runnit'

/** Streamed output of a one-shot run: a search-bar prompt or a workflow. */
export type RunEvent =
  | { runId: string; kind: 'start'; title: string; prompt: string; channel: RunChannel }
  | { runId: string; kind: 'text'; text: string }
  | { runId: string; kind: 'tool'; name: string; detail: string }
  | { runId: string; kind: 'ui'; payload: UiPayload }
  | { runId: string; kind: 'done'; error?: string; stats?: RunStats }

/** How long an answer took and what it cost (an estimate on subscription plans). */
export interface RunStats {
  seconds: number
  costUsd?: number
  /** Prism AI credits, instead of costUsd, when Claude went through the user's Prism account. */
  credits?: number
}

export type DockStatus = 'starting' | 'ready' | 'busy' | 'error'

export type DockEvent =
  | { kind: 'status'; status: DockStatus; message?: string }
  | { kind: 'text'; text: string }
  | { kind: 'tool'; name: string; detail: string }
  | { kind: 'ui'; payload: UiPayload }
  | { kind: 'turn-end'; error?: string; stats?: RunStats }
  | { kind: 'reset' }

/** Rich output a tool asks the UI to show next to Claude's text. */
export type UiPayload =
  | { type: 'quiz'; quiz: Quiz }
  | { type: 'opened'; title: string; url: string; what: 'sheet' | 'doc' | 'page' | 'widget' | 'module' | 'plan' }
  | { type: 'shopping'; view: ShoppingView }
  /** Claude wrote an email for the user to review in SmartBox (never sent by itself). */
  | { type: 'mail-draft'; draft: MailDraft }
  /** A button that opens an email in SmartBox. */
  | { type: 'mail-open'; id: string }

/** An email Claude drafted in SmartBox, waiting for the user. */
export interface MailDraft {
  to: MailAddress[]
  cc: MailAddress[]
  subject: string
  /** Markdown. */
  body: string
  /** The email it answers, if any. */
  replyTo?: string
}

export interface QuizQuestion {
  q: string
  choices: string[]
  /** Index of the right choice. */
  answer: number
  explain?: string
}

export interface Quiz {
  title: string
  questions: QuizQuestion[]
}

export type ChatMode = 'chat' | 'learn'

export interface ChatInfo {
  id: string
  title: string
  mode: ChatMode
  updated: number
  /** The Prism app the chat started from (SmartBox, Runnit, Docs…); none for plain dock chats. */
  folder?: string
}

export interface Attachment {
  id: string
  name: string
  kind: 'file' | 'folder' | 'image' | 'pdf'
  size?: number
  /** A small preview for images. */
  thumb?: string
  /** Number of files, for folders. */
  files?: number
}

export type ApprovalSource = 'dock' | 'run' | 'external'

export interface ApprovalRequest {
  id: string
  source: ApprovalSource
  /** Human label for who is asking, e.g. "Workflow /research". */
  requester: string
  tool: string
  summary: string
  input: Record<string, unknown>
  /** Shown in full before the user decides (an email about to be sent). */
  preview?: string
  /** Only "Allow once": no allowing the rest of the chat or run (sending email). */
  onceOnly?: boolean
}

/** deny, allow this one call, or allow this tool for the rest of the chat/run. */
export type ApprovalDecision = 'deny' | 'once' | 'scope'

export type ThemeTokens = Record<string, string>

export interface QuickLink {
  title: string
  url: string
}

export interface Bookmark {
  id: string
  title: string
  url: string
}

/** One widget placed on the New Tab page. `w` is columns (1-4), `h` is rows (1-5). */
export interface BoardItem {
  id: string
  widget: string
  w: number
  h: number
  /** Size this widget to its content the next time it loads (set for widgets Claude makes). */
  fit?: boolean
  /** Where it sits on the board's 12-column grid of small cells (set by dragging in Customize). */
  col?: number
  row?: number
  /** Its size in those cells. Ignored when w/h were changed since (w = ceil(cols/3), h = ceil(rows/2)). */
  cols?: number
  rows?: number
}

export interface Layout {
  dockSide: 'left' | 'right'
  dockWidth: number
  dockOpenOnStart: boolean
  bookmarksBar: 'always' | 'newtab' | 'never'
  devtools: { side: 'bottom' | 'right'; size: number }
  /** Tabs across the top (like Chrome) or down the side. */
  tabs: 'top' | 'side'
  home: {
    greeting: string
    quickLinks: QuickLink[]
    /** Older layout files list widget names only; `board` replaces it. */
    widgets: string[]
    board?: BoardItem[]
  }
  /** Prism Dashboard (prism://hub): which built-in cards show, their order, and cards Claude added. */
  dashboard?: DashboardLayout
}

export interface DashboardCard {
  id: string
  title: string
  /** Fixed text, in Markdown. */
  body?: string
  /** Or a read-only step workflow whose output is shown (refreshed every few minutes). */
  flow?: string
  input?: string
  added?: number
}

export interface DashboardLayout {
  /** Built-in card ids to hide: needs-you, tasks, coming-up, tracking, learning, runs. */
  hidden: string[]
  /** Card ids (built-in and added) in the order to show them; unknown ones go last. */
  order: string[]
  cards: DashboardCard[]
}

export type Tone = 'balanced' | 'friendly' | 'concise' | 'formal' | 'playful' | 'socratic'

export interface Settings {
  /** Model for Claude. Empty string means Claude Code's default. */
  model: string
  externalMcp: {
    enabled: boolean
    port: number
    /** Ask in Prism before external agents click, type or navigate. */
    requireApproval: boolean
  }
  search: {
    engine: 'prism' | 'google' | 'bing' | 'duckduckgo' | 'yahoo'
    /** Rank sites you visit often a little higher in Prism Search. Needs tracking. */
    personalize: boolean
  }
  privacy: {
    /** Keep a history of visited pages and Claude questions on this computer. */
    tracking: boolean
    /** Tell Claude about you (profile.json) so answers fit you. */
    useProfile: boolean
    /** Don't send or accept cookies for other sites embedded in a page. */
    blockThirdPartyCookies: boolean
    /** Delete cookies and site data when Prism closes. */
    clearOnExit: boolean
    /** Load pages over https when a site offers it. */
    httpsFirst: boolean
    /**
     * Search suggestions from Google while typing in the search bar. Sends what you type (not
     * addresses, > questions or /workflows) to Google, without cookies. Off: local suggestions only.
     */
    searchSuggestions: boolean
  }
  ai: {
    tone: Tone
    length: 'short' | 'medium' | 'long'
    instructions: string
    /**
     * manual: Claude asks before every action. auto: actions run without asking, except
     * sensitive ones (deleting, shell commands, sending, taking over a user tab).
     */
    permissionMode?: 'manual' | 'auto'
  }
  modules: { enabled: string[] }
  google: {
    /** Kept for older settings files; Prism Search always uses the user's own profile now. */
    useForSearch: boolean
    /** The user's own Google OAuth client ("Desktop app") for Connect with Google and Drive. */
    clientId: string
    /** Always '' once Prism starts: a secret found here moves to encrypted storage (see moveGoogleSecret). */
    clientSecret: string
    /** Let Google's sign-in work in Prism's tabs by giving pages Chrome's `window.chrome` (see googleSignIn.ts). */
    signInCompat: boolean
  }
  passwords: {
    /** Offer to save passwords after signing in to a site. */
    offerToSave: boolean
    /** Suggest saved logins and addresses in forms. */
    autofill: boolean
  }
  shields: {
    /** Block ads and trackers with community filter lists. */
    adblock: boolean
    /** Sites where blocking is paused. */
    allowAds: string[]
    /** Warn before opening sites known for phishing or malware. */
    warnDangerous: boolean
    /** Check downloads with Microsoft Defender when they finish. */
    scanDownloads: boolean
    /** Optional VirusTotal key: looks up a file's fingerprint (never uploads the file). */
    virusTotalKey: string
  }
  startup: {
    /** Reopen the tabs from last time. */
    restore: boolean
    /** Put tabs you haven't used for this many minutes to sleep (0 = never). */
    sleepAfter: number
  }
  notify: {
    /** Pop up Windows notifications for alerts. */
    desktop: boolean
    /** Send alerts to your phone with the free ntfy app, on this topic. Empty = off. */
    ntfyTopic: string
  }
  search2: {
    /** Where Prism Search gets results: Google's pages, or the official Brave Search API. */
    backend: 'google' | 'brave'
    braveKey: string
  }
  sync: {
    enabled: boolean
    includePasswords: boolean
    lastSync?: number
  }
  tools: {
    /** Tools Claude may not use at all. */
    disabled: string[]
    /** Tools that run without asking each time. */
    autoApprove: string[]
  }
  language: string
  updates: { feedUrl: string }
  mail: {
    /** Going to mail.google.com in a tab opens SmartBox instead. */
    openGmailInSmartBox: boolean
  }
  runnit: {
    /** Grey code suggestions from Claude while typing in Runnit (Tab accepts). */
    inlineCompletions: boolean
  }
  pdf: {
    /** Open PDFs in Prism's PDF viewer (annotate, fill, Claude) instead of Chromium's. */
    useViewer: boolean
  }
  briefcase: {
    /** Bring new Google Drive files into Briefcase in the background. */
    syncDrive: boolean
  }
}

// ---------- Virtual browsers ----------

export interface Space {
  id: string
  name: string
  color: string
  /** Nothing is kept after its last tab closes. */
  ephemeral: boolean
}

// ---------- Downloads and file safety ----------

export type Verdict = 'safe' | 'unknown' | 'caution' | 'danger'

export interface FileReport {
  path: string
  name: string
  size: number
  sha256: string
  /** What the file really is, from its first bytes. */
  type: string
  /** The extension doesn't match what's inside. */
  mismatch: boolean
  executable: boolean
  signature?: { status: string; publisher?: string }
  defender: 'clean' | 'threat' | 'unavailable' | 'skipped'
  threat?: string
  virusTotal?: { malicious: number; total: number } | null
  findings: { level: 'good' | 'info' | 'warn' | 'bad'; text: string }[]
  verdict: Verdict
  checked: number
}

export interface DownloadItem {
  id: string
  url: string
  name: string
  path: string
  received: number
  total: number
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted'
  started: number
  report?: FileReport
  checking?: boolean
}

export interface FileView {
  name: string
  kind: 'text' | 'image' | 'hex' | 'archive' | 'pdf'
  /** Text, a data: URL for images, or a hex dump. */
  data: string
  entries?: string[]
  truncated: boolean
}

// ---------- Site reputation ----------

export interface SiteReport {
  host: string
  score: number
  verdict: 'trusted' | 'ok' | 'caution' | 'danger'
  signals: { good: boolean; text: string }[]
  ageDays?: number
}

// ---------- Price tracking ----------

export interface PricePoint {
  t: number
  price: number
}

export interface Tracker {
  id: string
  name: string
  kind: 'product' | 'tickets' | 'commodity' | 'other'
  url?: string
  query?: string
  currency: string
  /** Alert when the price is at or below this. */
  target?: number
  alerts: { below: boolean; drop: boolean; allTimeLow: boolean }
  /** Hours between checks. */
  every: number
  history: PricePoint[]
  lastCheck?: number
  error?: string
  paused?: boolean
}

export interface AlertEvent {
  title: string
  body: string
  url?: string
  time: number
}

// ---------- Workflows that run steps ----------

export type FlowStep =
  | { id: string; type: 'search'; query: string; kind?: 'all' | 'videos' | 'images' | 'shopping'; limit?: number }
  | { id: string; type: 'open'; url: string; chars?: number }
  | { id: string; type: 'claude'; prompt: string }
  | { id: string; type: 'extract'; from: string; fields: string[] }
  | { id: string; type: 'forEach'; items: string; limit?: number; steps: FlowStep[] }
  | { id: string; type: 'if'; value: string; op: 'contains' | 'equals' | 'below' | 'above' | 'empty' | 'notEmpty'; compare?: string; then: FlowStep[]; else?: FlowStep[] }
  | { id: string; type: 'save'; as: 'doc' | 'sheet'; title: string; content: string }
  | { id: string; type: 'notify'; title: string; body: string }
  | { id: string; type: 'track'; name: string; url?: string; query?: string; target?: string }

export interface FlowDef {
  name: string
  title: string
  description: string
  /** What to type after /name, if anything. */
  input?: string
  schedule?: { every: 'hour' | 'day' | 'week'; at?: string; enabled: boolean; input?: string }
  steps: FlowStep[]
}

export interface FlowRun {
  id: string
  flow: string
  started: number
  finished?: number
  status: 'running' | 'done' | 'failed' | 'stopped'
  steps: { id: string; label: string; status: 'running' | 'done' | 'failed' | 'skipped'; detail?: string }[]
  output?: string
  error?: string
  costUsd?: number
}

export interface SkillInfo {
  name: string
  title: string
  description: string
  enabled: boolean
  file: string
}

export interface ReaderArticle {
  url: string
  title: string
  byline?: string
  siteName?: string
  /** Cleaned article HTML (Readability output, scripts removed). */
  content: string
  text: string
  minutes: number
}

export interface UpdateState {
  state: 'idle' | 'checking' | 'available' | 'ready' | 'none' | 'error'
  version?: string
  error?: string
}

export interface QuizResult {
  time: number
  title: string
  score: number
  total: number
  missed: { q: string; answer: string }[]
}

export interface GoogleAccount {
  connected: boolean
  name?: string
  email?: string
  photo?: string
  /** Connected through Connect with Google (Drive import works). */
  oauth?: boolean
  /** An OAuth client ID is set up, so Connect with Google can run. */
  oauthReady?: boolean
  /** The client secret is saved (encrypted in the main process; its value never reaches the renderer). */
  hasSecret?: boolean
  /** Connect with Google uses Prism's own Google client (no setup needed). */
  builtIn?: boolean
  /** Google allowed Prism to see Drive files (asked for the first time Briefcase needs it). */
  drive?: boolean
  /** Google ended the connection (revoked, or the 7-day Testing expiry): show Reconnect. */
  expired?: boolean
  /** Prism is waiting for the user to finish signing in in their browser. */
  waiting?: boolean
}

export interface DriveFile {
  id: string
  name: string
  kind: 'doc' | 'sheet' | 'slides' | 'file'
  mime?: string
  size?: number
  modified: number
}

export interface ChromeProfile {
  dir: string
  name: string
  email?: string
  person?: string
}

export interface PermissionAsk {
  id: string
  origin: string
  permission: string
  /** "use your camera or microphone" */
  what: string
}

export interface SitePermission {
  origin: string
  permission: string
  what: string
  decision: 'allow' | 'block'
}

export interface SiteData {
  site: string
  cookies: number
  session: number
}

export interface PasswordHealth {
  weak: string[]
  reused: string[][]
  /** Filled after a leak check: ids whose password appears in known breaches. */
  leaked?: string[]
}

/** A saved login, without its password. */
export interface LoginInfo {
  id: string
  origin: string
  username: string
  created: number
  lastUsed?: number
}

export interface AddressEntry {
  id: string
  label: string
  name: string
  organization: string
  email: string
  phone: string
  street: string
  city: string
  region: string
  postal: string
  country: string
}

/** After a sign-in form is sent: offer to save or update the password. The password stays in the main process. */
export interface PasswordOffer {
  id: string
  origin: string
  username: string
  update: boolean
}

export interface Profile {
  firstName: string
  lastName: string
  nickname: string
  email: string
  profession: string
  location: string
  interests: string
  about: string
}

export interface WorkflowInfo {
  name: string
  title: string
  description: string
  /** What the text after `/name` means, if the workflow takes input. */
  input?: string
  tools: string[]
  file: string
  /** Set by workflows that run long, like Power Research. */
  minSeconds?: number
  /** `doc` saves the final answer as a Prism doc and opens it. */
  output?: 'answer' | 'doc'
  /** Which module added this workflow, if any. */
  module?: string
  /** `flow` workflows run steps (search, open, Claude, save…); `prompt` ones are a single Claude prompt. */
  kind?: 'prompt' | 'flow'
}

export interface WidgetInfo {
  name: string
  title: string
  description: string
  url: string
  /** Default size when added to the board. */
  size: { w: number; h: number }
  source: 'user' | 'module' | 'builtin'
}

export interface ModuleInfo {
  id: string
  title: string
  description: string
  author: string
  version: string
  /** What the module changes, for the store listing. */
  adds: string[]
  /** A drawn icon for the store: palette, moon, book, tabs, eye, text, search, code, learn or puzzle. */
  icon: string
  installed: boolean
  enabled: boolean
  /** Made by the user or by Claude for them (not from the store catalog). */
  mine?: boolean
}

export interface PresetInfo {
  name: string
  title: string
  tokens: ThemeTokens
}

export interface McpStatus {
  enabled: boolean
  running: boolean
  url: string
  token: string
  error?: string
}

export interface ClaudeAuth {
  /** null while Prism is still checking. */
  loggedIn: boolean | null
  method?: string
  /** True while a sign-in window is open and Prism is waiting for it. */
  signingIn?: boolean
  /** Last characters of the saved API key, when Prism uses one instead of a Claude sign-in. */
  apiKeyHint?: string
  /** Connected through the user's Prism account (Prism AI credits). */
  prism?: boolean
  /** This build offers signing in with a Claude.ai account (development builds only). */
  claudeLogin?: boolean
  /** This build has Prism accounts. */
  prismAvailable?: boolean
}

export interface LearningItem {
  title: string
  date?: string
  notes?: string
  done?: boolean
}

export interface LearningPlan {
  id: string
  title: string
  created: number
  items: LearningItem[]
}

export interface PrismConfig {
  configDir: string
  claude: ClaudeAuth
  theme: { preset: string; tokens: ThemeTokens }
  layout: Layout
  settings: Settings
  profile: Profile
  bookmarks: Bookmark[]
  workflows: WorkflowInfo[]
  /** Widgets that can be placed on the board: the user's own, from modules, and built in. */
  widgets: WidgetInfo[]
  /** Premade widgets that can be added from the library. */
  widgetLibrary: WidgetInfo[]
  presets: PresetInfo[]
  /** A color the user picked in Settings → Appearance, if any. */
  customTheme?: { color: string; mode: 'light' | 'dark' } | null
  /** The store catalog plus anything installed. */
  modules: ModuleInfo[]
  /** CSS from enabled modules, applied to Prism's interface. */
  moduleCss: string
  /** Search-bar keywords from modules: "yt cats" searches YouTube. %s is the query. */
  searchShortcuts: Record<string, string>
  learningPlans: LearningPlan[]
  flows: FlowDef[]
  skills: SkillInfo[]
  spaces: Space[]
  /** Windows Sandbox is installed, so files can be run in isolation. */
  sandbox: boolean
  google: GoogleAccount
  mcp: McpStatus
  /** Problems reading config files, shown in Settings. */
  errors: string[]
}

export type Shortcut = 'toggle-dock' | 'focus-omnibar' | 'ask-claude' | 'command-palette' | 'lens' | 'toggle-bookmarks' | 'reader'

// ---------- Prism's own documents ----------

/** Everything Briefcase holds: Prism docs and sheets, pages Claude built, presentations, code projects, and files brought in (from Drive or the computer). */
export type FileKind = 'sheet' | 'doc' | 'page' | 'slides' | 'project' | 'file'

export interface FileInfo {
  id: string
  kind: FileKind
  title: string
  updated: number
  /** Briefcase folder ("" = top level). */
  folder?: string
  starred?: boolean
  /** Where it came from. */
  source?: 'drive' | 'computer' | 'claude' | 'email'
  /** Files only: the MIME type and size. Projects: the language. */
  mime?: string
  size?: number
  language?: string
}

// ---------- Presentation ----------

export type SlideShape = 'rect' | 'roundRect' | 'ellipse' | 'triangle' | 'diamond' | 'arrow' | 'star' | 'line'

export interface SlideElement {
  id: string
  type: 'text' | 'shape' | 'image'
  /** Position and size on a 960 x 540 slide. */
  x: number
  y: number
  w: number
  h: number
  rotate?: number
  /** Text boxes and shapes: rich text as limited HTML (b, i, u, br, ul/ol/li, span with color). */
  html?: string
  shape?: SlideShape
  /** Images: a data: URL. */
  src?: string
  style?: {
    fill?: string
    stroke?: string
    strokeWidth?: number
    color?: string
    fontSize?: number
    font?: string
    bold?: boolean
    italic?: boolean
    align?: 'left' | 'center' | 'right'
    valign?: 'top' | 'middle' | 'bottom'
    radius?: number
    opacity?: number
  }
}

export interface Slide {
  id: string
  background?: string
  elements: SlideElement[]
  notes?: string
}

export interface PresentationData {
  title: string
  theme: { font: string; heading: string; bg: string; text: string; accent: string }
  slides: Slide[]
}

// ---------- Runnit ----------

export interface RunnitLanguage {
  id: string
  name: string
  ext: string
  /** Installed on this computer, with the command that runs it. */
  available: boolean
  tool?: string
  /** Where to get it when it's missing. */
  install?: string
}

export interface ProjectData {
  title: string
  language: string
  /** The file Run starts. */
  main: string
  files: { path: string; content: string }[]
  stdin?: string
  /** A command Run uses instead of the main file, e.g. "npm start". Runs in the project folder. */
  command?: string
}

/** A Runnit project's settings (project.json), without its files. */
export interface ProjectMeta {
  title: string
  language: string
  main: string
  stdin?: string
  command?: string
}

/** One entry in a Runnit project's file tree. */
export interface ProjectEntry {
  name: string
  /** Relative to the project, forward slashes. */
  path: string
  dir: boolean
  size: number
  modified: number
  /** node_modules, .git, build output…: shown, opened only on request. */
  heavy?: boolean
}

/** A file opened in Runnit: text to edit, or something to view. */
export interface ProjectFile {
  path: string
  kind: 'text' | 'binary'
  text?: string
  size: number
  mime: string
  note?: string
}

/** One step Claude took in a page, for the live "Claude's screen" view. */
export interface AgentActivity {
  tabId: number
  /** One of Claude's own hidden tabs (true) or a user tab it controls. */
  agent: boolean
  tool: string
  summary: string
  ok: boolean
  source: ApprovalSource
  scope: string
  url: string
  title: string
  at: number
}

export interface TerminalShell {
  id: string
  name: string
  command: string
  args: string[]
}

export interface CellStyle {
  font?: string
  size?: number
  b?: boolean
  i?: boolean
  u?: boolean
  color?: string
  fill?: string
  /** Highlighter: a background behind the text only. */
  hl?: string
  wrap?: boolean
  align?: 'left' | 'center' | 'right'
}

export interface Cell {
  v: string
  s?: CellStyle
}

export interface Merge {
  r: number
  c: number
  rs: number
  cs: number
}

export type ChartType = 'bar' | 'hbar' | 'line' | 'area' | 'pie' | 'donut' | 'scatter'

export interface ChartSpec {
  id: string
  type: ChartType
  title: string
  /** Column holding the labels (x axis). */
  x: number
  /** Columns holding the values. */
  y: number[]
}

export interface SheetData {
  title: string
  rows: number
  cols: number
  colWidths: Record<number, number>
  rowHeights: Record<number, number>
  /** Keyed "row,col", zero-based. */
  cells: Record<string, Cell>
  merges: Merge[]
  charts: ChartSpec[]
}

export interface DocData {
  title: string
  html: string
}

// ---------- Prism Search ----------

export type SearchKind = 'all' | 'images' | 'videos' | 'shorts' | 'shopping'

export interface WebResult {
  title: string
  url: string
  site: string
  /** The address as Google shows it, e.g. "www.youtube.com › watch". */
  display?: string
  snippet: string
  /** Moved up because you visit this site often. */
  favored?: boolean
}

export interface ImageResult {
  src: string
  title: string
  url: string
  site: string
}

export interface VideoResult {
  title: string
  url: string
  thumb?: string
  duration?: string
  site: string
  meta?: string
}

export interface Product {
  id: string
  title: string
  price?: string
  priceValue?: number
  store?: string
  rating?: number
  reviews?: string
  image?: string
  url: string
}

export interface SearchResults {
  query: string
  kind: SearchKind
  /** Markdown; with `cited`, [^n] after a sentence points at sources[n-1] (shown as a pill). */
  overview?: { text: string; sources: { title: string; url: string; site?: string }[]; cited?: boolean; /** Still streaming in from Google. */ partial?: boolean }
  web?: WebResult[]
  images?: ImageResult[]
  videos?: VideoResult[]
  products?: Product[]
  related?: string[]
  personalized?: boolean
  error?: string
  /** Google's robot-check page, for the user to pass in a tab. */
  verify?: string
}

export interface ShoppingFilters {
  budgetMin?: number
  budgetMax?: number
  style?: string
  color?: string
  material?: string
  category?: string
  brand?: string
  size?: string
}

export interface ShoppingView {
  headline: string
  note: string
  filters: ShoppingFilters
  sections: { title: string; reason: string; products: Product[] }[]
}

// ---------- Tracking ----------

export interface HistoryEntry {
  url: string
  title: string
  time: number
}

export interface PromptEntry {
  text: string
  source: string
  time: number
}

// ---------- Calendar ----------

export interface CalEvent {
  /** l:<id> for events kept on this computer, g:<id> for Google Calendar events. */
  id: string
  source: 'local' | 'google'
  title: string
  start: number
  end: number
  allDay?: boolean
  location?: string
  notes?: string
  color?: string
  /** Minutes before the start to remind (default 10). */
  reminder?: number
  /** The email it came from, if any. */
  mailId?: string
  /** Google Calendar's page for it. */
  link?: string
}

/** An event Claude found in an email, waiting for the user to add it. */
export interface CalSuggestion {
  id: string
  mailId: string
  from: string
  subject: string
  title: string
  start: number
  end: number
  allDay?: boolean
  location?: string
  notes?: string
}

export interface CalendarState {
  google: boolean
  googleEmail?: string
  /** Google is set up in Prism, so the calendar permission can be asked for. */
  canConnect: boolean
  suggestions: CalSuggestion[]
  error?: string
}

// ---------- SmartBox (email) ----------

export interface MailAddress {
  name: string
  email: string
}

export interface MailMessage {
  id: string
  threadId: string
  from: MailAddress
  to: MailAddress[]
  cc: MailAddress[]
  replyTo?: MailAddress
  subject: string
  snippet: string
  date: number
  unread: boolean
  starred: boolean
  /** inbox, sent, spam, trash, archived. */
  box: 'inbox' | 'sent' | 'spam' | 'trash' | 'archived'
  /** Gmail's own tab for it, when the provider says. */
  category?: 'primary' | 'promotions' | 'social' | 'updates' | 'forums'
  important?: boolean
  hasAttachments: boolean
  /** It has a List-Unsubscribe header: a mailing list or marketing. */
  bulk?: boolean
  messageId?: string
  references?: string
}

export type MailLevel = 'critical' | 'high' | 'medium' | 'low' | 'none'
export type MailKind = 'action' | 'reply' | 'deadline' | 'meeting' | 'fyi' | 'receipt' | 'security' | 'social' | 'newsletter' | 'promo' | 'spam'

export interface MailTriage {
  id: string
  /** 0-100: how much this needs the user, and how soon. */
  score: number
  level: MailLevel
  kind: MailKind
  /** One line, what it's about and what's asked. */
  summary: string
  reasons: string[]
  sender: 'official' | 'work' | 'school' | 'person' | 'service' | 'marketing' | 'unknown'
  /** When something is due, if the email says. */
  due?: number
  actions: { title: string; due?: number }[]
  /** Hidden from the inbox (promotions, newsletters, spam). */
  filtered: boolean
  phishing?: { level: 'suspicious' | 'likely'; why: string }
  by: 'rules' | 'claude'
  /** Points added or taken away because of what SmartBox learned (already in score). */
  learned?: number
}

export interface MailTask {
  id: string
  title: string
  due?: number
  level: MailLevel
  done: boolean
  created: number
  mailId?: string
  from?: string
}

export interface MailBody {
  id: string
  html?: string
  text?: string
  attachments: { id: string; name: string; mime: string; size: number }[]
}

export interface MailAccount {
  provider: 'gmail' | 'imap'
  address: string
  name?: string
}

export interface SmartboxState {
  /** What SmartBox learned from the user's habits, and when it last looked. */
  learned?: MailLearned
  learnedAt?: number
  /** How many emails it has watched so far. */
  watched?: number
  /** Bringing in older mail in the background; true once the whole mailbox is in. */
  loadingOlder?: boolean
  allLoaded?: boolean
  account: MailAccount | null
  /** Why it can't connect, if it can't. */
  needs?: 'google' | 'gmail-permission' | 'setup'
  syncing: boolean
  lastSync?: number
  error?: string
  messages: MailMessage[]
  triage: Record<string, MailTriage>
  tasks: MailTask[]
  dismissed: string[]
  settings: SmartboxSettings
}

export interface SmartboxSettings {
  /** People and domains whose mail always matters. */
  vip: string[]
  /** Senders to always filter. */
  muted: string[]
  /** Use Claude to score and summarize (one small call per batch of new mail). */
  ai: boolean
  /** Alert (Windows / phone) when critical mail arrives. */
  alertCritical: boolean
  /** Load pictures in emails (they can tell senders you opened it). */
  loadImages: boolean
  /** Learn from how the user handles each kind of email and adjust priorities (on by default). */
  learn?: boolean
}

/** Score changes SmartBox learned, by group: kind:<kind>, domain:<domain>, from:<address>. */
export type MailLearned = Record<string, { delta: number; why: string; n: number }>

// ---------- Prism account (Prism Cloud) ----------

/** The Prism account as the app sees it. Tokens never leave the main process. */
export interface PrismAccountState {
  /** This build knows where Prism Cloud is (see src/main/cloud.ts). */
  configured: boolean
  signedIn: boolean
  uid?: string
  email?: string
  emailVerified?: boolean
  /** Waiting for the user to finish signing in with Google in their browser. */
  waiting?: boolean
  /** This build can sign in with Google. */
  google?: boolean
}

export interface PrismPlanInfo {
  id: string
  name: string
  priceMonthlyUsd: number
  priceYearlyUsd: number
  monthlyCredits: number
  models: string[]
  limits: { requestsPerMinute: number; concurrentRequests: number; dailyShare: number; maxOutputTokens: number; scheduledFlows: number }
  features: { powerResearchPerMonth: number; buyCredits: boolean }
}

export interface PrismCloudSettings {
  usageAlerts: boolean
  monthlySpendCapUsd: number
  autoTopUp: boolean
  productEmails: boolean
}

/** GET /v1/usage from Prism Cloud. No prompt or answer text, only counts. */
export interface PrismUsage {
  daily: { day: string; credits: number }[]
  recent: { at: number; model: string; surface: string; credits: number; inputTokens: number; outputTokens: number; status: string }[]
}

/** GET /v1/me from Prism Cloud. */
export interface PrismMe {
  account: { uid: string; email: string; emailVerified: boolean; createdAt: number }
  entitlement: {
    plan: PrismPlanInfo
    subscription: { status: 'none' | 'active' | 'trialing' | 'past_due' | 'canceled'; plan: string; currentPeriodEnd: number | null; cancelAtPeriodEnd: boolean; inGrace: boolean }
    usage: { period: string; creditsUsed: number; creditsIncluded: number; creditsPurchased: number; creditsRemaining: number }
  }
  settings: PrismCloudSettings
  /** Whether payments are open, the credit packs on sale, and whether the user has bought before. */
  billing?: {
    available: boolean
    packs: { id: string; credits: number; priceUsd: number }[]
    customer: boolean
    /** Automatic top-up: the pack it buys below `belowCredits`, this month's spend, and why the last attempt failed. */
    topUp?: { belowCredits: number; packCredits: number; packPriceUsd: number; spentThisMonthUsd: number; problem: string }
  }
}
