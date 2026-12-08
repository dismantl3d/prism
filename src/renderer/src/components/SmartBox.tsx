import { useEffect, useMemo, useRef, useState } from 'react'
import { mdToHtml } from '@shared/mdToHtml'
import type { MailAddress, MailBody, MailLevel, MailMessage, MailTask, MailTriage, PrismConfig, SmartboxState } from '@shared/types'
import { sanitizeHtml } from '../sanitize'
import { formatBytes } from '../state'
import { ClaudeButton } from './ClaudeButton'
import { Markdown } from './Markdown'
import { toast } from './Toasts'
import {
  ArchiveIcon,
  BackIcon,
  BoltIcon,
  BriefcaseIcon,
  CheckIcon,
  ClipIcon,
  CloseIcon,
  FlagIcon,
  ForwardIcon,
  GearIcon,
  InboxIcon,
  InfoIcon,
  MailIcon,
  MailOpenIcon,
  MinusIcon,
  PencilIcon,
  PlusIcon,
  ReloadIcon,
  ReplyIcon,
  ResizeIcon,
  SearchIcon,
  SendIcon,
  ShieldIcon,
  SparkIcon,
  StarIcon,
  TagIcon,
  TextSizeIcon,
  TrashIcon,
  UsersIcon
} from './icons'

type View = 'inbox' | 'priorities' | 'tasks' | 'starred' | 'sent' | 'spam' | 'search'
const VIEWS: View[] = ['inbox', 'priorities', 'tasks', 'starred', 'sent', 'spam']

/** A target: the Action Center. */
const TargetIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" />
  </svg>
)
const isErr = (x: unknown): x is { error: string } => Boolean(x && typeof x === 'object' && 'error' in x)

/** Same as the main process: deadlines that are close count for more. */
function urgency(t: MailTriage | undefined, now = Date.now()): number {
  if (!t) return 0
  let s = t.score
  if (t.due) {
    const left = t.due - now
    if (left < 0) s += 8
    else if (left < 2 * 3600_000) s += 22
    else if (left < 24 * 3600_000) s += 12
  }
  return Math.min(100, s)
}
const levelOf = (score: number): MailLevel => (score >= 80 ? 'critical' : score >= 60 ? 'high' : score >= 35 ? 'medium' : score >= 15 ? 'low' : 'none')
const LEVEL_LABEL: Record<MailLevel, string> = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', none: '' }
const SENDER_LABEL: Record<MailTriage['sender'], string> = { official: 'Official', work: 'Work', school: 'School', person: 'Person', service: 'Service', marketing: 'Marketing', unknown: '' }

function when(t: number): string {
  const d = new Date(t)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (now.getTime() - t < 6 * 86400_000) return d.toLocaleDateString([], { weekday: 'short' })
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}
function dueText(due: number, now = Date.now()): string {
  const left = due - now
  const abs = Math.abs(left)
  const h = Math.floor(abs / 3600_000)
  const m = Math.round((abs % 3600_000) / 60_000)
  const span = abs < 3600_000 ? `${m} min` : abs < 48 * 3600_000 ? `${h} h${m && h < 6 ? ` ${m} min` : ''}` : `${Math.round(abs / 86400_000)} days`
  return left < 0 ? `overdue by ${span}` : `due in ${span}`
}
const name = (a: MailAddress): string => a.name || a.email.split('@')[0]

const escText = (s: string): string => s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))

/** Shown when a trip to mail.google.com opened SmartBox instead (Settings → Apps). */
function FromGmail({ url }: { url: string }) {
  const { prism } = window
  return (
    <div className="sb-from-gmail" role="status">
      <MailIcon size={15} />
      <span>You went to Gmail, so Prism opened SmartBox.</span>
      <span className="spacer" />
      <button className="ghost small" onClick={() => void prism.smartbox.openGmail(url)}>Open Gmail instead</button>
      <button
        className="link small-text"
        onClick={() => void prism.config.get().then((c) => prism.config.updateSettings({ mail: { ...c.settings.mail, openGmailInSmartBox: false } })).then(() => prism.smartbox.openGmail(url))}
      >
        Always open Gmail
      </button>
    </div>
  )
}

