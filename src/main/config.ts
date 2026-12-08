import { createHash, randomBytes } from 'node:crypto'
import { GENERATED_KEYS, themeFromColor, type ThemeMode } from '@shared/themeGen'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import type {
  BoardItem,
  Bookmark,
  LearningPlan,
  Layout,
  ModuleInfo,
  PresetInfo,
  Profile,
  Settings,
  ThemeTokens,
  WidgetInfo
} from '@shared/types'
import { configDir, defaultsDir } from './paths'
import { NEW_WORKFLOW_TEMPLATE, parseWorkflow, type WorkflowDef } from './workflows'

const DEFAULT_LAYOUT: Layout = {
  dockSide: 'right',
  dockWidth: 400,
  dockOpenOnStart: false,
  bookmarksBar: 'always',
  devtools: { side: 'bottom', size: 320 },
  tabs: 'top',
  home: { greeting: 'What are we exploring today?', quickLinks: [], widgets: [] }
}

const DEFAULT_SETTINGS: Settings = {
  model: 'claude-haiku-5-5',
  // Off until the user turns it on: a local server is something to opt into.
  externalMcp: { enabled: false, port: 47821, requireApproval: true },
  search: { engine: 'prism', personalize: true },
  privacy: { tracking: false, useProfile: true, blockThirdPartyCookies: false, clearOnExit: false, httpsFirst: true, searchSuggestions: true },
  ai: { tone: 'balanced', length: 'medium', instructions: '', permissionMode: 'manual' },
  modules: { enabled: [] },
  google: { useForSearch: true, clientId: '', clientSecret: '', signInCompat: true },
  passwords: { offerToSave: true, autofill: true },
  shields: { adblock: true, allowAds: [], warnDangerous: true, scanDownloads: true, virusTotalKey: '' },
  startup: { restore: true, sleepAfter: 45 },
  notify: { desktop: true, ntfyTopic: '' },
  search2: { backend: 'google', braveKey: '' },
  sync: { enabled: false, includePasswords: false },
  tools: { disabled: [], autoApprove: [] },
  language: 'English',
  updates: { feedUrl: '' },
  mail: { openGmailInSmartBox: true },
  runnit: { inlineCompletions: true },
  pdf: { useViewer: true },
  briefcase: { syncDrive: true }
}

export const EMPTY_PROFILE: Profile = {
  firstName: '',
  lastName: '',
  nickname: '',
  email: '',
  profession: '',
  location: '',
  interests: '',
  about: ''
}

/** Widgets drawn by Prism itself rather than loaded from HTML. */
const BUILTIN_WIDGETS: WidgetInfo[] = [
  {
    name: 'learning',
    title: 'Learning plan',
    description: 'Your syllabus or study schedule from Learning mode, with checkboxes.',
    url: '',
    size: { w: 2, h: 3 },
    source: 'builtin'
  }
]

/** Defaults added after the first release, copied once into existing Prism folders. */
const DEFAULTS_VERSION = 2
const ADDED_IN_V2 = ['workflows/power-research.md', 'workflows/brainstorm.md', 'workflows/rate-site.md', 'bookmarks.json']
/** Bundled files from 0.1 that 0.2 replaces, if the user never edited them (sha256 of the LF text). */
const REPLACED_IN_V2: Record<string, string> = {
  'workflows/extract.md': 'da69b013eb94f93e7d921bc28fd48a21f5a991f8f45b1fa79a0b312c4ad78163',
  'workflows/research.md': 'd9fc7a823c4352baf7a74c91488a1e36d6a229227d3d8bf5808f11167870de13',
  'workflows/compare.md': '6fc76ac9728a5201759844e3d8f61322cb6822911a898823eb54d2dc38a3dac3'
}

interface ThemeFile {
  extends?: string
  tokens?: ThemeTokens
  /** Set when the user picked their own color in Settings → Appearance. */
  custom?: { color: string; mode: ThemeMode }
}

interface ModuleFile {
  id?: string
  icon?: string
  title?: string
  description?: string
  author?: string
  version?: string
  tokens?: ThemeTokens
  css?: string
  workflows?: string
  widgets?: string
  searchShortcuts?: Record<string, string>
  /** Layout defaults the module applies while it's on (tabs on the side, dock side, bookmarks bar…). */
  layout?: Partial<Layout>
}

