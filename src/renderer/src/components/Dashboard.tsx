import { useEffect, useState, type ReactNode } from 'react'
import type { AlertEvent, CalEvent, DashboardCard, DashboardLayout, FlowRun, MailTriage, PrismConfig, SmartboxState, Tracker } from '@shared/types'
import { Markdown } from './Markdown'
import { BoltIcon, CheckIcon, ChevronDownIcon, CloseIcon, LearnIcon, MailIcon, PencilIcon, SparkIcon, TagIcon, TrashIcon } from './icons'

const BUILTIN: { id: string; title: string }[] = [
  { id: 'needs-you', title: 'Needs you' },
  { id: 'tasks', title: 'Tasks' },
  { id: 'coming-up', title: 'Coming up' },
  { id: 'tracking', title: 'Prices and alerts' },
  { id: 'learning', title: 'Learning' },
  { id: 'runs', title: 'Workflows' }
]
const EMPTY: DashboardLayout = { hidden: [], order: [], cards: [] }

function urgency(t: MailTriage | undefined, now = Date.now()): number {
  if (!t) return 0
  let s = t.score
  if (t.due) {
    const left = t.due - now
    s += left < 0 ? 8 : left < 2 * 3600_000 ? 22 : left < 24 * 3600_000 ? 12 : 0
  }
  return Math.min(100, s)
}
function dueText(due: number, now = Date.now()): string {
  const left = due - now
  const h = Math.round(Math.abs(left) / 3600_000)
  const span = h < 1 ? `${Math.max(1, Math.round(Math.abs(left) / 60_000))} min` : h < 48 ? `${h} h` : `${Math.round(h / 24)} days`
  return left < 0 ? `overdue by ${span}` : `due in ${span}`
}

