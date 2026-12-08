import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { PrismConfig, Profile, Settings, Tone } from '@shared/types'
import { PasswordsSection } from './AccountSettings'
import { ChromeImportSection, GoogleSection, SecuritySection } from './MoveSettings'
import { ClaudeAccess } from './ClaudeAccess'
import { PrismAccountSection } from './PrismAccount'
import { engineName, SEARCH_ENGINES } from '@shared/omnibox'
import { AppearanceSection } from './AppearanceSettings'
import {
  BoltIcon,
  ChevronRightIcon,
  GearIcon,
  GlobeIcon,
  KeyIcon,
  KeyboardIcon,
  DownloadIcon,
  PaletteIcon,
  PlugIcon,
  PuzzleIcon,
  SearchIcon,
  ShieldIcon,
  SparkIcon,
  UserIcon,
  WrenchIcon,
  TabsIcon,
  ReloadIcon,
  UsersIcon
} from './icons'
import { toast } from './Toasts'

type SectionId = 'account' | 'you' | 'claude' | 'google' | 'passwords' | 'security' | 'import' | 'appearance' | 'tabs' | 'search' | 'notify' | 'sync' | 'extend' | 'connect' | 'shortcuts' | 'advanced'

/** Old section addresses that moved. */
const MOVED: Record<string, SectionId> = { privacy: 'security', history: 'security' }

const SECTIONS: { id: SectionId; label: string; Icon: typeof GearIcon }[] = [
  { id: 'account', label: 'Prism account', Icon: UsersIcon },
  { id: 'you', label: 'You and Claude', Icon: UserIcon },
  { id: 'claude', label: 'Claude account', Icon: SparkIcon },
  { id: 'google', label: 'Google account', Icon: GlobeIcon },
  { id: 'passwords', label: 'Passwords and autofill', Icon: KeyIcon },
  { id: 'security', label: 'Security', Icon: ShieldIcon },
  { id: 'import', label: 'Move from Chrome', Icon: DownloadIcon },
  { id: 'appearance', label: 'Appearance', Icon: PaletteIcon },
  { id: 'tabs', label: 'Tabs and startup', Icon: TabsIcon },
  { id: 'search', label: 'Search engine', Icon: SearchIcon },
  { id: 'notify', label: 'Alerts and phone', Icon: BoltIcon },
  { id: 'sync', label: 'Sync and updates', Icon: ReloadIcon },
  { id: 'extend', label: 'Apps, workflows and modules', Icon: PuzzleIcon },
  { id: 'connect', label: 'Claude Code and Desktop', Icon: PlugIcon },
  { id: 'shortcuts', label: 'Keyboard shortcuts', Icon: KeyboardIcon },
  { id: 'advanced', label: 'Prism folder', Icon: WrenchIcon }
]

const Query = createContext('')
const matches = (q: string, ...text: string[]): boolean => {
  if (!q) return true
  const hay = text.join(' ').toLowerCase()
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))
}

/** A titled group. While searching, it shows only if something inside it matches. */
function Group({ title, terms, children, note, bare, hideTitle }: { title: string; terms: string; children: ReactNode; note?: ReactNode; bare?: boolean; hideTitle?: boolean }) {
  const q = useContext(Query)
  if (!matches(q, title, terms)) return null
  return (
    <section className="set-group">
      {!hideTitle && <h2>{title}</h2>}
      {note && <p className="set-note">{note}</p>}
      {bare ? children : <div className="set-card">{children}</div>}
    </section>
  )
}

/** One setting: label and description on the left, its control on the right. */
function Row({ label, desc, terms = '', children, stack }: { label: string; desc?: ReactNode; terms?: string; children: ReactNode; stack?: boolean }) {
  const q = useContext(Query)
  if (!matches(q, label, typeof desc === 'string' ? desc : '', terms)) return null
  return (
    <div className={`set-row${stack ? ' stack' : ''}`}>
      <div className="set-label">
        <span>{label}</span>
        {desc && <small>{desc}</small>}
      </div>
      <div className="set-control">{children}</div>
    </div>
  )
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} className={`toggle${on ? ' on' : ''}`} onClick={() => onChange(!on)}>
      <span />
    </button>
  )
}

/** A text field that saves when you leave it. */
function Field({ value, onSave, placeholder, multiline, type = 'text', label }: { value: string; onSave: (v: string) => void; placeholder?: string; multiline?: boolean; type?: string; label: string }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const common = {
    value: v,
    placeholder,
    'aria-label': label,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV(e.target.value),
    onBlur: () => v !== value && onSave(v.trim())
  }
  return multiline ? <textarea rows={3} {...common} /> : <input type={type} {...common} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
}