/** prism://smartbox: email laid out like Gmail, sorted and summarized by Claude. Claude in the dock works with it (mail_* tools). */
export function SmartBox({
  config,
  go,
  onAsk,
  onDock,
  params
}: {
  config: PrismConfig
  go: (url: string) => void
  /** Send a request to Claude in the dock now. */
  onAsk: (text: string) => void
  /** Open the dock with a message started. */
  onDock?: (text: string) => void
  params?: URLSearchParams
}) {
  const { prism } = window
  const fromGmail = params?.get('from') === 'gmail' ? (params.get('url') ?? 'https://mail.google.com/mail/') : null
  // prism://smartbox?compose=1&to=…&su=…&body=… (from the launcher, or a Gmail compose link).
  const composeKey = params?.get('compose') === '1' ? params.toString() : ''
  const [st, setSt] = useState<SmartboxState>()
  const [view, setView] = useState<View>('inbox')
  const [tab, setTab] = useState<InboxTab>('primary')
  const [open, setOpen] = useState<string | null>(null)
  const [compose, setCompose] = useState<ComposeInit | null>(null)
  const [settings, setSettings] = useState(false)
  const [q, setQ] = useState('')
  const [extra, setExtra] = useState<MailMessage[]>([])
  const [loadingList, setLoadingList] = useState(false)
  const [, tick] = useState(0)

  useEffect(() => {
    void prism.smartbox.state().then(setSt)
    const off = prism.smartbox.onChange(setSt)
    // Countdowns and "x min ago" stay current.
    const t = setInterval(() => tick((n) => n + 1), 30_000)
    return () => {
      off()
      clearInterval(t)
    }
  }, [])

  // Sent, Starred and search come from the server.
  useEffect(() => {
    if (!st?.account || !['sent', 'starred'].includes(view)) return
    setLoadingList(true)
    void prism.smartbox
      .list(view as 'sent' | 'starred')
      .then((r) => setExtra(isErr(r) ? [] : r))
      .finally(() => setLoadingList(false))
  }, [view, st?.account?.address])

  useEffect(() => {
    if (!composeKey || !params) return
    const body = params.get('body') ?? ''
    const md = params.get('md')
    const orig = params.get('reply') ? st?.messages.find((m) => m.id === params.get('reply')) : undefined
    setCompose({
      to: parseList(params.get('to') ?? ''),
      cc: parseList(params.get('cc') ?? ''),
      subject: params.get('su') ?? '',
      html: md ? sanitizeHtml(mdToHtml(md)) : body ? `<p>${escText(body).replace(/\n/g, '<br>')}</p>` : '',
      replyTo: orig
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composeKey, Boolean(st)])
  const openKey = params?.get('open') ?? ''
  const viewKey = params?.get('view') ?? ''
  useEffect(() => {
    if (viewKey && (VIEWS as string[]).includes(viewKey)) setView(viewKey as View)
    if (openKey) {
      setView('inbox')
      setOpen(openKey)
    }
  }, [openKey, viewKey])
  // The dock's Claude knows which email "this email" is.
  useEffect(() => {
    void prism.smartbox.viewing(open)
    return () => void prism.smartbox.viewing(null)
  }, [open])

  const runSearch = (): void => {
    if (!q.trim()) return
    setView('search')
    setOpen(null)
    setLoadingList(true)
    void prism.smartbox
      .search(q.trim())
      .then((r) => (isErr(r) ? (toast(r.error), setExtra([])) : setExtra(r)))
      .finally(() => setLoadingList(false))
  }

  if (!st) return <div className="sb" />
  if (!st.account)
    return (
      <>
        {fromGmail && <FromGmail url={fromGmail} />}
        <Setup st={st} config={config} go={go} />
      </>
    )

  const tri = st.triage
  const inbox = st.messages.filter((m) => m.box === 'inbox')
  const spam = st.messages.filter((m) => m.box === 'spam')
  const byTab = (t: InboxTab): MailMessage[] => inbox.filter((m) => tabOf(m, tri[m.id]) === t)
  const openTasks = st.tasks.filter((t) => !t.done)
  const message = open ? [...st.messages, ...extra].find((m) => m.id === open) : undefined
  const counts = {
    inbox: byTab('primary').filter((m) => m.unread).length,
    priorities: actionItems(st).length,
    tasks: openTasks.length,
    spam: spam.length
  }
  const go2 = (v: View): void => {
    setView(v)
    setOpen(null)
  }
  const nav = (v: View, label: string, Icon: typeof MailIcon, n?: number, strong?: boolean) => (
    <button key={v} className={`sb-nav${view === v ? ' on' : ''}${strong && n ? ' has' : ''}`} onClick={() => go2(v)} aria-current={view === v ? 'page' : undefined}>
      <Icon size={18} />
      <span>{label}</span>
      {n ? <small>{n}</small> : null}
    </button>
  )
  const reply = (m: MailMessage, all = false, body?: string): void =>
    setCompose({
      to: [m.replyTo ?? m.from],
      cc: all ? [...m.to, ...m.cc].filter((a) => a.email !== st.account?.address && a.email !== m.from.email) : [],
      subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`,
      html: body ? `<p>${body.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;')).replace(/\n/g, '<br>')}</p>` : '',
      replyTo: m
    })
  const listFor = (): MailMessage[] =>
    view === 'inbox' ? byTab(tab) : view === 'spam' ? spam : extra
  const listTitle: Partial<Record<View, string>> = { starred: 'Starred', sent: 'Sent', spam: 'Spam', search: `Results for “${q}”` }

  return (
    <div className="sb">
      <aside className="sb-side">
        <div className="sb-brand">
          <MailIcon size={22} />
          <h1>SmartBox</h1>
        </div>
        <button className="sb-compose" onClick={() => setCompose({ to: [], cc: [], subject: '', html: '' })}>
          <PencilIcon size={18} /> Compose
        </button>
        <nav aria-label="Mailboxes">
          {nav('inbox', 'Inbox', InboxIcon, counts.inbox, true)}
          {nav('priorities', 'Action Center', TargetIcon, counts.priorities)}
          {nav('starred', 'Starred', StarIcon)}
          {nav('tasks', 'Tasks', CheckIcon, counts.tasks)}
          {nav('sent', 'Sent', SendIcon)}
          {nav('spam', 'Spam', ShieldIcon, counts.spam)}
        </nav>
      </aside>

      <main className="sb-main">
        {fromGmail && <FromGmail url={fromGmail} />}
        <header className="sb-top">
          <form
            className="sb-search"
            role="search"
            onSubmit={(e) => {
              e.preventDefault()
              runSearch()
            }}
          >
            <button type="submit" className="icon-button" aria-label="Search"><SearchIcon size={18} /></button>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search mail" aria-label="Search mail" />
            {view === 'search' && (
              <button type="button" className="icon-button" aria-label="Clear search" onClick={() => (setQ(''), go2('inbox'))}><CloseIcon size={16} /></button>
            )}
          </form>
          <span className="spacer" />
          <span className="sb-sync muted small-text" role="status">
            {st.syncing ? 'Syncing…' : st.error ? <span className="error-text">{st.error}</span> : st.loadingOlder ? `Bringing in older email… ${st.messages.filter((m) => m.box === 'inbox').length} so far` : st.lastSync ? `Updated ${when(st.lastSync)}` : ''}
          </span>
          <button className="icon-button" aria-label="Check for new mail" title="Check for new mail" disabled={st.syncing} onClick={() => void prism.smartbox.sync()}><ReloadIcon size={17} /></button>
          <button className="icon-button" aria-label="SmartBox settings" title="Settings" onClick={() => setSettings(true)}><GearIcon size={17} /></button>
          <ClaudeButton onDock={onDock} seed={message ? 'About this email: ' : 'About my email: '} />
          <span className="sb-me" title={st.account.address}>{(st.account.name || st.account.address).slice(0, 1).toUpperCase()}</span>
        </header>

        <div className="sb-content">
          {message ? (
            <Reader
              key={message.id}
              m={message}
              t={tri[message.id]}
              st={st}
              onClose={() => setOpen(null)}
              onReply={reply}
              onForward={(m, html) => setCompose({ to: [], cc: [], subject: /^fwd?:/i.test(m.subject) ? m.subject : `Fwd: ${m.subject}`, html })}
              go={go}
              onAsk={onAsk}
            />
          ) : view === 'priorities' ? (
            <ActionCenter st={st} onOpen={setOpen} onReply={reply} />
          ) : view === 'tasks' ? (
            <Tasks st={st} onOpen={(id) => (setView('inbox'), setOpen(id))} />
          ) : (
            <MailList
              key={`${view}:${tab}`}
              st={st}
              list={listFor()}
              loading={loadingList && view !== 'inbox' && view !== 'spam'}
              onOpen={setOpen}
              title={view === 'inbox' ? undefined : listTitle[view]}
              tabs={
                view === 'inbox'
                  ? INBOX_TABS.map((t) => ({ ...t, unread: byTab(t.id).filter((m) => m.unread).length, on: tab === t.id, pick: () => setTab(t.id) }))
                  : undefined
              }
              note={
                view === 'spam'
                  ? 'Spam and scams. Nothing here sends alerts. Open one and choose Not spam to move it back.'
                  : view === 'inbox' && tab === 'promotions'
                    ? 'Ads, deals, sponsorships and newsletters land here so Primary stays about people and things that need you.'
                    : undefined
              }
            />
          )}
        </div>
      </main>

      {compose && <Compose key={JSON.stringify([compose.subject, compose.to.length, compose.html.length])} init={compose} st={st} onClose={() => setCompose(null)} />}
      {settings && <Settings st={st} onClose={() => setSettings(false)} />}
    </div>
  )
}

type InboxTab = 'primary' | 'promotions' | 'social' | 'updates'
const INBOX_TABS: { id: InboxTab; label: string; Icon: typeof MailIcon }[] = [
  { id: 'primary', label: 'Primary', Icon: InboxIcon },
  { id: 'promotions', label: 'Promotions', Icon: TagIcon },
  { id: 'social', label: 'Social', Icon: UsersIcon },
  { id: 'updates', label: 'Updates', Icon: InfoIcon }
]

/** Which inbox tab a message belongs to. Anything Claude or the rules filtered out goes to Promotions. */
function tabOf(m: MailMessage, t?: MailTriage): InboxTab {
  if (t?.filtered || m.category === 'promotions') return 'promotions'
  if (m.category === 'social') return 'social'
  if (m.category === 'updates' || m.category === 'forums') return t && urgency(t) >= 60 ? 'primary' : 'updates'
  return 'primary'
}

// ---------- Not connected yet ----------

function Setup({ st, config, go }: { st: SmartboxState; config: PrismConfig; go: (url: string) => void }) {
  const { prism } = window
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(st.error)
  const [presets, setPresets] = useState<{ id: string; label: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number; help: string }[]>([])
  const [form, setForm] = useState({ preset: 'outlook', name: '', address: '', pass: '', imapHost: '', imapPort: 993, smtpHost: '', smtpPort: 587 })
  const [advanced, setAdvanced] = useState(false)
  useEffect(() => void prism.smartbox.presets().then(setPresets), [])
  const preset = presets.find((p) => p.id === form.preset)

  const gmail = async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    const r = await prism.smartbox.connectGmail()
    setBusy(false)
    if (isErr(r)) setError(r.error)
  }
  const imap = async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    const p = preset && form.preset !== 'other' ? preset : null
    const r = await prism.smartbox.connectImap({
      name: form.name || undefined,
      address: form.address.trim(),
      user: form.address.trim(),
      pass: form.pass,
      imapHost: p?.imapHost ?? form.imapHost,
      imapPort: p?.imapPort ?? form.imapPort,
      smtpHost: p?.smtpHost ?? form.smtpHost,
      smtpPort: p?.smtpPort ?? form.smtpPort
    })
    setBusy(false)
    if (isErr(r)) setError(/auth|login|credentials|password/i.test(r.error) ? `${r.error}. Use an app password, not your normal password.` : r.error)
  }

  return (
    <div className="sb-setup">
      <div className="sb-setup-head">
        <MailIcon size={28} />
        <h1>SmartBox</h1>
        <p>Your email, sorted by what needs you and when. SmartBox reads your mail on this computer, pulls out deadlines and actions, and keeps promotions and spam out of the way.</p>
      </div>
      {error && <p className="error-text sb-setup-error">{error}</p>}
      <div className="sb-setup-cards">
        <section className="card">
          <h2>Gmail</h2>
          {st.needs === 'google' ? (
            <>
              <p className="muted">Connect your Google account in Prism first. It's the same connection Briefcase uses for Drive.</p>
              <button className="primary" onClick={() => go('prism://settings/google')}>Set up Google</button>
            </>
          ) : (
            <>
              <p className="muted">
                {config.google.email ? <>Signed in as <strong>{config.google.email}</strong>. </> : null}
                Google will ask you to allow Prism to read and send your mail. Add the <code>gmail.modify</code> permission under Data Access in your Google Cloud project first.
              </p>
              <button className="primary" disabled={busy} onClick={() => void gmail()}>
                {busy ? 'Waiting for Google…' : 'Connect Gmail'}
              </button>
            </>
          )}
        </section>
        <section className="card">
          <h2>Other email</h2>
          <p className="muted">Outlook, Yahoo, iCloud and most others, with an app password from your provider.</p>
          <form
            className="sb-imap"
            onSubmit={(e) => {
              e.preventDefault()
              void imap()
            }}
          >
            <select value={form.preset} aria-label="Provider" onChange={(e) => setForm({ ...form, preset: e.target.value })}>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
            <input required type="email" placeholder="you@example.com" aria-label="Email address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            <input required type="password" placeholder="App password" aria-label="App password" value={form.pass} onChange={(e) => setForm({ ...form, pass: e.target.value })} />
            <input placeholder="Your name (for sent mail)" aria-label="Your name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            {(form.preset === 'other' || advanced) && (
              <div className="sb-imap-hosts">
                <input placeholder="IMAP server" aria-label="IMAP server" value={form.imapHost} onChange={(e) => setForm({ ...form, imapHost: e.target.value })} />
                <input type="number" aria-label="IMAP port" value={form.imapPort} onChange={(e) => setForm({ ...form, imapPort: Number(e.target.value) })} />
                <input placeholder="SMTP server" aria-label="SMTP server" value={form.smtpHost} onChange={(e) => setForm({ ...form, smtpHost: e.target.value })} />
                <input type="number" aria-label="SMTP port" value={form.smtpPort} onChange={(e) => setForm({ ...form, smtpPort: Number(e.target.value) })} />
              </div>
            )}
            <div className="row">
              <button className="primary" type="submit" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
              {form.preset !== 'other' && (
                <button type="button" className="link" onClick={() => setAdvanced((a) => !a)}>{advanced ? 'Hide servers' : 'Servers'}</button>
              )}
              {preset?.help && (
                <button type="button" className="link" onClick={() => void prism.tabs.create(preset.help)}>How to get an app password</button>
              )}
            </div>
            <small className="muted">The password is encrypted on this computer with Windows' protection and only used to reach your mail server.</small>
          </form>
        </section>
      </div>
    </div>
  )
}