/** An added card: fixed Markdown, or a read-only workflow's output, refreshed every 5 minutes. */
function CustomBody({ card }: { card: DashboardCard }) {
  const [out, setOut] = useState<{ text?: string; error?: string } | null>(null)
  useEffect(() => {
    if (!card.flow) return
    let live = true
    const load = (): void =>
      void window.prism.widgets
        .runFlow(card.flow!, card.input ?? '', 300)
        .then((r) => live && setOut({ text: r.output, error: r.error }))
        .catch((e: Error) => live && setOut({ error: e.message }))
    load()
    const t = setInterval(load, 5 * 60_000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [card.flow, card.input])
  if (!card.flow) return <Markdown text={card.body ?? ''} />
  if (!out) return <p className="muted">Loading…</p>
  return out.error ? <p className="error-text">{out.error}</p> : <Markdown text={out.text ?? ''} />
}

/**
 * Prism Dashboard: what needs the user now (mail that needs them, tasks, deadlines, price drops,
 * study plans, workflows), plus cards they or Claude added. Customize hides, reorders and removes.
 */
export function Dashboard({
  config,
  live,
  go,
  onAsk
}: {
  config: PrismConfig
  live: { runs: FlowRun[]; trackers: Tracker[]; alerts: AlertEvent[] }
  go: (url: string) => void
  onAsk: (text: string) => void
}) {
  const { prism } = window
  const [sb, setSb] = useState<SmartboxState>()
  const [editing, setEditing] = useState(false)
  const [idea, setIdea] = useState('')
  const [cal, setCal] = useState<CalEvent[]>([])
  useEffect(() => {
    void prism.smartbox.state().then(setSb)
    const loadCal = (): void => void prism.calendar.list(Date.now() - 3600_000, Date.now() + 8 * 86400_000).then((r) => Array.isArray(r) && setCal(r))
    loadCal()
    const offs = [prism.smartbox.onChange(setSb), prism.calendar.onChange(loadCal)]
    return () => offs.forEach((off) => off())
  }, [])
  const dash = config.layout.dashboard ?? EMPTY
  const save = (patch: Partial<DashboardLayout>): void => void prism.config.updateLayout({ dashboard: { ...dash, ...patch } })

  const now = Date.now()
  const inbox = sb?.messages.filter((m) => m.box === 'inbox' && now - m.date < 21 * 86400_000) ?? []
  const dismissed = new Set(sb?.dismissed ?? [])
  const needs = inbox
    .map((m) => ({ m, t: sb!.triage[m.id] }))
    .filter((x) => x.t && !x.t.filtered && (urgency(x.t) >= 60 || x.t.phishing) && !dismissed.has(x.m.id))
    .sort((a, b) => urgency(b.t) - urgency(a.t))
    .slice(0, 6)
  const tasks = (sb?.tasks ?? []).filter((t) => !t.done).sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity))
  const coming = [
    ...cal.filter((e) => e.end > now).map((e) => ({ key: e.id, when: e.start, what: e.allDay ? e.title : `${e.title}${e.location ? ` · ${e.location}` : ''}`, open: () => go(`prism://calendar?date=${new Date(e.start).toISOString().slice(0, 10)}`) })),
    ...inbox.filter((m) => sb!.triage[m.id]?.due && !sb!.triage[m.id].filtered).map((m) => ({ key: m.id, when: sb!.triage[m.id].due!, what: sb!.triage[m.id].summary || m.subject, open: () => go(`prism://smartbox?open=${encodeURIComponent(m.id)}`) })),
    ...tasks.filter((t) => t.due).map((t) => ({ key: t.id, when: t.due!, what: t.title, open: () => go('prism://smartbox?view=tasks') }))
  ]
    .filter((x) => x.when > now - 86400_000 && x.when < now + 8 * 86400_000)
    .sort((a, b) => a.when - b.when)
    .slice(0, 8)
  const drops = live.trackers.filter((t) => t.history.length > 1 && t.history[t.history.length - 1].price < t.history[t.history.length - 2].price)

  const builtins: Record<string, { icon: ReactNode; body: ReactNode; count?: number; more?: () => void }> = {
    'needs-you': {
      icon: <MailIcon size={15} />,
      count: needs.length,
      more: () => go('prism://smartbox?view=priorities'),
      body: !sb?.account ? (
        <p className="muted">
          Connect your email in <button className="link" onClick={() => go('prism://smartbox')}>SmartBox</button> to see what needs you here.
        </p>
      ) : needs.length === 0 ? (
        <p className="dash-clear"><CheckIcon size={15} /> Nothing urgent in your email.</p>
      ) : (
        <ul className="dash-list">
          {needs.map(({ m, t }) => (
            <li key={m.id}>
              <button className="dash-row" onClick={() => go(`prism://smartbox?open=${encodeURIComponent(m.id)}`)}>
                <span className={`sb-chip ${t.phishing ? 'warn' : `l-${urgency(t) >= 80 ? 'critical' : 'high'}`}`}>{t.phishing ? 'Careful' : urgency(t) >= 80 ? 'Critical' : 'High'}</span>
                <span className="dash-row-main">
                  <strong>{t.summary || m.subject}</strong>
                  <small>{m.from.name || m.from.email}{t.due ? ` · ${dueText(t.due)}` : ''}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )
    },
    tasks: {
      icon: <CheckIcon size={15} />,
      count: tasks.length,
      more: () => go('prism://smartbox?view=tasks'),
      body:
        tasks.length === 0 ? (
          <p className="muted">No open tasks. Tasks from your email and the ones you add in SmartBox show here.</p>
        ) : (
          <ul className="dash-list">
            {tasks.slice(0, 7).map((t) => (
              <li key={t.id} className="dash-task">
                <button className="plan-check" role="checkbox" aria-checked={false} aria-label={`Done: ${t.title}`} onClick={() => void prism.smartbox.updateTask(t.id, { done: true })} />
                <span className={`sb-level l-${t.level}`} aria-hidden="true" />
                <span className="dash-row-main">
                  <strong>{t.title}</strong>
                  {(t.due || t.from) && <small>{[t.due && dueText(t.due), t.from].filter(Boolean).join(' · ')}</small>}
                </span>
              </li>
            ))}
          </ul>
        )
    },
    'coming-up': {
      icon: <BoltIcon size={15} />,
      count: coming.length,
      body:
        coming.length === 0 ? (
          <p className="muted">No deadlines in the next week.</p>
        ) : (
          <ul className="dash-list">
            {coming.map((c) => (
              <li key={c.key}>
                <button className="dash-row" onClick={c.open}>
                  <time>{new Date(c.when).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</time>
                  <span className="dash-row-main"><strong>{c.what}</strong></span>
                </button>
              </li>
            ))}
          </ul>
        )
    },
    tracking: {
      icon: <TagIcon size={15} />,
      count: drops.length + live.alerts.slice(0, 3).length,
      more: () => go('prism://hub/tracking'),
      body:
        live.trackers.length === 0 && live.alerts.length === 0 ? (
          <p className="muted">Ask Claude to watch a price or a page, and drops and alerts show up here.</p>
        ) : (
          <ul className="dash-list">
            {drops.map((t) => (
              <li key={t.id}>
                <button className="dash-row" onClick={() => t.url ? void prism.tabs.create(t.url) : go('prism://hub/tracking')}>
                  <span className="sb-chip l-low">Price drop</span>
                  <span className="dash-row-main"><strong>{t.name}</strong><small>{t.currency} {t.history[t.history.length - 1].price}</small></span>
                </button>
              </li>
            ))}
            {live.alerts.slice(0, 3).map((a, i) => (
              <li key={`a${i}`} className="dash-row static">
                <span className="dash-row-main"><strong>{a.title}</strong><small>{a.body}</small></span>
              </li>
            ))}
            {drops.length === 0 && live.alerts.length === 0 && <li className="muted">Watching {live.trackers.length} item(s). No changes yet.</li>}
          </ul>
        )
    },
    learning: {
      icon: <LearnIcon size={15} />,
      more: () => go('prism://hub/learning'),
      body:
        config.learningPlans.length === 0 ? (
          <p className="muted">Study plans from Learning mode show their progress here.</p>
        ) : (
          <ul className="dash-list">
            {config.learningPlans.slice(0, 4).map((p) => {
              const done = p.items.filter((i) => i.done).length
              const next = p.items.find((i) => !i.done)
              return (
                <li key={p.id} className="dash-row static">
                  <span className="dash-row-main">
                    <strong>{p.title}</strong>
                    <small>{done} of {p.items.length} done{next ? ` · next: ${next.title}` : ''}</small>
                  </span>
                </li>
              )
            })}
          </ul>
        )
    },
    runs: {
      icon: <BoltIcon size={15} />,
      more: () => go('prism://hub/workflows'),
      body: (() => {
        const scheduled = config.flows.filter((f) => f.schedule?.enabled)
        const recent = live.runs.slice(0, 4)
        if (!scheduled.length && !recent.length) return <p className="muted">Scheduled workflows and recent runs show here.</p>
        return (
          <ul className="dash-list">
            {recent.map((r) => (
              <li key={r.id} className="dash-row static">
                <span className={`sb-chip ${r.status === 'failed' ? 'warn' : 'l-low'}`}>{r.status === 'running' ? 'Running' : r.status === 'failed' ? 'Failed' : 'Done'}</span>
                <span className="dash-row-main"><strong>/{r.flow}</strong><small>{new Date(r.started).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</small></span>
              </li>
            ))}
            {scheduled.slice(0, 4).map((f) => (
              <li key={f.name} className="dash-row static">
                <span className="sb-chip l-low">Scheduled</span>
                <span className="dash-row-main"><strong>/{f.name}</strong><small>{f.title}</small></span>
              </li>
            ))}
          </ul>
        )
      })()
    }
  }

  // Order: the saved order first, then anything not in it (new cards last).
  const all = [...BUILTIN.map((b) => b.id), ...dash.cards.map((c) => c.id)]
  const ordered = [...dash.order.filter((id) => all.includes(id)), ...all.filter((id) => !dash.order.includes(id))]
  const shown = ordered.filter((id) => !dash.hidden.includes(id))
  const move = (id: string, dir: -1 | 1): void => {
    const list = [...shown]
    const i = list.indexOf(id)
    const j = i + dir
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    save({ order: [...list, ...ordered.filter((x) => !list.includes(x))] })
  }

  return (
    <div className="dash">
      <div className="dash-top">
        <form
          className="dash-ask"
          onSubmit={(e) => {
            e.preventDefault()
            if (!idea.trim()) return
            onAsk(`Add this to my Prism Dashboard with edit_dashboard (make a read-only step workflow with save_flow first if it should stay up to date): ${idea.trim()}`)
            setIdea('')
          }}
        >
          <SparkIcon size={15} />
          <input value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="Ask Claude to add something, e.g. “today's weather in Austin” or “my reading goal”" aria-label="Ask Claude to add to the dashboard" />
          <button className="primary small" type="submit" disabled={!idea.trim()}>Add</button>
        </form>
        <button className={`ghost small${editing ? ' on' : ''}`} aria-pressed={editing} onClick={() => setEditing((v) => !v)}>
          {editing ? <CheckIcon size={14} /> : <PencilIcon size={14} />} {editing ? 'Done' : 'Customize'}
        </button>
      </div>
      {editing && dash.hidden.length > 0 && (
        <p className="dash-hidden">
          Hidden:{' '}
          {dash.hidden.map((id) => (
            <button key={id} className="chip button" onClick={() => save({ hidden: dash.hidden.filter((x) => x !== id) })}>
              + {BUILTIN.find((b) => b.id === id)?.title ?? dash.cards.find((c) => c.id === id)?.title ?? id}
            </button>
          ))}
        </p>
      )}
      <div className="dash-grid">
        {shown.map((id, i) => {
          const b = BUILTIN.find((x) => x.id === id)
          const card = dash.cards.find((c) => c.id === id)
          const view = b ? builtins[id] : null
          return (
            <section key={id} className="dash-card" aria-label={b?.title ?? card?.title}>
              <header>
                {view?.icon ?? <SparkIcon size={15} />}
                <h2>{b?.title ?? card?.title}</h2>
                {view?.count ? <small className="dash-count">{view.count}</small> : null}
                <span className="spacer" />
                {editing ? (
                  <>
                    <button className="icon-button small" aria-label="Move up" disabled={i === 0} onClick={() => move(id, -1)}>
                      <ChevronDownIcon size={13} />
                    </button>
                    <button className="icon-button small dash-down" aria-label="Move down" disabled={i === shown.length - 1} onClick={() => move(id, 1)}>
                      <ChevronDownIcon size={13} />
                    </button>
                    {b ? (
                      <button className="icon-button small" aria-label={`Hide ${b.title}`} onClick={() => save({ hidden: [...dash.hidden, id] })}>
                        <CloseIcon size={12} />
                      </button>
                    ) : (
                      <button className="icon-button small" aria-label={`Remove ${card?.title}`} onClick={() => save({ cards: dash.cards.filter((c) => c.id !== id) })}>
                        <TrashIcon size={13} />
                      </button>
                    )}
                  </>
                ) : (
                  view?.more && (
                    <button className="link small-text" onClick={view.more}>
                      Open
                    </button>
                  )
                )}
              </header>
              <div className="dash-body">{view ? view.body : card ? <CustomBody card={card} /> : null}</div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