function CopyBlock({ display, value }: { display: string; value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="copy-block">
      <pre>{display}</pre>
      <button
        className="ghost small"
        onClick={() => {
          void window.prism.copy(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}

const TONES: { id: Tone; label: string }[] = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'friendly', label: 'Friendly' },
  { id: 'concise', label: 'Concise' },
  { id: 'formal', label: 'Formal' },
  { id: 'playful', label: 'Playful' },
  { id: 'socratic', label: 'Socratic (asks you questions)' }
]

const PROFILE_FIELDS: { key: keyof Profile; label: string; placeholder: string; type?: string }[] = [
  { key: 'firstName', label: 'First name', placeholder: 'Alex' },
  { key: 'lastName', label: 'Last name', placeholder: 'Rivera' },
  { key: 'nickname', label: 'What Claude calls you', placeholder: 'Al' },
  { key: 'email', label: 'Email', placeholder: 'you@example.com', type: 'email' },
  { key: 'profession', label: 'Profession or school', placeholder: 'Student, designer, nurse…' },
  { key: 'location', label: 'Location', placeholder: 'City or region, for local results' },
  { key: 'interests', label: 'Interests', placeholder: 'Robotics, jazz, basketball…' }
]

export function SettingsPage({ config, section, go }: { config: PrismConfig; section?: string; go: (url: string) => void }) {
  const { prism } = window
  const { settings, mcp, profile } = config
  const [q, setQ] = useState('')
  const current = (SECTIONS.find((s) => s.id === section)?.id ?? MOVED[section ?? ''] ?? 'you') as SectionId
  // Virtual browsers have their own page now.
  useEffect(() => {
    if (section === 'spaces') go('prism://spaces')
  }, [section])
  const set = (patch: Partial<Settings>): void => void prism.config.updateSettings(patch)
  const searching = q.trim().length > 0

  const claudeCodeCmd = `claude mcp add --scope user --transport http prism ${mcp.url} --header "Authorization: Bearer ${mcp.token}"`
  const desktopJson = JSON.stringify(
    { mcpServers: { prism: { command: 'npx', args: ['-y', 'mcp-remote', mcp.url, '--header', 'Authorization:${PRISM_AUTH}'], env: { PRISM_AUTH: `Bearer ${mcp.token}` } } } },
    null,
    2
  )
  const masked = (s: string): string => s.replace(mcp.token, `${mcp.token.slice(0, 6)}…`)

  const sections: Record<SectionId, ReactNode> = {
    account: (
      <Group title="Account" terms="prism account sign in sign up email plan pro free subscription credits usage delete export">
        <PrismAccountSection />
      </Group>
    ),
    you: (
      <>
        <Group title="About you" terms="profile name email profession personal details personalize" note="Used to tailor answers and shopping picks. Stays on this computer.">
          {PROFILE_FIELDS.map((f) => (
            <Row key={f.key} label={f.label} terms="profile">
              <Field label={f.label} type={f.type} value={profile[f.key]} placeholder={f.placeholder} onSave={(v) => void prism.config.updateProfile({ [f.key]: v })} />
            </Row>
          ))}
          <Row label="A bit about you" terms="about bio" stack>
            <Field label="A bit about you" multiline value={profile.about} placeholder="What you do, what you're working on, how you like to learn…" onSave={(v) => void prism.config.updateProfile({ about: v })} />
          </Row>
          <Row label="Share this with Claude" desc="Turn off to keep your profile out of every answer." terms="profile privacy">
            <Toggle label="Share profile with Claude" on={settings.privacy.useProfile} onChange={(useProfile) => set({ privacy: { ...settings.privacy, useProfile } })} />
          </Row>
        </Group>
        <Group title="Permissions" terms="permissions approvals ask auto manual mode confirm actions" note="How often Claude checks with you before it acts.">
          <Row
            label="When Claude acts"
            desc={
              settings.ai.permissionMode === 'auto'
                ? 'Auto: Claude opens pages, clicks, types and saves files without asking. It still asks before deleting things, running terminal commands, sending messages or taking over one of your tabs.'
                : 'Manual: Claude asks before every action (opening pages, clicking, typing, saving files).'
            }
            terms="auto manual approval"
          >
            <div className="segmented small" role="radiogroup" aria-label="Permission mode">
              {(['manual', 'auto'] as const).map((m) => (
                <button key={m} role="radio" aria-checked={(settings.ai.permissionMode ?? 'manual') === m} className={(settings.ai.permissionMode ?? 'manual') === m ? 'on' : ''} onClick={() => set({ ai: { ...settings.ai, permissionMode: m } })}>
                  {m === 'manual' ? 'Manual' : 'Auto'}
                </button>
              ))}
            </div>
          </Row>
        </Group>
        <Group title="Claude's personality" terms="personality tone style response length custom instructions">
          <Row label="Tone" terms="personality voice">
            <select aria-label="Tone" value={settings.ai.tone} onChange={(e) => set({ ai: { ...settings.ai, tone: e.target.value as Tone } })}>
              {TONES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </Row>
          <Row label="Answer length" terms="words short long">
            <div className="segmented small" role="radiogroup" aria-label="Answer length">
              {(['short', 'medium', 'long'] as const).map((l) => (
                <button key={l} role="radio" aria-checked={settings.ai.length === l} className={settings.ai.length === l ? 'on' : ''} onClick={() => set({ ai: { ...settings.ai, length: l } })}>
                  {l === 'short' ? 'Short' : l === 'medium' ? 'Medium' : 'Long'}
                </button>
              ))}
            </div>
          </Row>
          <Row label="Custom instructions" desc="Anything Claude should always keep in mind." terms="prompt rules" stack>
            <Field label="Custom instructions" multiline value={settings.ai.instructions} placeholder="e.g. Use metric units. Explain code with examples. Keep a friendly tone." onSave={(instructions) => set({ ai: { ...settings.ai, instructions } })} />
          </Row>
        </Group>
      </>
    ),
    claude: (
      <Group title="Connection" terms="claude account sign in api key subscription model haiku">
        <div className="set-row stack">
          <ClaudeAccess auth={config.claude} />
        </div>
        <Row
          label="Model"
          desc={
            config.claude.prism
              ? 'Haiku is fastest and uses the fewest credits. Sonnet and Opus need Pro; on Free, Prism uses Haiku.'
              : 'Haiku is fastest. Sonnet and Opus think harder and cost more.'
          }
          terms="haiku sonnet opus model"
        >
          <ModelPicker value={settings.model} onChange={(model) => set({ model })} />
        </Row>
      </Group>
    ),
    google: (
      <Group bare title="Account" terms="google account sign in connect gmail search">
        <GoogleSection config={config} />
      </Group>
    ),
    passwords: (
      <Group bare hideTitle title="Passwords and addresses" terms="passwords autofill password manager address login credentials save fill import export csv chrome">
        <PasswordsSection config={config} go={go} />
      </Group>
    ),
    security: (
      <>
      <Group title="Shields" terms="ad block adblock ads trackers phishing dangerous malware downloads virus scan virustotal">
        <Row label="Block ads and trackers" desc="uBlock Origin’s filter lists. Allow a site from the shield in the toolbar.">
          <Toggle label="Block ads and trackers" on={settings.shields.adblock} onChange={(adblock) => set({ shields: { ...settings.shields, adblock } })} />
        </Row>
        <Row label="Warn before dangerous sites" desc="Known phishing pages and sites pretending to be ones you know.">
          <Toggle label="Warn before dangerous sites" on={settings.shields.warnDangerous} onChange={(warnDangerous) => set({ shields: { ...settings.shields, warnDangerous } })} />
        </Row>
        <Row label="Check downloads" desc="Real file type, signature and Microsoft Defender, before you open anything.">
          <Toggle label="Check downloads" on={settings.shields.scanDownloads} onChange={(scanDownloads) => set({ shields: { ...settings.shields, scanDownloads } })} />
        </Row>
        <Row label="VirusTotal key" desc="Optional. Checks each file’s fingerprint with 70+ antivirus engines. Files are never uploaded." terms="api">
          <Field label="VirusTotal key" type="password" value={settings.shields.virusTotalKey} placeholder="Paste a free API key" onSave={(virusTotalKey) => set({ shields: { ...settings.shields, virusTotalKey } })} />
        </Row>
        {settings.shields.allowAds.length > 0 && (
          <Row label="Ads allowed on" terms="exceptions">
            <span className="chip-list">
              {settings.shields.allowAds.map((h) => (
                <button key={h} className="chip button" onClick={() => set({ shields: { ...settings.shields, allowAds: settings.shields.allowAds.filter((x) => x !== h) } })}>
                  {h} ×
                </button>
              ))}
            </span>
          </Row>
        )}
        <Row label="Check a file" desc="Look inside any file safely, without opening it.">
          <button className="ghost small" onClick={() => go('prism://safety')}>Open</button>
        </Row>
      </Group>
      <Group title="Privacy" terms="history tracking data personal suggestions autocomplete profile" note="Stays on this computer. Only what you ask Claude is sent to Claude.">
        <Row label="Keep history" desc="Pages you visit and questions you ask, so results fit you." terms="tracking user tracking">
          <Toggle label="Keep history" on={settings.privacy.tracking} onChange={(tracking) => set({ privacy: { ...settings.privacy, tracking } })} />
        </Row>
        <Row label="Use my profile in answers" terms="personal details">
          <Toggle label="Use my profile in answers" on={settings.privacy.useProfile} onChange={(useProfile) => set({ privacy: { ...settings.privacy, useProfile } })} />
        </Row>
        <Row
          label="Search suggestions from Google"
          desc="While you type in the search bar, Prism asks Google for suggestions. It sends the words you type, never addresses, questions for Claude or workflows, and no cookies. Off: suggestions come only from your tabs, bookmarks, history and Prism."
          terms="autocomplete suggest typing search bar google privacy"
        >
          <Toggle label="Search suggestions from Google" on={settings.privacy.searchSuggestions !== false} onChange={(searchSuggestions) => set({ privacy: { ...settings.privacy, searchSuggestions } })} />
        </Row>
        <Row label="See or clear history" desc="Also in the ⋮ menu (Ctrl+H)." terms="delete history">
          <button className="ghost small" onClick={() => go('prism://history')}>Open history</button>
        </Row>
        <Row label="Claude's own browser" desc="Claude browses in a separate profile with none of your sign-ins." terms="agent hidden isolation">
          <span className="pill ok">Isolated</span>
        </Row>
      </Group>
      <Group bare title="Protection" terms="security https cookies third-party site data local storage permissions camera microphone location notifications leaked passwords checkup clear">
        <SecuritySection config={config} />
      </Group>
      </>
    ),
    tabs: (
      <Group title="Tabs and startup" terms="restore session reopen tabs sleep memory vertical sidebar translate language">
        <Row label="Reopen tabs from last time">
          <Toggle label="Reopen tabs" on={settings.startup.restore} onChange={(restore) => set({ startup: { ...settings.startup, restore } })} />
        </Row>
        <Row label="Put unused tabs to sleep" desc="Frees memory. They wake when you click them." terms="memory saver">
          <select aria-label="Sleep after" value={settings.startup.sleepAfter} onChange={(e) => set({ startup: { ...settings.startup, sleepAfter: Number(e.target.value) } })}>
            <option value={0}>Never</option>
            <option value={15}>After 15 minutes</option>
            <option value={45}>After 45 minutes</option>
            <option value={120}>After 2 hours</option>
          </select>
        </Row>
        <Row label="Tabs on the side" desc="A vertical tab list, good for many tabs." terms="vertical">
          <Toggle label="Tabs on the side" on={config.layout.tabs === 'side'} onChange={(side) => void prism.config.updateLayout({ tabs: side ? 'side' : 'top' })} />
        </Row>
        <Row label="Translate pages into" terms="language">
          <select aria-label="Translate into" value={settings.language} onChange={(e) => set({ language: e.target.value })}>
            {['English', 'Spanish', 'French', 'German', 'Portuguese', 'Hindi', 'Chinese', 'Japanese', 'Korean', 'Arabic'].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </Row>
      </Group>
    ),
    notify: <NotifySection config={config} />,
    sync: <SyncSection config={config} go={go} />,
    import: (
      <Group bare title="Bring your Chrome data" terms="import chrome bookmarks history passwords migrate switch move">
        <ChromeImportSection />
      </Group>
    ),
    appearance: (
      <>
        <AppearanceSection config={config} go={go} />
        <Group title="Layout" terms="bookmarks bar dock side greeting new tab">
          <Row label="Show bookmarks bar" desc="Ctrl+Shift+B" terms="bookmark">
            <select aria-label="Bookmarks bar" value={config.layout.bookmarksBar} onChange={(e) => void prism.config.updateLayout({ bookmarksBar: e.target.value as 'always' })}>
              <option value="always">Always</option>
              <option value="newtab">Only on New Tab</option>
              <option value="never">Never</option>
            </select>
          </Row>
          <Row label="Claude dock side">
            <select aria-label="Dock side" value={config.layout.dockSide} onChange={(e) => void prism.config.updateLayout({ dockSide: e.target.value as 'left' | 'right' })}>
              <option value="right">Right</option>
              <option value="left">Left</option>
            </select>
          </Row>
          <Row label="Developer tools position" terms="inspect devtools">
            <select aria-label="Developer tools position" value={config.layout.devtools.side} onChange={(e) => void prism.config.updateLayout({ devtools: { ...config.layout.devtools, side: e.target.value as 'bottom' | 'right' } })}>
              <option value="bottom">Below the page</option>
              <option value="right">Beside the page</option>
            </select>
          </Row>
          <Row label="New Tab greeting" desc="Leave the default to get a greeting with your name." terms="home">
            <Field label="New Tab greeting" value={config.layout.home.greeting} onSave={(greeting) => void prism.config.updateLayout({ home: { ...config.layout.home, greeting: greeting || 'What are we exploring today?' } })} />
          </Row>
        </Group>
      </>
    ),
    search: (
      <Group title="Search engine" terms="search engine google prism bing duckduckgo yahoo results ranking personalize">
        <Row label="Search with" desc={settings.search.engine === 'prism' ? 'Google’s results and AI Overview in a cleaner page, plus Shopping with Rosa.' : `Searches from the search bar open on ${engineName(settings.search.engine)}.`} terms="bing duckduckgo yahoo google">
          <div className="segmented small wrap" role="radiogroup" aria-label="Search engine">
            {SEARCH_ENGINES.map((e) => (
              <button key={e.id} role="radio" aria-checked={settings.search.engine === e.id} className={settings.search.engine === e.id ? 'on' : ''} onClick={() => set({ search: { ...settings.search, engine: e.id } })}>
                {e.name}
              </button>
            ))}
          </div>
        </Row>
        <Row label="Rank sites you use higher" desc={settings.privacy.tracking ? 'Results from sites you visit often move up a little. Works from your history on this computer.' : 'Needs history, which is off. Turn it on under Security → Privacy.'} terms="personalized relevance">
          <Toggle label="Personalized ranking" on={settings.search.personalize && settings.privacy.tracking} onChange={(personalize) => set({ search: { ...settings.search, personalize }, ...(personalize ? { privacy: { ...settings.privacy, tracking: true } } : {}) })} />
        </Row>
        {Object.keys(config.searchShortcuts).length > 0 && (
          <Row label="Search shortcuts" desc="From your modules. Type the keyword, a space and your search." terms="keyword">
            <span className="shortcut-keys">{Object.keys(config.searchShortcuts).map((k) => <kbd key={k}>{k}</kbd>)}</span>
          </Row>
        )}
      </Group>
    ),
    extend: (
      <>
        <Group title="Apps" terms="smartbox gmail email mail runnit code completions autocomplete suggestions">
          <Row label="Open Gmail in SmartBox" desc="Going to mail.google.com in a tab opens SmartBox, Prism's email app, instead. SmartBox has a link to open Gmail anyway." terms="gmail redirect mail.google.com">
            <Toggle label="Open Gmail in SmartBox" on={settings.mail?.openGmailInSmartBox !== false} onChange={(openGmailInSmartBox) => set({ mail: { ...settings.mail, openGmailInSmartBox } })} />
          </Row>
          <Row label="Open PDFs in Prism's PDF viewer" desc="Add text, drawings, shapes and highlights, fill in forms and blanks, and ask Claude to summarize or fill them. Off: Chromium's own viewer." terms="pdf viewer form fill annotate">
            <Toggle label="Open PDFs in Prism's PDF viewer" on={settings.pdf?.useViewer !== false} onChange={(useViewer) => set({ pdf: { ...settings.pdf, useViewer } })} />
          </Row>
          <Row label="Keep Briefcase in sync with Google Drive" desc="New Docs, Sheets, Slides and files (up to 25 MB) in your Drive come into Briefcase on their own, every half hour. Your Drive doesn't change." terms="briefcase drive google sync background import">
            <Toggle label="Keep Briefcase in sync with Google Drive" on={settings.briefcase?.syncDrive !== false} onChange={(syncDrive) => set({ briefcase: { ...settings.briefcase, syncDrive } })} />
          </Row>
          <Row label="AI code suggestions in Runnit" desc="Grey suggestions from Claude while you type code. Tab accepts, Ctrl+Right takes one word, Esc dismisses, Alt+\ asks on demand." terms="runnit inline completion ghost text copilot autocomplete">
            <Toggle label="AI code suggestions in Runnit" on={settings.runnit?.inlineCompletions !== false} onChange={(inlineCompletions) => set({ runnit: { ...settings.runnit, inlineCompletions } })} />
          </Row>
        </Group>
        <Group title="Workflows" terms="workflow sum compare extract research power brainstorm">
          <Row label={`${config.workflows.length} workflows`} desc="Saved routines you run with /name in the search bar.">
            <button className="ghost small" onClick={() => go('prism://hub')}>Manage workflows</button>
          </Row>
        </Group>
        <Group title="Modules and widgets" terms="store module widget theme extension">
          <Row label={`${config.modules.filter((m) => m.enabled).length} modules on`} desc="Modules change how Prism looks and works without editing its core files.">
            <button className="ghost small" onClick={() => go('prism://store')}>Open Prism Store</button>
          </Row>
          <Row label="Widgets" desc="Add, move and resize widgets on the New Tab page with Customize.">
            <button className="ghost small" onClick={() => go('prism://home')}>Go to New Tab</button>
          </Row>
        </Group>
      </>
    ),
    connect: (
      <Group title="Claude Code and Claude Desktop" terms="mcp server token port external agent connect">
        <Row label="Local MCP server" desc="Lets Claude Code or Claude Desktop read your tabs and use Prism's tools.">
          <span className={`pill ${mcp.running ? 'ok' : 'off'}`}>{mcp.running ? 'Running' : 'Off'}</span>
          <Toggle label="Enable the MCP server" on={settings.externalMcp.enabled} onChange={(enabled) => set({ externalMcp: { ...settings.externalMcp, enabled } })} />
        </Row>
        {mcp.error && <p className="error set-error">{mcp.error}</p>}
        <Row label="Port">
          <Field
            label="Port"
            value={String(settings.externalMcp.port)}
            onSave={(v) => {
              const n = Number(v)
              if (n >= 1024 && n <= 65535) set({ externalMcp: { ...settings.externalMcp, port: n } })
            }}
          />
        </Row>
        <Row label="Ask before they act" desc="Prism asks you before an external agent navigates, clicks or types.">
          <Toggle label="Ask before external agents act" on={settings.externalMcp.requireApproval} onChange={(requireApproval) => set({ externalMcp: { ...settings.externalMcp, requireApproval } })} />
        </Row>
        <Row label="Claude Code" desc="Run once in a terminal." terms="command" stack>
          <CopyBlock display={masked(claudeCodeCmd)} value={claudeCodeCmd} />
        </Row>
        <Row label="Claude Desktop" desc="Add to claude_desktop_config.json (Settings → Developer → Edit config), then restart Claude Desktop. Needs Node.js." terms="json config" stack>
          <CopyBlock display={masked(desktopJson)} value={desktopJson} />
        </Row>
        <Row label="Token" desc="Making a new one disconnects agents until you copy the new command.">
          <button className="ghost small" onClick={() => confirm('Make a new token? Claude Code and Claude Desktop will need the new command.') && void prism.config.regenerateToken()}>
            Make a new token
          </button>
        </Row>
      </Group>
    ),
    shortcuts: (
      <Group title="Keyboard shortcuts" terms="keys hotkeys">
        <dl className="shortcuts">
          {[
            ['Ctrl+Space', 'Open or close the Claude dock'],
            ['Ctrl+Shift+Space', 'Ask Claude about part of the screen'],
            ['Ctrl+K', 'Command palette'],
            ['Ctrl+Shift+A', 'Ask Claude from the address bar'],
            ['Ctrl+L', 'Focus the address bar'],
            ['Ctrl+T / Ctrl+W', 'New tab / close tab'],
            ['Ctrl+Tab', 'Next tab'],
            ['Ctrl+D', 'Bookmark this tab'],
            ['Ctrl+Shift+B', 'Show or hide the bookmarks bar'],
            ['Ctrl+H', 'History'],
            ['Ctrl+= / Ctrl+- / Ctrl+0', 'Zoom in / out / reset'],
            ['Alt+Left / Alt+Right', 'Back / forward'],
            ['F12 or Ctrl+Shift+I', 'Developer tools, inside the window']
          ].map(([k, v]) =>
            matches(q, k, v) ? (
              <div key={k}>
                <dt><kbd>{k}</kbd></dt>
                <dd>{v}</dd>
              </div>
            ) : null
          )}
        </dl>
      </Group>
    ),
    advanced: (
      <>
        <Group title="Your Prism folder" terms="folder files customize claude code theme layout">
          <Row label="Location" desc="Everything that makes Prism yours, as plain files. Edit them in Claude Code." stack>
            <CopyBlock display={config.configDir} value={config.configDir} />
          </Row>
          <Row label="Open it">
            <button className="ghost small" onClick={() => void prism.config.openFolder()}>Open Prism folder</button>
            <button className="ghost small" onClick={() => void prism.copy(`cd "${config.configDir}"; claude`)}>Copy Claude Code command</button>
          </Row>
          <Row label="Welcome tour" terms="onboarding">
            <button className="ghost small" onClick={() => go('prism://welcome')}>Take the tour again</button>
          </Row>
          <Row label="Reset everything" desc="Back to a fresh install: erases all data and settings. Keeps your Claude connection. (Temporary, for testing.)" terms="reset wipe erase factory clear all start over">
            <button className="ghost small danger" onClick={() => void prism.resetEverything()}>Reset Prism…</button>
          </Row>
        </Group>
        {config.errors.length > 0 && (
          <Group title="Problems in your Prism folder" terms="errors">
            <ul className="set-errors">{config.errors.map((e) => <li key={e} className="error">{e}</li>)}</ul>
          </Group>
        )}
      </>
    )
  }

  return (
    <Query.Provider value={q.trim()}>
      <div className="settings">
        <aside className="settings-nav" aria-label="Settings sections">
          <div className="settings-brand">
            <GearIcon size={20} />
            <h1>Settings</h1>
          </div>
          <nav>
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                className={!searching && s.id === current ? 'on' : ''}
                aria-current={!searching && s.id === current ? 'page' : undefined}
                onClick={() => {
                  setQ('')
                  go(`prism://settings/${s.id}`)
                }}
              >
                <s.Icon size={17} />
                {s.label}
              </button>
            ))}
          </nav>
          <div className="settings-foot">
            <button className="settings-out" onClick={() => go('prism://spaces')}>
              <GlobeIcon size={17} />
              <span>Virtual browsers</span>
              <ChevronRightIcon size={15} />
            </button>
          </div>
        </aside>
        <main className="settings-main">
          <div className="settings-search">
            <SearchIcon size={17} />
            <input value={q} placeholder="Search settings" aria-label="Search settings" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQ('')} />
          </div>
          <div className="settings-content">
            {searching ? (
              <SearchResults query={q.trim()} onClear={() => setQ('')}>
                {SECTIONS.map((s) => <div key={s.id}>{sections[s.id]}</div>)}
              </SearchResults>
            ) : (
              <>
                <h1 className="settings-title">{SECTIONS.find((s) => s.id === current)!.label}</h1>
                {sections[current]}
              </>
            )}
          </div>
        </main>
      </div>
    </Query.Provider>
  )
}