interface State {
  dockSessionId?: string
  /** The dock chat that was open last. */
  dockChatId?: string
  /** Set once the user finishes or skips the welcome tour. */
  onboarded?: boolean
  defaultsVersion?: number
}

/**
 * Reads and watches the user's Prism folder. Everything a user (or Claude Code) might want to
 * change lives there as plain files, and edits apply live.
 */
export class ConfigStore extends EventEmitter {
  readonly dir = configDir()
  layout: Layout = DEFAULT_LAYOUT
  settings: Settings = DEFAULT_SETTINGS
  profile: Profile = EMPTY_PROFILE
  bookmarks: Bookmark[] = []
  theme: { preset: string; tokens: ThemeTokens } = { preset: 'classic', tokens: {} }
  presets: PresetInfo[] = []
  workflows: WorkflowDef[] = []
  widgets: WidgetInfo[] = []
  widgetLibrary: WidgetInfo[] = []
  modules: ModuleInfo[] = []
  moduleCss = ''
  searchShortcuts: Record<string, string> = {}
  learningPlans: LearningPlan[] = []
  errors: string[] = []
  private watcher?: fs.FSWatcher
  private reloadTimer?: NodeJS.Timeout
  private quietUntil = 0

  init(): void {
    fs.mkdirSync(this.dir, { recursive: true })
    const marker = path.join(this.dir, '.prism-initialized')
    if (!fs.existsSync(marker)) {
      // First run: seed the folder with the bundled defaults. Never overwrite user files.
      copyMissing(defaultsDir(), this.dir, (rel) => !/^(presets|widget-library|modules)(\/|$)/.test(rel))
      fs.writeFileSync(marker, new Date().toISOString())
      this.writeState({ defaultsVersion: DEFAULTS_VERSION })
    } else {
      this.migrate()
    }
    for (const name of ['theme.json', 'layout.json', 'settings.json']) {
      const target = path.join(this.dir, name)
      const source = path.join(defaultsDir(), name)
      if (!fs.existsSync(target) && fs.existsSync(source)) fs.copyFileSync(source, target)
    }
    this.load()
  }

  /** Bring an existing Prism folder up to date with defaults added since it was created. */
  private migrate(): void {
    const version = this.readState().defaultsVersion ?? 1
    if (version >= DEFAULTS_VERSION) return
    for (const rel of ADDED_IN_V2) {
      const src = path.join(defaultsDir(), rel)
      const dest = path.join(this.dir, rel)
      if (fs.existsSync(src) && !fs.existsSync(dest)) {
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        fs.copyFileSync(src, dest)
      }
    }
    for (const [rel, oldHash] of Object.entries(REPLACED_IN_V2)) {
      const dest = path.join(this.dir, rel)
      if (fs.existsSync(dest) && sha(fs.readFileSync(dest, 'utf8')) === oldHash) {
        fs.copyFileSync(path.join(defaultsDir(), rel), dest)
      }
    }
    // The folder guide describes the new files; keep the user's copy beside it if they edited theirs.
    const guide = path.join(this.dir, 'CLAUDE.md')
    const fresh = path.join(defaultsDir(), 'CLAUDE.md')
    if (fs.existsSync(guide) && fs.existsSync(fresh)) {
      if (sha(fs.readFileSync(guide, 'utf8')) !== sha(fs.readFileSync(fresh, 'utf8'))) {
        fs.copyFileSync(guide, path.join(this.dir, 'CLAUDE.previous.md'))
        fs.copyFileSync(fresh, guide)
      }
    }
    this.writeState({ defaultsVersion: DEFAULTS_VERSION })
  }