// ---------- Action Center ----------

interface ActionItem {
  key: string
  title: string
  due?: number
  score: number
  m: MailMessage
  t: MailTriage
}

function actionItems(st: SmartboxState): ActionItem[] {
  const out: ActionItem[] = []
  const dismissed = new Set(st.dismissed)
  const taken = new Set(st.tasks.map((t) => t.mailId).filter(Boolean))
  for (const m of st.messages) {
    const t = st.triage[m.id]
    if (!t || t.filtered || m.box !== 'inbox' || t.phishing) continue
    if (Date.now() - m.date > 21 * 86400_000) continue
    const score = urgency(t)
    if (t.actions.length) {
      t.actions.forEach((a, i) => {
        const key = `${m.id}:${i}`
        if (!dismissed.has(key) && !taken.has(m.id) && score >= 35) out.push({ key, title: a.title, due: a.due ?? t.due, score, m, t })
      })
    } else if (score >= 60 && (m.unread || t.due) && !dismissed.has(m.id) && !taken.has(m.id)) {
      out.push({ key: m.id, title: t.kind === 'reply' ? `Reply to ${name(m.from)}` : t.summary || m.subject, due: t.due, score, m, t })
    }
  }
  return out.sort((a, b) => b.score - a.score || (a.due ?? Infinity) - (b.due ?? Infinity))
}