const MODELS: { id: string; label: string }[] = [
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (recommended)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
  { id: '', label: "Claude Code's default" }
]

function NotifySection({ config }: { config: PrismConfig }) {
  const { prism } = window
  const n = config.settings.notify
  const set = (patch: Partial<typeof n>): void => void prism.config.updateSettings({ notify: { ...n, ...patch } })
  const [topic, setTopic] = useState(n.ntfyTopic)
  return (
    <Group title="Alerts and phone" terms="notifications ntfy phone push price alerts" note="Price drops, finished workflows and security warnings.">
      <Row label="Windows notifications">
        <Toggle label="Windows notifications" on={n.desktop} onChange={(desktop) => set({ desktop })} />
      </Row>
      <Row
        label="Send to my phone"
        desc={<>Install the free <strong>ntfy</strong> app, subscribe to a topic name only you know, and enter it here.</>}
        stack
      >
        <div className="row">
          <input value={topic} onChange={(e) => setTopic(e.target.value.replace(/[^a-z0-9_-]/gi, ''))} placeholder="e.g. prism-7f3k2q" aria-label="ntfy topic" />
          <button className="ghost small" onClick={() => setTopic(`prism-${Math.random().toString(36).slice(2, 10)}`)}>Make one up</button>
          <button className="primary small" disabled={topic === n.ntfyTopic} onClick={() => set({ ntfyTopic: topic })}>Save</button>
          <button className="ghost small" disabled={!n.ntfyTopic} onClick={() => void prism.alerts.test(n.ntfyTopic).then(() => toast('Sent. Check your phone.')).catch((e: Error) => toast(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')))}>Send a test</button>
        </div>
      </Row>
    </Group>
  )
}

function SyncSection({ config, go }: { config: PrismConfig; go: (url: string) => void }) {
  const { prism } = window
  const st = config.settings.sync
  const [status, setStatus] = useState<{ passphrase: boolean; connected: boolean }>()
  const [pass, setPass] = useState('')
  const [busy, setBusy] = useState(false)
  const [update, setUpdate] = useState<{ state: string; version?: string; error?: string }>({ state: 'idle' })
  useEffect(() => {
    void prism.sync.status().then(setStatus)
    void prism.updates.status().then(setUpdate)
    return prism.updates.onChange(setUpdate)
  }, [])
  const set = (patch: Partial<typeof st>): void => void prism.config.updateSettings({ sync: { ...st, ...patch } })
  return (
    <>
      <Group title="Sync" terms="sync drive computers devices encrypted passphrase backup" note="Settings, bookmarks, workflows and widgets across your computers, through your Google Drive. Encrypted with your passphrase first.">
        {!status?.connected ? (
          <Row label="Connect Google first" desc="Sync uses a private folder in your Drive that only Prism can see.">
            <button className="primary small" onClick={() => go('prism://settings/google')}>Connect</button>
          </Row>
        ) : (
          <>
            <Row label="Passphrase" desc={status.passphrase ? 'Set. Use the same one on your other computers.' : 'At least 8 characters. Prism can’t recover it if you forget it.'}>
              <input type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder={status.passphrase ? 'Change passphrase' : 'Choose a passphrase'} aria-label="Sync passphrase" />
              <button className="ghost small" disabled={pass.length < 8} onClick={() => void prism.sync.setPassphrase(pass).then(() => { setPass(''); return prism.sync.status().then(setStatus) })}>Save</button>
            </Row>
            <Row label="Sync automatically" desc="Once a day, and when you press Sync now.">
              <Toggle label="Sync automatically" on={st.enabled} onChange={(enabled) => set({ enabled })} />
            </Row>
            <Row label="Include passwords" desc="Encrypted with your passphrase like everything else.">
              <Toggle label="Include passwords" on={st.includePasswords} onChange={(includePasswords) => set({ includePasswords })} />
            </Row>
            <Row label={st.lastSync ? `Last synced ${new Date(st.lastSync).toLocaleString()}` : 'Not synced yet'}>
              <button
                className="primary small"
                disabled={busy || !status.passphrase}
                onClick={() => {
                  setBusy(true)
                  prism.sync
                    .now()
                    .then((r) => toast(r.pulled ? 'Synced. Brought in changes from your other computer.' : 'Synced.'))
                    .catch((e: Error) => {
                      const msg = e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
                      if (/private folder in your Drive/.test(msg)) {
                        toast('Allow sync in the browser window that opens.')
                        void prism.google.connect(true).then((r) => r.error && toast(r.error))
                      } else toast(msg)
                    })
                    .finally(() => setBusy(false))
                }}
              >
                {busy ? 'Syncing…' : 'Sync now'}
              </button>
            </Row>
          </>
        )}
      </Group>
      <Group title="Updates" terms="update version auto-update feed">
        <Row label="Update address" desc="Where Prism checks for new versions (an electron-builder release folder)." terms="feed url">
          <Field label="Update address" value={config.settings.updates.feedUrl} placeholder="https://…" onSave={(feedUrl) => void prism.config.updateSettings({ updates: { feedUrl } })} />
        </Row>
        <Row label={update.state === 'ready' ? `Version ${update.version} is ready` : update.state === 'available' ? `Downloading ${update.version}…` : update.state === 'none' ? 'Prism is up to date' : update.state === 'error' ? 'Couldn’t check for updates' : 'Check for updates'} desc={update.error}>
          {update.state === 'ready' ? (
            <button className="primary small" onClick={() => void prism.updates.install()}>Restart to update</button>
          ) : (
            <button className="ghost small" disabled={!config.settings.updates.feedUrl || update.state === 'checking'} onClick={() => void prism.updates.check().then(setUpdate)}>
              {update.state === 'checking' ? 'Checking…' : 'Check now'}
            </button>
          )}
        </Row>
      </Group>
    </>
  )
}

/** A model menu, with "Other…" for any model id the user's account offers. */
function ModelPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const known = MODELS.some((m) => m.id === value)
  const [custom, setCustom] = useState(!known)
  return (
    <span className="model-picker">
      <select
        aria-label="Model"
        value={custom ? 'other' : value}
        onChange={(e) => {
          if (e.target.value === 'other') return setCustom(true)
          setCustom(false)
          onChange(e.target.value)
        }}
      >
        {MODELS.map((m) => (
          <option key={m.id || 'default'} value={m.id}>
            {m.label}
          </option>
        ))}
        <option value="other">Other…</option>
      </select>
      {custom && <Field label="Model id" value={known ? '' : value} placeholder="claude-…" onSave={(v) => v && onChange(v)} />}
    </span>
  )
}

/** Settings search: the matching groups, or a clear "nothing matches" with a way back. */
function SearchResults({ query, onClear, children }: { query: string; onClear: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [empty, setEmpty] = useState(false)
  useLayoutEffect(() => setEmpty(!box.current?.querySelector('.set-group, .shortcuts div')), [query])
  return (
    <>
      <div ref={box}>{children}</div>
      {empty ? (
        <div className="search-empty">
          <p>
            <strong>No settings match “{query}”.</strong>
          </p>
          <p className="muted">Try a word like password, theme, history, model or shortcut.</p>
          <button className="ghost small" onClick={onClear}>
            Clear search
          </button>
        </div>
      ) : (
        <p className="muted search-foot">Settings that match “{query}”.</p>
      )}
    </>
  )
}