  load(): void {
    this.errors = []
    this.layout = deepMerge(DEFAULT_LAYOUT, this.readJson<Partial<Layout>>('layout.json') ?? {})
    this.settings = deepMerge(DEFAULT_SETTINGS, this.readJson<Partial<Settings>>('settings.json') ?? {})
    this.profile = { ...EMPTY_PROFILE, ...(this.readJson<Partial<Profile>>('profile.json') ?? {}) }
    const bm = this.readJson<{ bar?: Bookmark[] } | Bookmark[]>('bookmarks.json')
    this.bookmarks = (Array.isArray(bm) ? bm : (bm?.bar ?? [])).filter((b) => b && b.url).map((b, i) => ({
      id: b.id || `b${i}-${sha(b.url).slice(0, 6)}`,
      title: b.title || b.url,
      url: b.url
    }))
    this.presets = this.loadPresets()
    this.modules = this.loadModules()
    const enabled = this.enabledModules()
    for (const m of enabled) if (m.file.layout) this.layout = deepMerge(this.layout, m.file.layout)

    const theme = this.readJson<ThemeFile>('theme.json') ?? {}
    const preset = this.presets.find((p) => p.name === theme.extends) ?? this.presets[0]
    // Preset first, then enabled modules, then the user's own theme.json overrides.
    const tokens: ThemeTokens = { ...(preset?.tokens ?? {}) }
    for (const m of enabled) Object.assign(tokens, m.file.tokens ?? {})
    Object.assign(tokens, theme.tokens ?? {})
    // A wallpaper image in the Prism folder is served over prism://config/.
    const image = tokens['wallpaper-image']
    if (image && !/^(https?:|data:|url\()/.test(image)) {
      tokens['wallpaper-image'] = `url("prism://config/${image.replace(/\\/g, '/').replace(/^\/+/, '')}")`
    } else if (image && !image.startsWith('url(')) {
      tokens['wallpaper-image'] = `url("${image}")`
    }
    this.theme = { preset: preset?.name ?? 'classic', tokens }

    this.moduleCss = enabled
      .map((m) => {
        if (!m.file.css) return ''
        const f = path.join(m.dir, m.file.css)
        return fs.existsSync(f) ? `/* module: ${m.id} */\n${fs.readFileSync(f, 'utf8')}` : ''
      })
      .filter(Boolean)
      .join('\n')
    this.searchShortcuts = {}
    for (const m of enabled) {
      for (const [k, v] of Object.entries(m.file.searchShortcuts ?? {})) {
        if (/^https:\/\//.test(v) && v.includes('%s')) this.searchShortcuts[k.toLowerCase()] = v
      }
    }

    this.workflows = this.loadWorkflows(path.join(this.dir, 'workflows'))
    for (const m of enabled) {
      if (!m.file.workflows) continue
      for (const wf of this.loadWorkflows(path.join(m.dir, m.file.workflows))) {
        if (!this.workflows.some((w) => w.name === wf.name)) this.workflows.push({ ...wf, module: m.id })
      }
    }
    this.widgets = [
      ...this.loadWidgets(path.join(this.dir, 'widgets'), 'widgets', 'user'),
      ...enabled.flatMap((m) =>
        m.file.widgets ? this.loadWidgets(path.join(m.dir, m.file.widgets), `modules/${m.id}/${m.file.widgets}`, 'module') : []
      ),
      ...BUILTIN_WIDGETS
    ]
    this.widgetLibrary = this.loadWidgets(path.join(defaultsDir(), 'widget-library'), '', 'user').filter(
      (w) => !this.widgets.some((u) => u.name === w.name)
    )
    this.learningPlans = this.loadPlans()
    if (!this.layout.home.board) this.layout.home.board = this.boardFromNames(this.layout.home.widgets)
  }

  watch(): void {
    try {
      this.watcher = fs.watch(this.dir, { recursive: true }, (_event, file) => {
        if (file && /(^|[\\/])\.(mcp-token|api-key)$|state\.json$|^files[\\/]|widget-data[\\/]/.test(String(file))) return
        if (Date.now() < this.quietUntil) return
        clearTimeout(this.reloadTimer)
        this.reloadTimer = setTimeout(() => this.reload(), 150)
      })
    } catch (err) {
      this.errors.push(`Live reload is off: ${(err as Error).message}`)
    }
  }

  reload(): void {
    this.load()
    this.emit('change')
  }

  close(): void {
    this.watcher?.close()
  }

  updateSettings(patch: Partial<Settings>): void {
    this.settings = deepMerge(this.settings, patch)
    this.writeJson('settings.json', this.settings)
  }

  updateLayout(patch: Partial<Layout>): void {
    this.layout = deepMerge(this.layout, patch)
    // Arrays replace (board, quick links) rather than merge.
    if (patch.home?.board) this.layout.home.board = patch.home.board
    this.writeJson('layout.json', this.layout)
  }

  updateProfile(patch: Partial<Profile>): void {
    this.profile = { ...this.profile, ...patch }
    this.writeJson('profile.json', this.profile)
  }

  setBookmarks(list: Bookmark[]): void {
    this.bookmarks = list
    this.writeJson('bookmarks.json', { bar: list.map(({ title, url }) => ({ title, url })) })
  }

  setPreset(name: string): void {
    const theme = this.readJson<ThemeFile>('theme.json') ?? {}
    // Picking a preset undoes a color picked in Settings (the user's own other tokens stay).
    if (theme.custom) {
      const tokens = { ...(theme.tokens ?? {}) }
      for (const k of GENERATED_KEYS) delete tokens[k]
      delete theme.custom
      theme.tokens = tokens
    }
    this.writeJson('theme.json', { ...theme, extends: name })
  }

  /** A whole theme in shades of one color, on top of the current preset's shapes and fonts. */
  setCustomColor(color: string, mode: ThemeMode): void {
    if (!/^#[0-9a-f]{6}$/i.test(color)) return
    const theme = this.readJson<ThemeFile>('theme.json') ?? {}
    this.writeJson('theme.json', { ...theme, custom: { color, mode }, tokens: { ...(theme.tokens ?? {}), ...themeFromColor(color, mode) } })
  }

  get customColor(): { color: string; mode: ThemeMode } | null {
    return this.readJson<ThemeFile>('theme.json')?.custom ?? null
  }

  workflow(name: string): WorkflowDef | undefined {
    return this.workflows.find((w) => w.name === name)
  }

  createWorkflowFile(): string {
    const dir = path.join(this.dir, 'workflows')
    fs.mkdirSync(dir, { recursive: true })
    let n = 1
    let file = path.join(dir, 'my-workflow.md')
    while (fs.existsSync(file)) file = path.join(dir, `my-workflow-${++n}.md`)
    const name = path.basename(file, '.md')
    fs.writeFileSync(file, NEW_WORKFLOW_TEMPLATE.replace(/my-workflow/g, name))
    return file
  }

  // ---------- Widgets ----------

  /** Copy a library widget into the Prism folder (so it can be edited) and place it on the board. */
  addWidget(name: string): void {
    const src = path.join(defaultsDir(), 'widget-library', name)
    const dest = path.join(this.dir, 'widgets', name)
    if (!this.widgets.some((w) => w.name === name)) {
      if (!fs.existsSync(src)) throw new Error(`No widget named ${name}`)
      copyMissing(src, dest, () => true)
    }
    this.placeWidget(name)
  }

  placeWidget(name: string, fit = false): void {
    this.load()
    const info = this.widgets.find((w) => w.name === name)
    const board = [...(this.layout.home.board ?? [])]
    board.push({ id: `${name}-${randomBytes(3).toString('hex')}`, widget: name, w: info?.size.w ?? 1, h: info?.size.h ?? 2, ...(fit ? { fit: true } : {}) })
    this.updateLayout({ home: { ...this.layout.home, board } })
  }

  /** A widget Claude wrote. Written to widgets/<name>/ and placed on the board if it's new. */
  saveWidget(name: string, title: string, description: string, html: string, size: { w: number; h: number }): boolean {
    const folder = path.join(this.dir, 'widgets', name)
    const isNew = !fs.existsSync(folder)
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, 'index.html'), html)
    fs.writeFileSync(path.join(folder, 'widget.json'), JSON.stringify({ title, description, size }, null, 2) + '\n')
    // Claude's widgets are sized to their content once they first load on the New Tab page.
    if (isNew) this.placeWidget(name, true)
    else this.updateLayout({ home: { ...this.layout.home, board: (this.layout.home.board ?? []).map((b) => (b.widget === name ? { ...b, w: size.w, h: size.h, fit: true } : b)) } })
    return isNew
  }

  widgetData(instance: string): unknown {
    return this.readJson(`widget-data/${safeName(instance)}.json`, false) ?? null
  }

  setWidgetData(instance: string, data: unknown): void {
    fs.mkdirSync(path.join(this.dir, 'widget-data'), { recursive: true })
    const text = JSON.stringify(data)
    if (text.length > 200_000) throw new Error('Widget data is too large')
    this.quiet()
    fs.writeFileSync(path.join(this.dir, 'widget-data', `${safeName(instance)}.json`), text)
  }

  // ---------- Learning plans ----------

  saveLearningPlan(plan: LearningPlan): void {
    fs.mkdirSync(path.join(this.dir, 'learning'), { recursive: true })
    this.writeJson(`learning/${safeName(plan.id)}.json`, plan)
    if (!(this.layout.home.board ?? []).some((b) => b.widget === 'learning')) this.placeWidget('learning')
  }

  removeLearningPlan(id: string): void {
    fs.rmSync(path.join(this.dir, 'learning', `${safeName(id)}.json`), { force: true })
  }

  // ---------- Modules ----------

  installModule(id: string): void {
    const src = path.join(defaultsDir(), 'modules', safeName(id))
    const dest = path.join(this.dir, 'modules', safeName(id))
    if (!fs.existsSync(dest)) {
      if (!fs.existsSync(src)) throw new Error(`No module named ${id} in the store`)
      copyMissing(src, dest, () => true)
    }
    this.setModuleEnabled(id, true)
  }

  uninstallModule(id: string): void {
    fs.rmSync(path.join(this.dir, 'modules', safeName(id)), { recursive: true, force: true })
    this.setModuleEnabled(id, false)
  }

  setModuleEnabled(id: string, on: boolean): void {
    const list = new Set(this.settings.modules.enabled)
    if (on) list.add(id)
    else list.delete(id)
    this.updateSettings({ modules: { enabled: [...list] } })
  }

  /** A module Claude wrote: module.json plus optional style.css and workflows. */
  saveModule(m: {
    id: string
    title: string
    description: string
    tokens?: ThemeTokens
    css?: string
    searchShortcuts?: Record<string, string>
    workflows?: { name: string; markdown: string }[]
    widgets?: { name: string; title: string; description?: string; html: string; w: number; h: number }[]
    layout?: Partial<Layout>
    icon?: string
  }): void {
    const dir = path.join(this.dir, 'modules', safeName(m.id))
    fs.mkdirSync(dir, { recursive: true })
    const file: ModuleFile = { id: m.id, title: m.title, description: m.description, author: 'Claude', version: '1.0' }
    if (m.tokens && Object.keys(m.tokens).length) file.tokens = m.tokens
    if (m.icon) file.icon = m.icon
    if (m.layout && Object.keys(m.layout).length) file.layout = m.layout
    if (m.widgets?.length) {
      for (const w of m.widgets) {
        const wd = path.join(dir, 'widgets', safeName(w.name))
        fs.mkdirSync(wd, { recursive: true })
        fs.writeFileSync(path.join(wd, 'index.html'), w.html)
        fs.writeFileSync(path.join(wd, 'widget.json'), JSON.stringify({ title: w.title, description: w.description ?? '', size: { w: w.w, h: w.h } }, null, 2) + '\n')
      }
      file.widgets = 'widgets'
    }
    if (m.searchShortcuts && Object.keys(m.searchShortcuts).length) file.searchShortcuts = m.searchShortcuts
    if (m.css) {
      fs.writeFileSync(path.join(dir, 'style.css'), m.css)
      file.css = 'style.css'
    }
    if (m.workflows?.length) {
      fs.mkdirSync(path.join(dir, 'workflows'), { recursive: true })
      for (const wf of m.workflows) fs.writeFileSync(path.join(dir, 'workflows', `${safeName(wf.name)}.md`), wf.markdown)
      file.workflows = 'workflows'
    }
    fs.writeFileSync(path.join(dir, 'module.json'), JSON.stringify(file, null, 2) + '\n')
    this.setModuleEnabled(m.id, true)
  }

  /** A module's files as text, so Claude can change an existing module instead of starting over. */
  readModule(id: string): string {
    const dir = path.join(this.dir, 'modules', safeName(id))
    if (!fs.existsSync(dir)) throw new Error(`No installed module named ${id}.`)
    const out: string[] = []
    const walk = (rel: string): void => {
      for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
        const r = path.join(rel, e.name)
        if (e.isDirectory()) walk(r)
        else if (/\.(json|css|md|html|js)$/.test(e.name)) out.push(`--- ${r.replace(/\\/g, '/')} ---\n${fs.readFileSync(path.join(dir, r), 'utf8').slice(0, 20000)}`)
      }
    }
    walk('')
    return out.join('\n\n')
  }