function ActionCenter({ st, onOpen, onReply }: { st: SmartboxState; onOpen: (id: string) => void; onReply: (m: MailMessage) => void }) {
  const { prism } = window
  const [range, setRange] = useState<'day' | 'week'>('day')
  const [digest, setDigest] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const items = actionItems(st)
  // Critical first, at the top; everything else to do is the list on the left, highest priority first.
  const critical = items.filter((a) => a.score >= 80)
  const todo = items.filter((a) => a.score < 80)
  const careful = st.messages.filter((m) => m.box === 'inbox' && st.triage[m.id]?.phishing && !st.dismissed.includes(`${m.id}:phish`))
  const tasks = st.tasks.filter((t) => !t.done).sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity))
  const deadlines = st.messages
    .map((m) => ({ m, t: st.triage[m.id] }))
    .filter((x) => x.t?.due && !x.t.filtered && x.t.due > Date.now() - 86400_000 && x.t.due < Date.now() + 8 * 86400_000)
    .sort((a, b) => a.t.due! - b.t.due!)
  const run = (): void => {
    setBusy(true)
    void prism.smartbox
      .digest(range)
      .then((r) => setDigest(isErr(r) ? `_${r.error}_` : r))
      .finally(() => setBusy(false))
  }
  useEffect(() => {
    if (st.settings.ai && st.messages.length) run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, st.lastSync])

  const done = (a: ActionItem): void => (void prism.smartbox.dismiss(a.key), toast('Marked done', { undo: () => void prism.smartbox.dismiss(a.key, true) }))
  const addTask = (a: ActionItem): void =>
    void prism.smartbox.addTask({ title: a.title, due: a.due, level: levelOf(a.score), mailId: a.m.id, from: name(a.m.from) }).then(() => toast('Added to Tasks'))

  return (
    <div className="sb-ac">
      <section className="sb-ac-critical" aria-label="Critical">
        <h2 className="sb-h2">
          <TargetIcon size={16} /> Critical now <small>{critical.length || ''}</small>
        </h2>
        {critical.length === 0 ? (
          <div className="sb-clear">
            <CheckIcon size={18} />
            <p>Nothing critical right now.</p>
          </div>
        ) : (
          <div className="sb-ac-crit-list">
            {critical.map((a) => (
              <article key={a.key} className="sb-ac-crit">
                <button className="sb-ac-crit-main" onClick={() => onOpen(a.m.id)}>
                  <span className="sb-chip l-critical">Critical</span>
                  {a.due && <span className={`sb-due${a.due - Date.now() < 2 * 3600_000 ? ' soon' : ''}`}>{dueText(a.due)}</span>}
                  <strong>{a.title}</strong>
                  <small>{name(a.m.from)} · {a.m.subject}</small>
                </button>
                <div className="sb-ac-crit-tools">
                  <button className="ghost small" onClick={() => onReply(a.m)}><ReplyIcon size={13} /> Reply</button>
                  <button className="ghost small" onClick={() => addTask(a)}>Add to tasks</button>
                  <button className="icon-button small" aria-label="Done" title="Done" onClick={() => done(a)}><CheckIcon size={14} /></button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className="sb-ac-cols">
        <aside className="sb-ac-todo" aria-label="To do from your email">
          <h2 className="sb-h2">To do <small>{todo.length + tasks.length || ''}</small></h2>
          {todo.length === 0 && tasks.length === 0 ? (
            <p className="muted small-text">Nothing else to do from your email.</p>
          ) : (
            <ul className="sb-actions">
              {todo.map((a) => {
                const level = levelOf(a.score)
                return (
                  <li key={a.key} className={`sb-act l-${level}`}>
                    <span className="sb-level" title={`${LEVEL_LABEL[level]} · score ${a.score}`} />
                    <div className="sb-act-main">
                      <button className="sb-act-title" onClick={() => onOpen(a.m.id)}>{a.title}</button>
                      <div className="sb-act-meta">
                        <span className={`sb-chip l-${level}`}>{LEVEL_LABEL[level]}</span>
                        {a.due && <span className={`sb-due${a.due - Date.now() < 2 * 3600_000 ? ' soon' : ''}`}>{dueText(a.due)}</span>}
                        <span>{name(a.m.from)}</span>
                      </div>
                    </div>
                    <div className="sb-act-tools">
                      <button className="icon-button small" aria-label="Reply" title="Reply" onClick={() => onReply(a.m)}><ReplyIcon size={13} /></button>
                      <button className="icon-button small" aria-label="Add to tasks" title="Add to tasks" onClick={() => addTask(a)}><PlusIcon size={13} /></button>
                      <button className="icon-button small" aria-label="Done" title="Done" onClick={() => done(a)}><CheckIcon size={13} /></button>
                    </div>
                  </li>
                )
              })}
              {tasks.map((t) => (
                <li key={t.id} className={`sb-act l-${t.level}`}>
                  <span className="sb-level" />
                  <div className="sb-act-main">
                    <span className="sb-act-title">{t.title}</span>
                    <div className="sb-act-meta">
                      <span className="sb-chip">Task</span>
                      {t.due && <span className={`sb-due${t.due - Date.now() < 2 * 3600_000 ? ' soon' : ''}`}>{dueText(t.due)}</span>}
                      {t.from && <span>{t.from}</span>}
                    </div>
                  </div>
                  <div className="sb-act-tools">
                    {t.mailId && <button className="icon-button small" aria-label="Open the email" title="Open the email" onClick={() => onOpen(t.mailId!)}><MailIcon size={13} /></button>}
                    <button className="icon-button small" aria-label="Done" title="Done" onClick={() => void prism.smartbox.updateTask(t.id, { done: true })}><CheckIcon size={13} /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <div className="sb-ac-main">
          <section className="sb-digest">
            <header>
              <SparkIcon size={15} />
              <h2>What's going on</h2>
              <div className="segmented small" role="radiogroup" aria-label="Range">
                <button role="radio" aria-checked={range === 'day'} className={range === 'day' ? 'on' : ''} onClick={() => setRange('day')}>Today</button>
                <button role="radio" aria-checked={range === 'week'} className={range === 'week' ? 'on' : ''} onClick={() => setRange('week')}>This week</button>
              </div>
              <span className="spacer" />
              {!st.settings.ai && <button className="ghost small" disabled={busy} onClick={run}>Summarize</button>}
            </header>
            {busy && !digest ? (
              <div className="sb-skel"><span className="skeleton" /><span className="skeleton" /><span className="skeleton" /></div>
            ) : digest ? (
              <div className={`sb-digest-text${busy ? ' stale' : ''}`}><Markdown text={digest} /></div>
            ) : (
              <p className="muted">A short briefing on what's been happening in your inbox.</p>
            )}
          </section>

          {careful.length > 0 && (
            <section className="sb-careful">
              <h2><ShieldIcon size={15} /> Be careful with these</h2>
              {careful.map((m) => (
                <div key={m.id} className={`sb-careful-row ${st.triage[m.id].phishing!.level}`}>
                  <button className="sb-careful-open" onClick={() => onOpen(m.id)}>
                    <strong>{name(m.from)}</strong> <span>{m.subject}</span>
                    <small>{st.triage[m.id].phishing!.why}</small>
                  </button>
                  <button className="ghost small" onClick={() => void prism.smartbox.change(m.id, { spam: true }).then(() => toast('Moved to spam'))}>Report spam</button>
                  <button className="ghost small" onClick={() => void prism.smartbox.dismiss(`${m.id}:phish`)}>It's fine</button>
                </div>
              ))}
            </section>
          )}

          {deadlines.length > 0 && (
            <section>
              <h2 className="sb-h2">Coming up</h2>
              <ul className="sb-deadlines">
                {deadlines.map(({ m, t }) => (
                  <li key={m.id}>
                    <button onClick={() => onOpen(m.id)}>
                      <time>{new Date(t.due!).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</time>
                      <span>{t.summary || m.subject}</span>
                      <small className="muted">{name(m.from)}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

// ---------- Lists ----------

const SHOW: { id: string; label: string; test: (m: MailMessage, t?: MailTriage) => boolean }[] = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'unread', label: 'Unread', test: (m) => m.unread },
  { id: 'needs', label: 'Needs you', test: (_m, t) => urgency(t) >= 60 },
  { id: 'reply', label: 'Needs a reply', test: (_m, t) => t?.kind === 'reply' || t?.kind === 'action' },
  { id: 'deadline', label: 'Has a deadline', test: (_m, t) => Boolean(t?.due) },
  { id: 'files', label: 'Has attachments', test: (m) => m.hasAttachments }
]

function MailList({
  st,
  list,
  loading,
  onOpen,
  title,
  tabs,
  note
}: {
  st: SmartboxState
  list: MailMessage[]
  loading?: boolean
  onOpen: (id: string) => void
  title?: string
  tabs?: { id: string; label: string; Icon: typeof MailIcon; unread: number; on: boolean; pick: () => void }[]
  note?: string
}) {
  const { prism } = window
  const [sort, setSort] = useState<'newest' | 'priority'>('newest')
  const [show, setShow] = useState('all')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const f = SHOW.find((x) => x.id === show)!
  const shown = useMemo(() => {
    const l = list.filter((m) => f.test(m, st.triage[m.id]))
    return sort === 'priority' ? [...l].sort((a, b) => urgency(st.triage[b.id]) - urgency(st.triage[a.id]) || b.date - a.date) : [...l].sort((a, b) => b.date - a.date)
  }, [list, st.triage, sort, show])
  const all = shown.length > 0 && shown.every((m) => picked.has(m.id))
  const some = picked.size > 0
  const bulk = async (change: Parameters<typeof prism.smartbox.change>[1], done: string): Promise<void> => {
    const ids = [...picked]
    setPicked(new Set())
    for (const id of ids) await prism.smartbox.change(id, change)
    toast(`${done}: ${ids.length}`)
  }
  const toggle = (id: string): void =>
    setPicked((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  return (
    <div className="sb-listwrap">
      {tabs && (
        <div className="sb-tabs" role="tablist" aria-label="Inbox categories">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={t.on} className={`sb-tab${t.on ? ' on' : ''}`} onClick={t.pick}>
              <t.Icon size={17} />
              <span>{t.label}</span>
              {t.unread > 0 && t.id !== 'primary' && <small>{t.unread} new</small>}
            </button>
          ))}
        </div>
      )}
      <div className="sb-toolbar">
        <input
          type="checkbox"
          aria-label={all ? 'Select none' : 'Select all'}
          checked={all}
          ref={(el) => {
            if (el) el.indeterminate = some && !all
          }}
          onChange={() => setPicked(all ? new Set() : new Set(shown.map((m) => m.id)))}
        />
        {some ? (
          <>
            <button className="icon-button" title="Archive" aria-label="Archive selected" onClick={() => void bulk({ archive: true }, 'Archived')}><ArchiveIcon size={16} /></button>
            <button className="icon-button" title="Report spam" aria-label="Report selected as spam" onClick={() => void bulk({ spam: true }, 'Moved to spam')}><FlagIcon size={16} /></button>
            <button className="icon-button" title="Delete" aria-label="Delete selected" onClick={() => void bulk({ trash: true }, 'Deleted')}><TrashIcon size={16} /></button>
            <button className="icon-button" title="Mark as read" aria-label="Mark selected as read" onClick={() => void bulk({ read: true }, 'Marked read')}><MailOpenIcon size={16} /></button>
            <span className="muted small-text">{picked.size} selected</span>
          </>
        ) : (
          title && <h2 className="sb-list-title">{title}</h2>
        )}
        <span className="spacer" />
        <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)} className="sb-select">
          {SHOW.map((x) => (
            <option key={x.id} value={x.id}>{x.label}</option>
          ))}
        </select>
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as 'newest' | 'priority')} className="sb-select">
          <option value="newest">Newest first</option>
          <option value="priority">Most important first</option>
        </select>
        <span className="muted small-text sb-range">{shown.length ? `1–${shown.length} of ${shown.length}` : ''}</span>
      </div>
      {note && <p className="sb-note">{note}</p>}
      {loading ? (
        <p className="muted sb-pad">Loading…</p>
      ) : shown.length === 0 ? (
        <div className="sb-empty">
          <InboxIcon size={28} />
          <p>{show === 'all' ? 'Nothing here.' : `No ${f.label.toLowerCase()} mail here.`}</p>
        </div>
      ) : (
        <ul className="sb-list">
          {shown.map((m) => {
            const t = st.triage[m.id]
            const level = levelOf(urgency(t))
            const loud = !t?.filtered && (level === 'critical' || level === 'high')
            return (
              <li key={m.id} className={`sb-row${m.unread ? ' unread' : ''}${picked.has(m.id) ? ' picked' : ''}`}>
                <input type="checkbox" aria-label={`Select ${m.subject}`} checked={picked.has(m.id)} onChange={() => toggle(m.id)} />
                <button
                  className={`sb-star${m.starred ? ' on' : ''}`}
                  aria-label={m.starred ? 'Unstar' : 'Star'}
                  aria-pressed={m.starred}
                  onClick={() => void prism.smartbox.change(m.id, { starred: !m.starred })}
                >
                  <StarIcon size={16} filled={m.starred} />
                </button>
                <button className="sb-row-main" onClick={() => onOpen(m.id)}>
                  <span className="sb-from">{m.box === 'sent' ? `To: ${m.to.map(name).join(', ')}` : name(m.from)}</span>
                  <span className="sb-line">
                    {loud && <span className={`sb-chip l-${level}`}>{LEVEL_LABEL[level]}</span>}
                    {t?.phishing && <span className="sb-chip warn">Careful</span>}
                    <span className="sb-subj">{m.subject || '(no subject)'}</span>
                    <span className="sb-snippet"> – {t?.by === 'claude' && t.summary ? t.summary : m.snippet}</span>
                  </span>
                  {m.hasAttachments && <ClipIcon size={14} />}
                  {t?.due && !t.filtered && t.due - Date.now() < 3 * 86400_000 && <span className={`sb-due${t.due - Date.now() < 2 * 3600_000 ? ' soon' : ''}`}>{dueText(t.due)}</span>}
                  <time dateTime={new Date(m.date).toISOString()}>{when(m.date)}</time>
                </button>
                <span className="sb-hover" aria-hidden={false}>
                  <button className="icon-button" title="Archive" aria-label="Archive" onClick={() => void prism.smartbox.change(m.id, { archive: true }).then(() => toast('Archived', { undo: () => void prism.smartbox.change(m.id, { inbox: true }) }))}><ArchiveIcon size={16} /></button>
                  <button className="icon-button" title="Delete" aria-label="Delete" onClick={() => void prism.smartbox.change(m.id, { trash: true }).then(() => toast('Deleted'))}><TrashIcon size={16} /></button>
                  <button className="icon-button" title={m.unread ? 'Mark as read' : 'Mark as unread'} aria-label={m.unread ? 'Mark as read' : 'Mark as unread'} onClick={() => void prism.smartbox.change(m.id, { read: m.unread })}>
                    {m.unread ? <MailOpenIcon size={16} /> : <MailIcon size={16} />}
                  </button>
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

// ---------- Reading ----------

function Reader({
  m,
  t,
  st,
  onClose,
  onReply,
  onForward,
  go,
  onAsk
}: {
  m: MailMessage
  t?: MailTriage
  st: SmartboxState
  onClose: () => void
  onReply: (m: MailMessage, all?: boolean, body?: string) => void
  onForward: (m: MailMessage, html: string) => void
  go: (url: string) => void
  onAsk: (text: string) => void
}) {
  const { prism } = window
  const [body, setBody] = useState<MailBody | null>(null)
  const [error, setError] = useState<string>()
  const [images, setImages] = useState(st.settings.loadImages)
  const [explain, setExplain] = useState<string | null>(null)
  const [explaining, setExplaining] = useState(false)
  const [replies, setReplies] = useState<string[] | null>(null)
  const [why, setWhy] = useState(false)

  useEffect(() => {
    void prism.smartbox.body(m.id).then((b) => (isErr(b) ? setError(b.error) : setBody(b)))
    if (m.unread) void prism.smartbox.change(m.id, { read: true })
  }, [m.id])

  const doc = useMemo(() => {
    if (!body) return ''
    const content = body.html ?? `<pre style="white-space:pre-wrap;font:inherit">${(body.text ?? '').replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))}</pre>`
    // No scripts, no forms, and pictures only when allowed (they can tell the sender you opened it).
    const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data: cid:${images ? ' https: http:' : ''}`
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank"><style>body{font:14px/1.55 'Segoe UI',system-ui,sans-serif;color:#1f2328;margin:16px;word-wrap:break-word}img{max-width:100%;height:auto}table{max-width:100%}a{color:#0b57d0}</style></head><body>${content}</body></html>`
  }, [body, images])

  const hasRemoteImages = Boolean(body?.html && /<img[^>]+src=["']?https?:/i.test(body.html))
  const level = t && !t.filtered ? levelOf(urgency(t)) : 'none'
  const forward = (): void =>
    onForward(
      m,
      `<p></p><p>---------- Forwarded message ----------<br>From: ${(m.from.name || '').replace(/[<>&]/g, '')} &lt;${m.from.email}&gt;<br>Subject: ${m.subject.replace(/[<>&]/g, '')}</p><blockquote>${(body?.text ?? '').replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;')).replace(/\n/g, '<br>')}</blockquote>`
    )

  return (
    <section className="sb-reader" aria-label="Email">
      <header className="sb-reader-bar">
        <button className="icon-button" aria-label="Back to the list" title="Back" onClick={onClose}><BackIcon size={18} /></button>
        <span className="sb-bar-sep" />
        <button className="icon-button" aria-label="Archive" title="Archive" onClick={() => void prism.smartbox.change(m.id, { archive: true }).then(() => (toast('Archived', { undo: () => void prism.smartbox.change(m.id, { inbox: true }) }), onClose()))}><ArchiveIcon size={17} /></button>
        {m.box === 'spam' || t?.filtered ? (
          <button className="ghost small" onClick={() => void prism.smartbox.change(m.id, { inbox: true }).then(() => toast('Moved to Primary'))}>Not spam</button>
        ) : (
          <button className="icon-button" aria-label="Report spam" title="Report spam" onClick={() => void prism.smartbox.change(m.id, { spam: true }).then(() => (toast('Moved to spam'), onClose()))}><FlagIcon size={17} /></button>
        )}
        <button className="icon-button" aria-label="Delete" title="Delete" onClick={() => void prism.smartbox.change(m.id, { trash: true }).then(() => (toast('Deleted'), onClose()))}><TrashIcon size={17} /></button>
        <span className="sb-bar-sep" />
        <button className="icon-button" aria-label="Mark as unread" title="Mark as unread" onClick={() => void prism.smartbox.change(m.id, { read: false }).then(onClose)}><MailIcon size={17} /></button>
        {t && t.actions[0] && (
          <button
            className="icon-button"
            aria-label="Add to tasks"
            title="Add to tasks"
            onClick={() => void prism.smartbox.addTask({ title: t.actions[0].title, due: t.actions[0].due ?? t.due, level: levelOf(urgency(t)), mailId: m.id, from: name(m.from) }).then(() => toast('Added to Tasks'))}
          >
            <CheckIcon size={17} />
          </button>
        )}
        <span className="spacer" />
        <button className="ghost small" onClick={() => onAsk(`Summarize the email id:${m.id} ("${m.subject.slice(0, 120)}") and tell me what it asks of me, by when.`)}>
          <SparkIcon size={13} /> Ask Claude
        </button>
        <button className="ghost small" onClick={() => onAsk(`Draft a short reply to the email id:${m.id} ("${m.subject.slice(0, 120)}") with mail_draft.`)}>
          <ReplyIcon size={13} /> Draft a reply
        </button>
        <button
          className="ghost small"
          title="Claude reads the email and puts its appointment, meeting or deadline on your calendar"
          onClick={() => {
            toast('Reading the email for a date…')
            void prism.calendar.fromEmail(m.id).then(async (s) => {
              if (!s) return toast('No specific date or appointment in this email.')
              if ('error' in s) return toast(s.error)
              const ev = await prism.calendar.add({ title: s.title, start: s.start, end: s.end, allDay: s.allDay, location: s.location, notes: [s.notes, `From email: ${s.subject} (${s.from})`].filter(Boolean).join('\n'), mailId: m.id })
              if ('error' in ev) return toast(ev.error)
              toast(`Added “${ev.title}” on ${new Date(ev.start).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', ...(ev.allDay ? {} : { hour: 'numeric', minute: '2-digit' }) })}`, { undo: () => void prism.calendar.remove(ev.id) })
            })
          }}
        >
          <CheckIcon size={13} /> Add to calendar
        </button>
      </header>

      <div className="sb-reader-scroll">
        <div className="sb-reader-head">
          <h2 className="sb-reader-subj">{m.subject || '(no subject)'}</h2>
          <span className="sb-label">{m.box === 'spam' ? 'Spam' : m.box === 'sent' ? 'Sent' : 'Inbox'}</span>
          {level !== 'none' && level !== 'low' && <span className={`sb-chip l-${level}`}>{LEVEL_LABEL[level]}</span>}
          {t?.due && !t.filtered && <span className={`sb-due${t.due - Date.now() < 2 * 3600_000 ? ' soon' : ''}`}>{dueText(t.due)}</span>}
        </div>

        <div className="sb-reader-from">
          <span className="sb-avatar" aria-hidden="true">{(m.from.name || m.from.email).slice(0, 1).toUpperCase()}</span>
          <div className="sb-from-text">
            <div>
              <strong>{m.from.name || m.from.email}</strong> <span className="muted small-text">&lt;{m.from.email}&gt;</span>
            </div>
            <div className="muted small-text">to {m.to.map(name).join(', ') || 'me'}{m.cc.length ? `, cc ${m.cc.map(name).join(', ')}` : ''}</div>
          </div>
          <span className="spacer" />
          <time className="muted small-text" dateTime={new Date(m.date).toISOString()} title={new Date(m.date).toLocaleString()}>
            {new Date(m.date).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
          </time>
          <button className={`sb-star${m.starred ? ' on' : ''}`} aria-label={m.starred ? 'Unstar' : 'Star'} aria-pressed={m.starred} onClick={() => void prism.smartbox.change(m.id, { starred: !m.starred })}>
            <StarIcon size={17} filled={m.starred} />
          </button>
          <button className="icon-button" aria-label="Reply" title="Reply" onClick={() => onReply(m)}><ReplyIcon size={17} /></button>
        </div>

        {t?.phishing && (
          <div className={`sb-phish ${t.phishing.level}`} role="alert">
            <ShieldIcon size={16} />
            <span><strong>{t.phishing.level === 'likely' ? 'This looks like a scam.' : 'Be careful with this email.'}</strong> {t.phishing.why}. Don't sign in or pay from its links.</span>
          </div>
        )}

        {st.settings.ai && t && !t.filtered && (
          <div className="sb-summary">
            <div className="sb-summary-head">
              <SparkIcon size={14} />
              <strong>Summary</strong>
              <span className="spacer" />
              <button className="link small-text" onClick={() => setWhy((w) => !w)}>{why ? 'Hide' : 'Why this priority?'}</button>
            </div>
            {explain ? <Markdown text={explain} /> : <p>{t.summary || m.snippet}</p>}
            {why && (
              <ul className="sb-why">
                {t.reasons.map((r) => <li key={r}>{r}</li>)}
                <li className="muted">Score {urgency(t)} of 100{t.by === 'claude' ? ', sorted by Claude' : ', sorted by rules'}</li>
              </ul>
            )}
            <div className="sb-summary-tools">
              {!explain && (
                <button
                  className="chip button"
                  disabled={explaining}
                  onClick={() => {
                    setExplaining(true)
                    void prism.smartbox.explain(m.id).then((r) => setExplain(isErr(r) ? `_${r.error}_` : r)).finally(() => setExplaining(false))
                  }}
                >
                  {explaining ? 'Reading…' : 'More detail'}
                </button>
              )}
              {!replies && <button className="chip button" onClick={() => void prism.smartbox.replies(m.id).then((r) => setReplies(isErr(r) ? [] : r))}>Suggest replies</button>}
            </div>
            {replies && (
              <div className="sb-replies">
                {replies.length === 0 && <span className="muted">No suggestions.</span>}
                {replies.map((r) => (
                  <button key={r} className="sb-reply-chip" onClick={() => onReply(m, false, r)}>{r}</button>
                ))}
              </div>
            )}
          </div>
        )}

        {hasRemoteImages && !images && (
          <div className="sb-images">
            Pictures are hidden so the sender can't tell you opened this.
            <button className="link" onClick={() => setImages(true)}>Show pictures</button>
          </div>
        )}
        {error ? <p className="error-text">{error}</p> : !body ? <p className="muted sb-pad">Loading…</p> : <iframe className="sb-body" title={m.subject} sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} />}
        {body && body.attachments.length > 0 && (
          <div className="sb-attach">
            <h3 className="muted small-text">{body.attachments.length} attachment{body.attachments.length === 1 ? '' : 's'}</h3>
            <div className="sb-attach-grid">
              {body.attachments.map((a) => (
                <div key={a.id} className="sb-attach-item">
                  <ClipIcon size={16} />
                  <span className="sb-attach-name" title={a.name}>{a.name}</span>
                  <small className="muted">{formatBytes(a.size)}</small>
                  <button
                    className="icon-button small"
                    title="Save to Briefcase"
                    aria-label={`Save ${a.name} to Briefcase`}
                    onClick={() =>
                      void prism.smartbox.saveAttachment(m.id, a.id, a.name, a.mime).then((r) =>
                        isErr(r) ? toast(r.error) : (toast('Saved to Briefcase'), go(`prism://briefcase/file/${r}`))
                      )
                    }
                  >
                    <BriefcaseIcon size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="sb-reply-bar">
          <button className="sb-pill" onClick={() => onReply(m)}><ReplyIcon size={15} /> Reply</button>
          {m.to.length + m.cc.length > 1 && <button className="sb-pill" onClick={() => onReply(m, true)}><ReplyIcon size={15} /> Reply all</button>}
          <button className="sb-pill" onClick={forward}><ForwardIcon size={15} /> Forward</button>
        </div>
      </div>
    </section>
  )
}

// ---------- Tasks ----------

function Tasks({ st, onOpen }: { st: SmartboxState; onOpen: (mailId: string) => void }) {
  const { prism } = window
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const now = Date.now()
  const endOfDay = new Date(new Date().setHours(23, 59, 59, 999)).getTime()
  const groups: { label: string; list: MailTask[] }[] = [
    { label: 'Overdue', list: st.tasks.filter((t) => !t.done && t.due && t.due < now) },
    { label: 'Today', list: st.tasks.filter((t) => !t.done && t.due && t.due >= now && t.due <= endOfDay) },
    { label: 'Upcoming', list: st.tasks.filter((t) => !t.done && t.due && t.due > endOfDay).sort((a, b) => a.due! - b.due!) },
    { label: 'No date', list: st.tasks.filter((t) => !t.done && !t.due) },
    { label: 'Done', list: st.tasks.filter((t) => t.done).slice(0, 20) }
  ]
  return (
    <div className="sb-tasks">
      <form
        className="sb-task-add"
        onSubmit={(e) => {
          e.preventDefault()
          if (!title.trim()) return
          void prism.smartbox.addTask({ title: title.trim(), due: due ? new Date(due).getTime() : undefined })
          setTitle('')
          setDue('')
        }}
      >
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a task" aria-label="New task" />
        <input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due" />
        <button className="primary small" type="submit" disabled={!title.trim()}>Add</button>
      </form>
      {st.tasks.length === 0 && <p className="muted sb-pad">Add tasks yourself, or from the Action Center and emails.</p>}
      {groups.map(
        (g) =>
          g.list.length > 0 && (
            <section key={g.label}>
              <h3 className={`sb-task-h ${g.label === 'Overdue' ? 'bad' : ''}`}>{g.label}</h3>
              <ul className="sb-task-list">
                {g.list.map((t) => (
                  <li key={t.id} className={t.done ? 'done' : ''}>
                    <button className="plan-check" role="checkbox" aria-checked={t.done} aria-label={t.title} onClick={() => void prism.smartbox.updateTask(t.id, { done: !t.done })}>
                      {t.done && <CheckIcon size={12} />}
                    </button>
                    <span className={`sb-level l-${t.level}`} />
                    <span className="sb-task-title">{t.title}</span>
                    {t.from && <small className="muted">{t.from}</small>}
                    {t.due && !t.done && <span className={`sb-due${t.due - now < 2 * 3600_000 ? ' soon' : ''}`}>{dueText(t.due)}</span>}
                    {t.mailId && <button className="link small-text" onClick={() => onOpen(t.mailId!)}>Email</button>}
                    <button className="icon-button small" aria-label="Delete task" onClick={() => void prism.smartbox.removeTask(t.id)}><TrashIcon size={12} /></button>
                  </li>
                ))}
              </ul>
            </section>
          )
      )}
    </div>
  )
}

// ---------- Compose ----------

interface ComposeInit {
  to: MailAddress[]
  cc: MailAddress[]
  subject: string
  html: string
  replyTo?: MailMessage
}

const parseList = (s: string): MailAddress[] =>
  s
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const m = /^(.*?)\s*<([^>]+)>$/.exec(x)
      return m ? { name: m[1].replace(/"/g, '').trim(), email: m[2].trim() } : { name: '', email: x }
    })
const showList = (l: MailAddress[]): string => l.map((a) => (a.name ? `${a.name} <${a.email}>` : a.email)).join(', ')

function Compose({ init, st, onClose }: { init: ComposeInit; st: SmartboxState; onClose: () => void }) {
  const { prism } = window
  const [to, setTo] = useState(showList(init.to))
  const [cc, setCc] = useState(showList(init.cc))
  const [showCc, setShowCc] = useState(init.cc.length > 0)
  const [subject, setSubject] = useState(init.subject)
  const [ask, setAsk] = useState('')
  const [tone, setTone] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [helper, setHelper] = useState(false)
  const [formatting, setFormatting] = useState(false)
  const [min, setMin] = useState(false)
  const [big, setBig] = useState(false)
  const editor = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (editor.current) editor.current.innerHTML = init.html
    if (init.to.length) editor.current?.focus()
  }, [])
  // People you've emailed with, for To suggestions.
  const people = useMemo(() => {
    const seen = new Map<string, MailAddress>()
    for (const m of st.messages) for (const a of [m.from, ...m.to]) if (a.email && a.email !== st.account?.address && !st.triage[m.id]?.filtered) seen.set(a.email, a)
    return [...seen.values()].slice(0, 300)
  }, [st.messages])

  const ai = async (instructions: string): Promise<void> => {
    setBusy(instructions)
    const draft = editor.current?.innerText.trim() ?? ''
    const r = await prism.smartbox.write({ instructions, draft: draft || undefined, replyTo: init.replyTo?.id, tone: tone || undefined })
    setBusy(null)
    if (isErr(r)) return toast(r.error)
    if (editor.current) editor.current.innerHTML = r.html
    if (r.subject && !subject.trim()) setSubject(r.subject)
  }
  const send = async (): Promise<void> => {
    const html = editor.current?.innerHTML ?? ''
    const text = editor.current?.innerText ?? ''
    const quoted = init.replyTo ? `<br><div class="quote">On ${new Date(init.replyTo.date).toLocaleString()}, ${init.replyTo.from.name || init.replyTo.from.email} wrote:</div>` : ''
    setBusy('send')
    const r = await prism.smartbox.send({
      to: parseList(to),
      cc: showCc ? parseList(cc) : [],
      subject: subject.trim() || '(no subject)',
      html: `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px">${html}${quoted}</div>`,
      text,
      inReplyTo: init.replyTo?.messageId,
      references: init.replyTo?.references,
      threadId: init.replyTo?.threadId
    })
    setBusy(null)
    if (isErr(r)) return toast(r.error)
    toast('Message sent')
    onClose()
  }
  const fmt = (cmd: string, value?: string): void => {
    editor.current?.focus()
    document.execCommand(cmd, false, value)
  }
  const title = init.replyTo ? `Re: ${init.replyTo.subject}` : subject.trim() || 'New message'

  return (
    <div className={`sb-compose-win${min ? ' min' : ''}${big ? ' big' : ''}`} role="dialog" aria-label={title}>
      <header onClick={() => min && setMin(false)}>
        <strong>{title}</strong>
        <span className="spacer" />
        <button className="icon-button small" aria-label={min ? 'Restore' : 'Minimize'} onClick={(e) => (e.stopPropagation(), setMin((v) => !v))}><MinusIcon size={14} /></button>
        <button className="icon-button small" aria-label={big ? 'Exit full screen' : 'Full screen'} onClick={(e) => (e.stopPropagation(), setBig((v) => !v), setMin(false))}><ResizeIcon size={13} /></button>
        <button className="icon-button small" aria-label="Close" onClick={(e) => (e.stopPropagation(), onClose())}><CloseIcon size={14} /></button>
      </header>
      {!min && (
        <>
          <div className="sb-field">
            <label htmlFor="sb-to">To</label>
            <input id="sb-to" list="sb-people" value={to} onChange={(e) => setTo(e.target.value)} autoFocus={!init.to.length} />
            {!showCc && <button className="link small-text" onClick={() => setShowCc(true)}>Cc</button>}
            <datalist id="sb-people">
              {people.map((p) => (
                <option key={p.email} value={p.name ? `${p.name} <${p.email}>` : p.email} />
              ))}
            </datalist>
          </div>
          {showCc && (
            <div className="sb-field">
              <label htmlFor="sb-cc">Cc</label>
              <input id="sb-cc" list="sb-people" value={cc} onChange={(e) => setCc(e.target.value)} />
            </div>
          )}
          <div className="sb-field">
            <input aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" />
          </div>
          <div className="sb-editor" ref={editor} contentEditable suppressContentEditableWarning aria-label="Message body" role="textbox" aria-multiline="true" />

          {helper && (
            <div className="sb-helper">
              <form
                className="sb-ai-ask"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (ask.trim()) void ai(ask.trim()).then(() => setAsk(''))
                }}
              >
                <SparkIcon size={15} />
                <input autoFocus value={ask} onChange={(e) => setAsk(e.target.value)} placeholder={init.replyTo ? 'What should the reply say? e.g. "yes, Thursday works"' : 'What should Claude write? e.g. "ask Sam to move the meeting to Friday"'} aria-label="Ask Claude to write" />
                <select aria-label="Tone" value={tone} onChange={(e) => setTone(e.target.value)}>
                  <option value="">Natural</option>
                  <option value="formal and polite">Formal</option>
                  <option value="warm and friendly">Friendly</option>
                  <option value="brief and direct">Brief</option>
                  <option value="apologetic">Apologetic</option>
                </select>
                <button className="primary small" type="submit" disabled={!ask.trim() || busy !== null}>{busy && busy !== 'send' && !busy.startsWith('Rewrite') ? 'Writing…' : 'Create'}</button>
              </form>
              <div className="sb-helper-chips">
                {['Shorter', 'Friendlier', 'More formal', 'Fix grammar'].map((x) => (
                  <button key={x} className="chip button" disabled={busy !== null} onClick={() => void ai(`Rewrite the draft: ${x.toLowerCase()}. Keep the meaning.`)}>
                    {busy === `Rewrite the draft: ${x.toLowerCase()}. Keep the meaning.` ? 'Rewriting…' : x}
                  </button>
                ))}
              </div>
            </div>
          )}

          {formatting && (
            <div className="sb-fmt" role="toolbar" aria-label="Formatting">
              <button className="fmt" aria-label="Bold" onMouseDown={(e) => e.preventDefault()} onClick={() => fmt('bold')}><b>B</b></button>
              <button className="fmt" aria-label="Italic" onMouseDown={(e) => e.preventDefault()} onClick={() => fmt('italic')}><i>I</i></button>
              <button className="fmt" aria-label="Underline" onMouseDown={(e) => e.preventDefault()} onClick={() => fmt('underline')}><u>U</u></button>
              <button className="fmt" aria-label="Bulleted list" onMouseDown={(e) => e.preventDefault()} onClick={() => fmt('insertUnorderedList')}>•</button>
              <button className="fmt" aria-label="Numbered list" onMouseDown={(e) => e.preventDefault()} onClick={() => fmt('insertOrderedList')}>1.</button>
              <button
                className="fmt"
                aria-label="Insert link"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const url = prompt('Link address')
                  if (url && /^https?:\/\//.test(url)) fmt('createLink', url)
                }}
              >
                Link
              </button>
              <button className="fmt" aria-label="Remove formatting" onMouseDown={(e) => e.preventDefault()} onClick={() => fmt('removeFormat')}>Tx</button>
            </div>
          )}

          <footer>
            <button className="sb-send" disabled={busy !== null || !to.trim()} onClick={() => void send()}>
              {busy === 'send' ? 'Sending…' : 'Send'}
            </button>
            <button className={`icon-button${formatting ? ' on' : ''}`} aria-label="Formatting options" title="Formatting options" aria-pressed={formatting} onClick={() => setFormatting((v) => !v)}><TextSizeIcon size={17} /></button>
            <button className={`sb-helpme${helper ? ' on' : ''}`} aria-pressed={helper} onClick={() => setHelper((v) => !v)}><SparkIcon size={14} /> Help me write</button>
            <span className="spacer" />
            <span className="muted small-text sb-from-addr" title={st.account?.address}>{st.account?.address}</span>
            <button className="icon-button" aria-label="Discard draft" title="Discard draft" onClick={() => (editor.current?.innerText.trim() && !confirm('Discard this draft?') ? undefined : onClose())}><TrashIcon size={16} /></button>
          </footer>
        </>
      )}
    </div>
  )
}

// ---------- Settings ----------

function Settings({ st, onClose }: { st: SmartboxState; onClose: () => void }) {
  const { prism } = window
  const s = st.settings
  const [vip, setVip] = useState('')
  const [mute, setMute] = useState('')
  const [learning, setLearning] = useState(false)
  const learned = Object.entries(st.learned ?? {}).sort((a, b) => Math.abs(b[1].delta) - Math.abs(a[1].delta))
  const groupName = (key: string): string => {
    const [type, value] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
    return type === 'kind' ? `“${value}” emails` : type === 'domain' ? `Email from ${value}` : `Email from ${value}`
  }
  const toggle = (k: 'ai' | 'alertCritical' | 'loadImages' | 'learn', label: string, desc: string) => (
    <div className="set-row">
      <div className="set-label">
        <span>{label}</span>
        <small>{desc}</small>
      </div>
      <button role="switch" aria-checked={s[k] !== false} aria-label={label} className={`toggle${s[k] !== false ? ' on' : ''}`} onClick={() => void prism.smartbox.settings({ [k]: s[k] === false })}>
        <span />
      </button>
    </div>
  )
  const list = (key: 'vip' | 'muted', value: string, set: (v: string) => void, label: string, placeholder: string) => (
    <div className="sb-set-list">
      <h3>{label}</h3>
      <div className="chip-list">
        {s[key].map((x) => (
          <button key={x} className="chip button" onClick={() => void prism.smartbox.settings({ [key]: s[key].filter((y) => y !== x) })}>{x} ×</button>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim()) void prism.smartbox.settings({ [key]: [...new Set([...s[key], value.trim().toLowerCase()])] })
          set('')
        }}
      >
        <input value={value} onChange={(e) => set(e.target.value)} placeholder={placeholder} aria-label={label} />
        <button className="ghost small" type="submit">Add</button>
      </form>
    </div>
  )
  return (
    <div className="bc-drive-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bc-drive sb-settings" role="dialog" aria-label="SmartBox settings">
        <header>
          <h2>SmartBox settings</h2>
          <span className="spacer" />
          <button className="icon-button small" aria-label="Close" onClick={onClose}><CloseIcon size={14} /></button>
        </header>
        <div className="sb-settings-body">
          <div className="set-card">
            {toggle('ai', 'Sort and summarize with Claude', 'Claude sees senders, subjects and short previews of new mail (one small request per 25 emails). Off: rules only.')}
            {toggle('alertCritical', 'Alert me about critical mail', 'A Windows notification (and your phone, if set up) when something urgent arrives.')}
            {toggle('loadImages', 'Show pictures in emails', 'Off by default: pictures can tell senders you opened their email.')}
          </div>
          <div className="set-card sb-learn">
            {toggle('learn', 'Learn from how I handle email', "SmartBox watches what you open, answer, finish or archive unread, and raises or lowers each kind of email's priority to match. Claude reviews the pattern about once a day. It stays on this computer.")}
            {s.learn !== false && (
              <div className="sb-learn-body">
                <p className="muted small-text">
                  Watched {st.watched ?? 0} emails{st.learnedAt ? ` · last looked ${new Date(st.learnedAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ' · needs a few days of mail first'}.
                </p>
                {learned.length > 0 ? (
                  <ul className="sb-learned">
                    {learned.map(([key, a]) => (
                      <li key={key}>
                        <span className={`sb-chip ${a.delta > 0 ? 'l-high' : 'l-low'}`}>{a.delta > 0 ? `+${a.delta}` : a.delta}</span>
                        <span>
                          <strong>{groupName(key)}</strong>
                          <small>{a.why} · {a.n} emails</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted small-text">No changes yet: priorities follow the starting rules until there's enough to go on.</p>
                )}
                <div className="row">
                  <button className="ghost small" disabled={learning} onClick={() => (setLearning(true), void prism.smartbox.learn().finally(() => setLearning(false)))}>
                    {learning ? 'Looking…' : 'Learn now'}
                  </button>
                  {learned.length > 0 && (
                    <button className="ghost small" onClick={() => void prism.smartbox.forgetLearning(false)}>Reset changes</button>
                  )}
                  <button className="link small-text" onClick={() => confirm('Forget everything SmartBox learned, including what you did with past emails?') && void prism.smartbox.forgetLearning(true)}>Forget history</button>
                </div>
              </div>
            )}
          </div>
          {list('vip', vip, setVip, 'Always important', 'name@example.com or example.com')}
          {list('muted', mute, setMute, 'Always filter', 'newsletter@shop.com or shop.com')}
          <div className="row">
            <button className="ghost small danger" onClick={() => confirm('Disconnect this account from SmartBox? Mail stays in your account; SmartBox forgets it.') && void prism.smartbox.disconnect().then(onClose)}>
              Disconnect {st.account?.address}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
