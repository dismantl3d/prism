import { useEffect, useMemo, useRef, useState } from 'react'
import type { CalEvent, CalendarState } from '@shared/types'
import { ClaudeButton } from './ClaudeButton'
import { BackIcon, CloseIcon, ForwardIcon, MailIcon, PlusIcon, TrashIcon } from './icons'
import { CalIcon } from './Launcher'
import { toast } from './Toasts'

type View = 'day' | 'week' | 'month'
const HOUR = 48
const DAY = 86400_000
const isErr = (x: unknown): x is { error: string } => Boolean(x && typeof x === 'object' && 'error' in x)

const startOfDay = (t: number): number => new Date(new Date(t).toDateString()).getTime()
const addDays = (t: number, n: number): number => {
  const d = new Date(t)
  d.setDate(d.getDate() + n)
  return d.getTime()
}
const startOfWeek = (t: number): number => addDays(startOfDay(t), -new Date(t).getDay())
const startOfMonth = (t: number): number => new Date(new Date(t).getFullYear(), new Date(t).getMonth(), 1).getTime()
const sameDay = (a: number, b: number): boolean => startOfDay(a) === startOfDay(b)
const time = (t: number): string => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const pad = (n: number): string => String(n).padStart(2, '0')
const dateInput = (t: number): string => {
  const d = new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const timeInput = (t: number): string => `${pad(new Date(t).getHours())}:${pad(new Date(t).getMinutes())}`
const fromInputs = (date: string, hm: string): number => Date.parse(`${date}T${hm || '00:00'}`)

/** Events side by side when they overlap: each gets a lane and the lane count of its cluster. */
function lanes(list: CalEvent[]): Map<string, { lane: number; of: number }> {
  const out = new Map<string, { lane: number; of: number }>()
  const sorted = [...list].sort((a, b) => a.start - b.start || b.end - a.end)
  let cluster: CalEvent[] = []
  let clusterEnd = 0
  const flush = (): void => {
    const ends: number[] = []
    const assign = new Map<string, number>()
    for (const e of cluster) {
      let lane = ends.findIndex((end) => end <= e.start)
      if (lane < 0) lane = ends.length
      ends[lane] = e.end
      assign.set(e.id, lane)
    }
    for (const e of cluster) out.set(e.id, { lane: assign.get(e.id)!, of: ends.length })
    cluster = []
  }
  for (const e of sorted) {
    if (cluster.length && e.start >= clusterEnd) flush()
    cluster.push(e)
    clusterEnd = Math.max(clusterEnd, e.end)
  }
  if (cluster.length) flush()
  return out
}

interface Draft {
  id?: string
  title: string
  allDay: boolean
  date: string
  start: string
  endDate: string
  end: string
  location: string
  notes: string
  reminder: number
  mailId?: string
  link?: string
}
const draftOf = (e: Partial<CalEvent> & { start: number; end: number }): Draft => ({
  id: e.id,
  title: e.title ?? '',
  allDay: Boolean(e.allDay),
  date: dateInput(e.start),
  start: timeInput(e.start),
  endDate: dateInput(e.allDay ? e.end - 1 : e.end),
  end: timeInput(e.end),
  location: e.location ?? '',
  notes: e.notes ?? '',
  reminder: e.reminder ?? 10,
  mailId: e.mailId,
  link: e.link
})

/** prism://calendar: a calendar like Google Calendar, with events Claude finds in your email. */
export function CalendarPage({ go, params, onDock, onAsk }: { go: (url: string) => void; params?: URLSearchParams; onDock?: (t: string) => void; onAsk?: (t: string) => void }) {
  const { prism } = window
  const [view, setView] = useState<View>(() => {
    try {
      return (localStorage.getItem('calendar.view') as View) || 'week'
    } catch {
      return 'week'
    }
  })
  const [anchor, setAnchor] = useState(() => startOfDay(Date.now()))
  const [events, setEvents] = useState<CalEvent[]>([])
  const [st, setSt] = useState<CalendarState>()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [, tick] = useState(0)
  const grid = useRef<HTMLDivElement>(null)

  const range = useMemo(() => {
    if (view === 'day') return { from: anchor, to: addDays(anchor, 1) }
    if (view === 'week') return { from: startOfWeek(anchor), to: addDays(startOfWeek(anchor), 7) }
    const first = startOfWeek(startOfMonth(anchor))
    return { from: first, to: addDays(first, 42) }
  }, [view, anchor])

  const load = (): void => {
    void prism.calendar.list(range.from, range.to).then((r) => (isErr(r) ? toast(r.error) : setEvents(r)))
  }
  useEffect(load, [range.from, range.to])
  useEffect(() => {
    void prism.calendar.state().then(setSt)
    const off = prism.calendar.onChange((s) => {
      setSt(s)
      load()
    })
    const t = setInterval(() => tick((n) => n + 1), 60_000)
    return () => {
      off()
      clearInterval(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to])
  useEffect(() => {
    try {
      localStorage.setItem('calendar.view', view)
    } catch {
      /* fine */
    }
  }, [view])
  // prism://calendar?new=1 opens a new event; ?date=2026-12-03 jumps to a day.
  useEffect(() => {
    const d = params?.get('date')
    if (d && Number.isFinite(Date.parse(`${d}T12:00`))) setAnchor(startOfDay(Date.parse(`${d}T12:00`)))
    if (params?.get('new') === '1') newAt(Math.ceil(Date.now() / 1800_000) * 1800_000)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params?.toString()])
  // Week and day views open scrolled to the morning.
  useEffect(() => {
    if (grid.current && view !== 'month') grid.current.scrollTop = HOUR * 7.5
  }, [view])

  function newAt(start: number, allDay = false): void {
    setDraft(draftOf({ start, end: allDay ? start + DAY : start + 3600_000, allDay }))
  }
  const step = (dir: -1 | 1): void => setAnchor((a) => (view === 'day' ? addDays(a, dir) : view === 'week' ? addDays(a, 7 * dir) : startOfMonth(new Date(new Date(a).getFullYear(), new Date(a).getMonth() + dir, 1).getTime())))

  const save = async (d: Draft): Promise<void> => {
    const start = d.allDay ? Date.parse(`${d.date}T00:00`) : fromInputs(d.date, d.start)
    const end = d.allDay ? Date.parse(`${d.endDate}T00:00`) + DAY : fromInputs(d.endDate || d.date, d.end)
    if (!Number.isFinite(start)) return toast('Pick a date.')
    const ev = { title: d.title.trim() || 'Untitled event', start, end, allDay: d.allDay, location: d.location || undefined, notes: d.notes || undefined, reminder: d.reminder, mailId: d.mailId }
    setBusy(true)
    const r = d.id ? await prism.calendar.update(d.id, ev) : await prism.calendar.add(ev)
    setBusy(false)
    if (isErr(r)) return toast(r.error)
    setDraft(null)
    load()
  }

  const title =
    view === 'month'
      ? new Date(anchor).toLocaleDateString([], { month: 'long', year: 'numeric' })
      : view === 'day'
        ? new Date(anchor).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
        : (() => {
            const a = new Date(range.from)
            const b = new Date(range.to - 1)
            return a.getMonth() === b.getMonth()
              ? `${a.toLocaleDateString([], { month: 'long' })} ${a.getDate()}–${b.getDate()}, ${b.getFullYear()}`
              : `${a.toLocaleDateString([], { month: 'short', day: 'numeric' })} – ${b.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}`
          })()
  const days = view === 'day' ? [anchor] : Array.from({ length: 7 }, (_, i) => addDays(range.from, i))
  const suggestions = st?.suggestions ?? []

  return (
    <div className="cal">
      <aside className="cal-side">
        <div className="cal-brand">
          <CalIcon size={22} />
          <h1>Calendar</h1>
        </div>
        <button className="cal-create" onClick={() => newAt(sameDay(anchor, Date.now()) ? Math.ceil(Date.now() / 1800_000) * 1800_000 : anchor + 9 * 3600_000)}>
          <PlusIcon size={18} /> Create
        </button>
        <MiniMonth value={anchor} onPick={(t) => setAnchor(t)} events={events} />
        <section className="cal-suggest" aria-label="From your email">
          <h2>
            <MailIcon size={14} /> From your email
          </h2>
          {suggestions.length === 0 ? (
            <p className="muted small-text">When an email mentions an appointment, meeting or deadline, Claude suggests it here. Or open the email in SmartBox and choose Add to calendar.</p>
          ) : (
            <ul>
              {suggestions.map((s) => (
                <li key={s.id} className="cal-sugg">
                  <strong>{s.title}</strong>
                  <small>
                    {s.allDay ? new Date(s.start).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : new Date(s.start).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                    {s.location ? ` · ${s.location}` : ''}
                  </small>
                  <small className="muted">From {s.from}: {s.subject}</small>
                  <div className="row">
                    <button className="primary small" onClick={() => void prism.calendar.accept(s.id).then((r) => (isErr(r) ? toast(r.error) : (toast(`Added ${s.title}`), setAnchor(startOfDay(s.start)))))}>Add</button>
                    <button className="ghost small" onClick={() => setDraft(draftOf({ ...s, id: undefined }))}>Edit first</button>
                    <button className="link small-text" onClick={() => go(`prism://smartbox?open=${encodeURIComponent(s.mailId)}`)}>Email</button>
                    <button className="icon-button small" aria-label="Dismiss" onClick={() => void prism.calendar.dismiss(s.id)}><CloseIcon size={12} /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="cal-account">
          {st?.google ? (
            <p className="muted small-text">Synced with Google Calendar{st.googleEmail ? ` (${st.googleEmail})` : ''}.</p>
          ) : st?.canConnect ? (
            <>
              <p className="muted small-text">Events are kept on this computer. Connect Google Calendar to see and edit your Google events here.</p>
              <button className="ghost small" onClick={() => void prism.calendar.connect().then((r) => isErr(r) && toast(r.error))}>Connect Google Calendar</button>
            </>
          ) : (
            <p className="muted small-text">
              Events are kept on this computer. <button className="link" onClick={() => go('prism://settings/google')}>Set up Google</button> to use Google Calendar.
            </p>
          )}
          {st?.error && <p className="error-text small-text">{st.error}</p>}
        </section>
      </aside>

      <main className="cal-main">
        <header className="cal-top">
          <button className="ghost small" onClick={() => setAnchor(startOfDay(Date.now()))}>Today</button>
          <button className="icon-button" aria-label="Previous" onClick={() => step(-1)}><BackIcon size={18} /></button>
          <button className="icon-button" aria-label="Next" onClick={() => step(1)}><ForwardIcon size={18} /></button>
          <h2 className="cal-title">{title}</h2>
          <span className="spacer" />
          <ClaudeButton
            onDock={onDock}
            onAsk={onAsk}
            seed="About my calendar: "
            scope={() => title}
            actions={[
              { label: 'What does my week look like?', prompt: () => 'Look at my calendar for the next 7 days (calendar_list) and my email for anything time-sensitive, and give me a short overview of my week: busy days, conflicts, and what to prepare.' },
              { label: 'Find events in my email', prompt: () => 'Look through my recent email (mail_list, mail_search) for appointments, meetings, reservations and deadlines that are not on my calendar yet, and add them with calendar_add (email_id set), telling me what you added.' },
              { label: 'Find a free time…', draft: true, prompt: () => 'Find me a free hour on my calendar ' },
              { label: 'Add an event…', draft: true, prompt: () => 'Add to my calendar: ' }
            ]}
          />
          <div className="segmented small" role="radiogroup" aria-label="View">
            {(['day', 'week', 'month'] as View[]).map((v) => (
              <button key={v} role="radio" aria-checked={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>
                {v[0].toUpperCase() + v.slice(1)}
              </button>
            ))}
          </div>
        </header>

        {view === 'month' ? (
          <div className="cal-month">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="cal-month-head">{d}</div>
            ))}
            {Array.from({ length: 42 }, (_, i) => addDays(range.from, i)).map((d) => {
              const list = events.filter((e) => e.start < addDays(d, 1) && e.end > d)
              return (
                <div key={d} className={`cal-month-cell${new Date(d).getMonth() !== new Date(anchor).getMonth() ? ' other' : ''}${sameDay(d, Date.now()) ? ' today' : ''}`} onDoubleClick={() => newAt(d + 9 * 3600_000)}>
                  <button className="cal-month-date" onClick={() => (setAnchor(d), setView('day'))}>{new Date(d).getDate()}</button>
                  {list.slice(0, 3).map((e) => (
                    <button key={e.id} className={`cal-chip${e.allDay ? ' all' : ''}${e.mailId ? ' mail' : ''}`} onClick={() => setDraft(draftOf(e))} title={e.title}>
                      {!e.allDay && <span className="cal-chip-time">{time(e.start)}</span>} {e.title}
                    </button>
                  ))}
                  {list.length > 3 && <button className="link small-text" onClick={() => (setAnchor(d), setView('day'))}>+{list.length - 3} more</button>}
                </div>
              )
            })}
          </div>
        ) : (
          <div className="cal-week" style={{ ['--days' as string]: days.length }}>
            <div className="cal-week-head">
              <span />
              {days.map((d) => (
                <button key={d} className={`cal-day-head${sameDay(d, Date.now()) ? ' today' : ''}`} onClick={() => (setAnchor(d), setView('day'))}>
                  <small>{new Date(d).toLocaleDateString([], { weekday: 'short' })}</small>
                  <strong>{new Date(d).getDate()}</strong>
                </button>
              ))}
            </div>
            <div className="cal-allday">
              <span className="muted small-text">All day</span>
              {days.map((d) => (
                <div key={d} className="cal-allday-cell" onDoubleClick={() => newAt(d, true)}>
                  {events
                    .filter((e) => e.allDay && e.start < addDays(d, 1) && e.end > d)
                    .map((e) => (
                      <button key={e.id} className={`cal-chip all${e.mailId ? ' mail' : ''}`} onClick={() => setDraft(draftOf(e))}>{e.title}</button>
                    ))}
                </div>
              ))}
            </div>
            <div className="cal-grid" ref={grid}>
              <div className="cal-hours">
                {Array.from({ length: 24 }, (_, h) => (
                  <span key={h} style={{ height: HOUR }}>{h === 0 ? '' : new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })}</span>
                ))}
              </div>
              {days.map((d) => {
                const list = events.filter((e) => !e.allDay && e.start < addDays(d, 1) && e.end > d)
                const lane = lanes(list)
                return (
                  <div
                    key={d}
                    className="cal-col"
                    style={{ height: HOUR * 24 }}
                    onClick={(ev) => {
                      if (ev.target !== ev.currentTarget) return
                      const y = ev.nativeEvent.offsetY
                      newAt(d + Math.floor(y / (HOUR / 2)) * 1800_000)
                    }}
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <span key={h} className="cal-line" style={{ top: h * HOUR }} />
                    ))}
                    {sameDay(d, Date.now()) && <span className="cal-now" style={{ top: ((Date.now() - d) / 3600_000) * HOUR }} />}
                    {list.map((e) => {
                      const top = (Math.max(e.start, d) - d) / 3600_000 * HOUR
                      const height = Math.max(20, (Math.min(e.end, addDays(d, 1)) - Math.max(e.start, d)) / 3600_000 * HOUR - 2)
                      const l = lane.get(e.id) ?? { lane: 0, of: 1 }
                      return (
                        <button
                          key={e.id}
                          className={`cal-event${height < 40 ? ' short' : ''}${e.mailId ? ' mail' : ''}${e.end < Date.now() ? ' past' : ''}`}
                          style={{ top, height, left: `calc(${(l.lane / l.of) * 100}% + 2px)`, width: `calc(${100 / l.of}% - 4px)` }}
                          onClick={() => setDraft(draftOf(e))}
                          title={`${e.title}\n${time(e.start)} – ${time(e.end)}${e.location ? `\n${e.location}` : ''}`}
                        >
                          <strong>{e.title}</strong>
                          <small>{time(e.start)} – {time(e.end)}{e.location ? ` · ${e.location}` : ''}</small>
                        </button>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </main>

      {draft && (
        <EventDialog
          draft={draft}
          busy={busy}
          onChange={setDraft}
          onClose={() => setDraft(null)}
          onSave={() => void save(draft)}
          onDelete={
            draft.id
              ? () => {
                  const id = draft.id!
                  setDraft(null)
                  void prism.calendar.remove(id).then((r) => (isErr(r) ? toast(r.error) : (toast('Deleted'), load())))
                }
              : undefined
          }
          onOpenEmail={draft.mailId ? () => go(`prism://smartbox?open=${encodeURIComponent(draft.mailId!)}`) : undefined}
        />
      )}
    </div>
  )
}

function MiniMonth({ value, onPick, events }: { value: number; onPick: (t: number) => void; events: CalEvent[] }) {
  const [month, setMonth] = useState(() => startOfMonth(value))
  useEffect(() => setMonth(startOfMonth(value)), [value])
  const first = startOfWeek(month)
  return (
    <div className="cal-mini" aria-label="Pick a date">
      <div className="cal-mini-head">
        <strong>{new Date(month).toLocaleDateString([], { month: 'long', year: 'numeric' })}</strong>
        <span className="spacer" />
        <button className="icon-button small" aria-label="Previous month" onClick={() => setMonth(new Date(new Date(month).getFullYear(), new Date(month).getMonth() - 1, 1).getTime())}><BackIcon size={14} /></button>
        <button className="icon-button small" aria-label="Next month" onClick={() => setMonth(new Date(new Date(month).getFullYear(), new Date(month).getMonth() + 1, 1).getTime())}><ForwardIcon size={14} /></button>
      </div>
      <div className="cal-mini-grid">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
          <span key={i} className="muted">{d}</span>
        ))}
        {Array.from({ length: 42 }, (_, i) => addDays(first, i)).map((d) => (
          <button
            key={d}
            className={`${new Date(d).getMonth() !== new Date(month).getMonth() ? 'other' : ''}${sameDay(d, Date.now()) ? ' today' : ''}${sameDay(d, value) ? ' on' : ''}${events.some((e) => sameDay(e.start, d)) ? ' busy' : ''}`}
            onClick={() => onPick(d)}
          >
            {new Date(d).getDate()}
          </button>
        ))}
      </div>
    </div>
  )
}

function EventDialog({ draft, busy, onChange, onClose, onSave, onDelete, onOpenEmail }: { draft: Draft; busy: boolean; onChange: (d: Draft) => void; onClose: () => void; onSave: () => void; onDelete?: () => void; onOpenEmail?: () => void }) {
  const set = (patch: Partial<Draft>): void => onChange({ ...draft, ...patch })
  return (
    <div className="bc-drive-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="bc-drive cal-dialog"
        role="dialog"
        aria-label={draft.id ? 'Edit event' : 'New event'}
        onSubmit={(e) => {
          e.preventDefault()
          onSave()
        }}
      >
        <header>
          <h2>{draft.id ? 'Edit event' : 'New event'}</h2>
          <span className="spacer" />
          {onDelete && (
            <button type="button" className="icon-button small" aria-label="Delete event" onClick={() => confirm('Delete this event?') && onDelete()}>
              <TrashIcon size={14} />
            </button>
          )}
          <button type="button" className="icon-button small" aria-label="Close" onClick={onClose}><CloseIcon size={14} /></button>
        </header>
        <div className="cal-form">
          <input autoFocus className="cal-form-title" value={draft.title} placeholder="Add title" aria-label="Title" onChange={(e) => set({ title: e.target.value })} />
          <label className="cal-form-row">
            <input type="checkbox" checked={draft.allDay} onChange={(e) => set({ allDay: e.target.checked })} /> All day
          </label>
          <div className="cal-form-row">
            <input type="date" aria-label="Start date" value={draft.date} onChange={(e) => set({ date: e.target.value, endDate: e.target.value > draft.endDate ? e.target.value : draft.endDate })} />
            {!draft.allDay && <input type="time" aria-label="Start time" value={draft.start} onChange={(e) => set({ start: e.target.value })} />}
            <span className="muted">to</span>
            {!draft.allDay && <input type="time" aria-label="End time" value={draft.end} onChange={(e) => set({ end: e.target.value })} />}
            <input type="date" aria-label="End date" value={draft.endDate} onChange={(e) => set({ endDate: e.target.value })} />
          </div>
          <input value={draft.location} placeholder="Add location" aria-label="Location" onChange={(e) => set({ location: e.target.value })} />
          <textarea rows={3} value={draft.notes} placeholder="Add notes" aria-label="Notes" onChange={(e) => set({ notes: e.target.value })} />
          <label className="cal-form-row">
            Remind me
            <select value={draft.reminder} aria-label="Reminder" onChange={(e) => set({ reminder: Number(e.target.value) })}>
              {[0, 5, 10, 30, 60, 120, 1440].map((m) => (
                <option key={m} value={m}>{m === 0 ? 'At the start' : m < 60 ? `${m} minutes before` : m < 1440 ? `${m / 60} hour${m > 60 ? 's' : ''} before` : '1 day before'}</option>
              ))}
            </select>
          </label>
          {(onOpenEmail || draft.link) && (
            <div className="row">
              {onOpenEmail && <button type="button" className="link small-text" onClick={onOpenEmail}><MailIcon size={13} /> The email it came from</button>}
              {draft.link && <button type="button" className="link small-text" onClick={() => void window.prism.tabs.create(draft.link!)}>Open in Google Calendar</button>}
            </div>
          )}
        </div>
        <footer className="row">
          <span className="spacer" />
          <button type="button" className="ghost small" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary small" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </footer>
      </form>
    </div>
  )
}