  // ---------- Misc ----------

  mcpToken(regenerate = false): string {
    const file = path.join(this.dir, '.mcp-token')
    if (!regenerate && fs.existsSync(file)) {
      const token = fs.readFileSync(file, 'utf8').trim()
      if (token.length >= 32) return token
    }
    const token = randomBytes(32).toString('hex')
    fs.writeFileSync(file, token, { mode: 0o600 })
    return token
  }

  readState(): State {
    return this.readJson<State>('state.json', false) ?? {}
  }

  writeState(patch: State): void {
    this.writeJson('state.json', { ...this.readState(), ...patch })
  }

  /** Resolve a path inside the config folder, refusing anything that escapes it. */
  resolveInside(rel: string): string | null {
    const full = path.resolve(this.dir, rel)
    const root = path.resolve(this.dir) + path.sep
    return full.startsWith(root) ? full : null
  }

  /** Writes Prism makes for itself (widget data) shouldn't trigger a full reload. */
  private quiet(): void {
    this.quietUntil = Date.now() + 400
  }

  private boardFromNames(names: string[]): BoardItem[] {
    return names
      .filter((n) => this.widgets.some((w) => w.name === n))
      .map((n) => {
        const w = this.widgets.find((x) => x.name === n)!
        return { id: `${n}-1`, widget: n, w: w.size.w, h: w.size.h }
      })
  }

  private enabledModules(): { id: string; dir: string; file: ModuleFile }[] {
    const on = new Set(this.settings.modules.enabled)
    const out: { id: string; dir: string; file: ModuleFile }[] = []
    const root = path.join(this.dir, 'modules')
    if (!fs.existsSync(root)) return out
    for (const id of fs.readdirSync(root)) {
      if (!on.has(id)) continue
      const dir = path.join(root, id)
      const file = this.readFileJson<ModuleFile>(path.join(dir, 'module.json'))
      if (file) out.push({ id, dir, file })
    }
    return out
  }

  private loadModules(): ModuleInfo[] {
    const byId = new Map<string, ModuleInfo>()
    const on = new Set(this.settings.modules.enabled)
    const read = (root: string, installed: boolean): void => {
      if (!fs.existsSync(root)) return
      for (const id of fs.readdirSync(root)) {
        const dir = path.join(root, id)
        const f = this.readFileJson<ModuleFile>(path.join(dir, 'module.json'), installed)
        if (!f) continue
        const adds: string[] = []
        if (f.tokens) adds.push('Theme colors')
        if (f.css) adds.push('Interface styles')
        if (f.workflows) {
          const n = fs.existsSync(path.join(dir, f.workflows)) ? fs.readdirSync(path.join(dir, f.workflows)).filter((x) => x.endsWith('.md')).length : 0
          adds.push(`${n} workflow${n === 1 ? '' : 's'}`)
        }
        if (f.widgets) adds.push('Widgets')
        if (f.searchShortcuts) adds.push(`Search shortcuts: ${Object.keys(f.searchShortcuts).join(', ')}`)
        if (f.layout) adds.push('Layout')
        byId.set(id, {
          id,
          title: f.title ?? id,
          description: f.description ?? '',
          author: f.author ?? 'Unknown',
          version: f.version ?? '1.0',
          adds,
          icon: f.icon ?? (f.workflows ? 'code' : f.tokens ? 'palette' : 'puzzle'),
          installed,
          enabled: installed && on.has(id),
          mine: installed && !catalog.has(id)
        })
      }
    }
    const catalogDir = path.join(defaultsDir(), 'modules')
    const catalog = new Set(fs.existsSync(catalogDir) ? fs.readdirSync(catalogDir) : [])
    read(catalogDir, false)
    read(path.join(this.dir, 'modules'), true)
    return [...byId.values()]
  }

  private loadPlans(): LearningPlan[] {
    const dir = path.join(this.dir, 'learning')
    if (!fs.existsSync(dir)) return []
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => this.readFileJson<LearningPlan>(path.join(dir, f)))
      .filter((p): p is LearningPlan => Boolean(p && Array.isArray(p.items)))
      .sort((a, b) => b.created - a.created)
  }

  private loadPresets(): PresetInfo[] {
    const byName = new Map<string, PresetInfo>()
    for (const dir of [path.join(defaultsDir(), 'presets'), path.join(this.dir, 'presets')]) {
      if (!fs.existsSync(dir)) continue
      for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
        const data = this.readFileJson<{ title?: string; tokens?: ThemeTokens }>(path.join(dir, f))
        if (!data) continue
        const name = path.basename(f, '.json')
        byName.set(name, { name, title: data.title ?? name, tokens: data.tokens ?? {} })
      }
    }
    const order = ['classic', 'minimal', 'ocean', 'forest', 'rose', 'lavender', 'sunset', 'dark-glass', 'midnight', 'ember', 'emerald', 'graphite']
    const rank = (n: string): number => (order.includes(n) ? order.indexOf(n) : order.length)
    return [...byName.values()].sort((a, b) => rank(a.name) - rank(b.name))
  }

  private loadWorkflows(dir: string): WorkflowDef[] {
    if (!fs.existsSync(dir)) return []
    const list: WorkflowDef[] = []
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
      const file = path.join(dir, f)
      try {
        list.push(parseWorkflow(fs.readFileSync(file, 'utf8'), file, path.basename(f, '.md')))
      } catch (err) {
        this.errors.push(`${path.relative(this.dir, file)}: ${(err as Error).message}`)
      }
    }
    return list
  }

  private loadWidgets(dir: string, servedAs: string, source: WidgetInfo['source']): WidgetInfo[] {
    if (!fs.existsSync(dir)) return []
    const list: WidgetInfo[] = []
    for (const name of fs.readdirSync(dir)) {
      const folder = path.join(dir, name)
      if (!fs.statSync(folder).isDirectory() || !fs.existsSync(path.join(folder, 'index.html'))) continue
      const meta =
        this.readFileJson<{ title?: string; description?: string; height?: number; size?: { w?: number; h?: number } }>(
          path.join(folder, 'widget.json')
        ) ?? {}
      const h = meta.size?.h ?? Math.max(1, Math.min(5, Math.round((meta.height ?? 160) / 90)))
      list.push({
        name,
        title: meta.title ?? name,
        description: meta.description ?? '',
        size: { w: clamp(meta.size?.w ?? 1, 1, 4), h: clamp(h, 1, 5) },
        source,
        url: servedAs ? `prism://config/${servedAs}/${encodeURIComponent(name)}/index.html` : ''
      })
    }
    return list
  }

  private readJson<T>(name: string, report = true): T | undefined {
    return this.readFileJson<T>(path.join(this.dir, name), report)
  }

  private readFileJson<T>(file: string, report = true): T | undefined {
    if (!fs.existsSync(file)) return undefined
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')) as T
    } catch (err) {
      if (report) this.errors.push(`${path.relative(this.dir, file) || file}: ${(err as Error).message}`)
      return undefined
    }
  }

  private writeJson(name: string, data: unknown): void {
    const file = path.join(this.dir, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n')
  }
}

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.round(n)))
const sha = (text: string): string => createHash('sha256').update(text.replace(/\r\n/g, '\n').trim()).digest('hex')
export const safeName = (s: string): string => s.toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 64) || 'item'

function copyMissing(from: string, to: string, include: (rel: string) => boolean, rel = ''): void {
  if (!fs.existsSync(from)) return
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name
    if (!include(childRel)) continue
    const src = path.join(from, entry.name)
    const dest = path.join(to, entry.name)
    if (entry.isDirectory()) {
      fs.mkdirSync(dest, { recursive: true })
      copyMissing(src, dest, include, childRel)
    } else if (!fs.existsSync(dest)) {
      fs.copyFileSync(src, dest)
    }
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) return (patch === undefined ? base : patch) as T
  const out: Record<string, unknown> = { ...base }
  for (const [k, v] of Object.entries(patch)) {
    out[k] = isPlainObject(out[k]) && isPlainObject(v) ? deepMerge(out[k], v) : v
  }
  return out as T
}
