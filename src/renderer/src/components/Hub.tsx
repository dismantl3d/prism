import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Dashboard } from './Dashboard'
import type { AlertEvent, FlowDef, FlowRun, FlowStep, LearningPlan, PrismConfig, Tracker } from '@shared/types'
import { TOOL_LABELS } from '../state'
import { toast } from './Toasts'
import { BoltIcon, BookIcon, CheckIcon, CloseIcon, LearnIcon, PlusIcon, ReloadIcon, SparkIcon, StopIcon, TrashIcon, WrenchIcon } from './icons'
import { Tip } from './Tip'

type HubTab = 'dashboard' | 'claude' | 'workflows' | 'skills' | 'tracking' | 'learning' | 'tools'

const TABS: { id: HubTab; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'claude', label: 'Claude' },
  { id: 'workflows', label: 'Workflows' },
  { id: 'skills', label: 'Skills' },
  { id: 'tracking', label: 'Tracking' },
  { id: 'learning', label: 'Learning' },
  { id: 'tools', label: 'Claude Tool Permissions' }
]
/** Older links: prism://hub/chat, /overview. */
const ALIASES: Record<string, HubTab> = { chat: 'claude', overview: 'dashboard' }

/** A workflow recurs (it has a schedule); everything run with /name is a skill. */
const recurring = (f: FlowDef): boolean => Boolean(f.schedule)

const ago = (t?: number): string => {
  if (!t) return 'never'
  const m = Math.round((Date.now() - t) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`
}

const money = (n: number | undefined, cur: string): string =>
  n === undefined ? '–' : `${cur === 'USD' ? '$' : `${cur} `}${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`

/** Keeps the hub's live data (runs, trackers, alerts) current. */
function useLive() {
  const { prism } = window
  const [runs, setRuns] = useState<FlowRun[]>([])
  const [trackers, setTrackers] = useState<Tracker[]>([])
  const [alerts, setAlerts] = useState<AlertEvent[]>([])
  useEffect(() => {
    void prism.flows.runs().then(setRuns)
    void prism.trackers.list().then(setTrackers)
    void prism.alerts.list().then(setAlerts)
    const offs = [
      prism.flows.onRun((r) => setRuns((list) => [r, ...list.filter((x) => x.id !== r.id)].slice(0, 30))),
      prism.trackers.onChange(setTrackers),
      prism.alerts.onAlert((a) => setAlerts((l) => [a, ...l].slice(0, 100)))
    ]
    return () => offs.forEach((off) => off())
  }, [])
  return { runs, trackers, alerts, setAlerts }
}

/** prism://hub: Prism Dashboard. What needs you, a direct line to Claude, and everything Claude can do. */
export function Hub({
  config,
  tab,
  go,
  onDraft,
  chat,
  onAsk
}: {
  config: PrismConfig
  tab?: string
  go: (url: string) => void
  onDraft: (text: string, learn?: boolean) => void
  /** The Claude conversation (the dock's), drawn full size in the Chat tab. */
  chat?: ReactNode
  /** Send a request to Claude in the dock. */
  onAsk?: (text: string) => void
}) {
  const current = (ALIASES[tab ?? ''] ?? (TABS.some((t) => t.id === tab) ? tab : 'dashboard')) as HubTab
  const live = useLive()
  const [chatOpen, setChatOpen] = useState(false)
  const pick = (t: HubTab): void => go(t === 'dashboard' ? 'prism://hub' : `prism://hub/${t}`)

  return (
    <div className={`page hub${current === 'claude' ? ' chatting' : ''}`}>
      <div className="page-head">
        <span className="page-icon"><SparkIcon size={22} /></span>
        <h1>Prism Dashboard</h1>
      </div>
      <div className="hub-tabs" role="tablist" aria-label="Prism Dashboard">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={current === t.id} className={current === t.id ? 'on' : ''} onClick={() => pick(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {current === 'dashboard' && <Dashboard config={config} live={live} go={go} onAsk={(t) => (onAsk ? onAsk(t) : onDraft(t))} />}
      {current === 'claude' && <div className="hub-chat">{chat}</div>}
      {current === 'workflows' && <Workflows config={config} runs={live.runs} onDraft={onDraft} />}
      {current === 'skills' && <Skills config={config} onDraft={onDraft} />}
      {current === 'tracking' && <Tracking live={live} go={go} onDraft={onDraft} />}
      {current === 'learning' && <Learning config={config} onDraft={onDraft} />}
      {current === 'tools' && <Tools config={config} />}
      {current !== 'claude' && (
        <>
          {chatOpen && (
            <div className="hub-chat-pop" role="dialog" aria-label="Claude">
              {chat}
            </div>
          )}
          <Tip label={chatOpen ? 'Close Claude' : 'Talk to Claude'} placement="right">
            <button className={`hub-chat-fab${chatOpen ? ' on' : ''}`} aria-label={chatOpen ? 'Close Claude' : 'Talk to Claude'} aria-expanded={chatOpen} onClick={() => setChatOpen((o) => !o)}>
              {chatOpen ? <CloseIcon size={18} /> : <SparkIcon size={20} />}
            </button>
          </Tip>
        </>
      )}
    </div>
  )
}

function RunList({ runs }: { runs: FlowRun[] }) {
  const [open, setOpen] = useState<string | null>(runs[0]?.status === 'running' ? runs[0].id : null)
  return (
    <ul className="run-list">
      {runs.map((r) => (
        <li key={r.id} className={`run ${r.status}`}>
          <button className="run-head" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
            <span className={`run-dot ${r.status}`} aria-hidden="true" />
            <code>/{r.flow}</code>
            <span className="run-meta">
              {r.status === 'running' ? `Step ${r.steps.length}` : r.status === 'done' ? `Done in ${Math.max(1, Math.round(((r.finished ?? r.started) - r.started) / 1000))} s` : r.status === 'failed' ? 'Failed' : 'Stopped'}
              {r.costUsd ? ` · ≈ $${r.costUsd.toFixed(3)}` : ''}
            </span>
            <time>{ago(r.started)}</time>
            {r.status === 'running' && (
              <span
                role="button"
                tabIndex={0}
                className="icon-button small"
                aria-label="Stop"
                onClick={(e) => {
                  e.stopPropagation()
                  void window.prism.flows.stop(r.id)
                }}
              >
                <StopIcon size={12} />
              </span>
            )}
          </button>
          {open === r.id && (
            <div className="run-body">
              <ol className="run-steps">
                {r.steps.map((s, i) => (
                  <li key={i} className={s.status}>
                    <span>{s.label}</span>
                    {s.detail && <small>{s.detail}</small>}
                  </li>
                ))}
              </ol>
              {r.error && <p className="error-text">{r.error}</p>}
              {r.output && r.status === 'done' && <pre className="run-output">{r.output.slice(0, 3000)}</pre>}
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}

// ---------- Workflows ----------

const STEP_TYPES: { type: FlowStep['type']; label: string }[] = [
  { type: 'search', label: 'Search the web' },
  { type: 'open', label: 'Read a page' },
  { type: 'claude', label: 'Ask Claude' },
  { type: 'extract', label: 'Extract fields' },
  { type: 'save', label: 'Save a doc or sheet' },
  { type: 'notify', label: 'Send an alert' },
  { type: 'track', label: 'Track a price' }
]

const PILL: Record<FlowStep['type'], string> = { search: 'Search', open: 'Read', claude: 'Claude', extract: 'Extract', forEach: 'Each', if: 'If', save: 'Save', notify: 'Alert', track: 'Track' }

function blankStep(type: FlowStep['type'], n: number): FlowStep {
  const id = `${type}${n}`
  switch (type) {
    case 'search':
      return { id, type, query: '{{input}}', limit: 5 }
    case 'open':
      return { id, type, url: '' }
    case 'claude':
      return { id, type, prompt: '' }
    case 'extract':
      return { id, type, from: '', fields: [] }
    case 'save':
      return { id, type, as: 'doc', title: '{{input}}', content: '' }
    case 'notify':
      return { id, type, title: '', body: '' }
    case 'track':
      return { id, type, name: '{{input}}', query: '{{input}}' }
    default:
      return { id, type: 'claude', prompt: '' }
  }
}

function Workflows({ config, runs, onDraft }: { config: PrismConfig; runs: FlowRun[]; onDraft: (t: string) => void }) {
  const [editing, setEditing] = useState<FlowDef | null>(null)
  const [describe, setDescribe] = useState('')
  if (editing) return <FlowBuilder initial={editing} onDone={() => setEditing(null)} />
  const mine = runs.filter((r) => config.flows.some((f) => f.name === r.flow && recurring(f)))
  const flows = config.flows.filter(recurring)
  return (
    <div className="hub-workflows">
      <p className="muted hub-lead">Workflows run on their own, on a schedule: every morning, every hour, every Monday. Things you run yourself with /name are Skills.</p>
      <form
        className="hub-ask"
        onSubmit={(e) => {
          e.preventDefault()
          if (!describe.trim()) return
          onDraft(`Build me a recurring workflow with save_flow, including a schedule: ${describe.trim()}`)
          setDescribe('')
        }}
      >
        <SparkIcon size={16} />
        <input value={describe} onChange={(e) => setDescribe(e.target.value)} placeholder="Describe a workflow, e.g. “each morning, send me the top 3 AI posts on Hacker News”" aria-label="Describe a workflow" />
        <button className="primary small" type="submit" disabled={!describe.trim()}>Build</button>
        <button className="ghost small" type="button" onClick={() => setEditing({ name: '', title: '', description: '', steps: [blankStep('search', 1)], schedule: { enabled: true, every: 'day', at: '08:00' } as FlowDef['schedule'] })}>
          <PlusIcon size={14} /> Blank
        </button>
      </form>
      {flows.length === 0 && <p className="muted">No recurring workflows yet. Describe one above, or add a schedule to a skill.</p>}
      <div className="flow-grid">
        {flows.map((f) => (
          <FlowCard key={f.name} flow={f} onEdit={() => setEditing(structuredClone(f))} />
        ))}
      </div>
      {mine.length > 0 && (
        <section className="hub-section">
          <h2>Runs</h2>
          <RunList runs={mine} />
        </section>
      )}
    </div>
  )
}

function FlowCard({ flow, onEdit }: { flow: FlowDef; onEdit: () => void }) {
  const [input, setInput] = useState('')
  const { prism } = window
  const sched = flow.schedule
  return (
    <div className="card flow-card">
      <div className="flow-card-head">
        <strong>{flow.title || flow.name}</strong>
        <code>/{flow.name}</code>
      </div>
      {flow.description && <p className="muted">{flow.description}</p>}
      <div className="flow-steps" aria-label="Steps">{flow.steps.map((s) => PILL[s.type]).join(' → ')}</div>
      <form
        className="flow-run"
        onSubmit={(e) => {
          e.preventDefault()
          void prism.flows.start(flow.name, input.trim()).then(() => toast(`Running ${flow.title || flow.name}`))
        }}
      >
        {flow.input && <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={flow.input} aria-label={flow.input} />}
        <button className="primary small" type="submit"><BoltIcon size={13} /> Run</button>
        <button className="ghost small" type="button" onClick={onEdit}>Edit</button>
      </form>
      {sched && (
        <label className="flow-schedule">
          <input
            type="checkbox"
            checked={sched.enabled}
            onChange={(e) => void prism.flows.save({ ...flow, schedule: { ...sched, enabled: e.target.checked } })}
          />
          Every {sched.every}{sched.at && sched.every !== 'hour' ? ` at ${sched.at}` : ''}
        </label>
      )}
    </div>
  )
}

/** A form for a workflow's steps. Nested steps (forEach, if) are edited as JSON. */
function FlowBuilder({ initial, onDone }: { initial: FlowDef; onDone: () => void }) {
  const [def, setDef] = useState<FlowDef>(initial)
  const [error, setError] = useState('')
  const set = (patch: Partial<FlowDef>): void => setDef((d) => ({ ...d, ...patch }))
  const setStep = (i: number, s: FlowStep): void => set({ steps: def.steps.map((x, j) => (j === i ? s : x)) })
  const ids = def.steps.map((s) => s.id)
  return (
    <div className="flow-builder">
      <div className="flow-builder-head">
        <input className="flow-title" value={def.title} placeholder="Workflow name" aria-label="Workflow name" onChange={(e) => set({ title: e.target.value, name: initial.name || e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') })} />
        <span className="spacer" />
        <button className="ghost small" onClick={onDone}>Cancel</button>
        <button
          className="primary small"
          onClick={() => {
            setError('')
            window.prism.flows
              .save(def)
              .then(() => {
                toast(`Saved /${def.name}`)
                onDone()
              })
              .catch((err: Error) => setError(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')))
          }}
        >
          Save
        </button>
      </div>
      <div className="flow-meta">
        <input value={def.description} placeholder="What it does" aria-label="Description" onChange={(e) => set({ description: e.target.value })} />
        <input value={def.input ?? ''} placeholder="Input it asks for (optional), e.g. topic" aria-label="Input" onChange={(e) => set({ input: e.target.value || undefined })} />
        <select
          aria-label="Schedule"
          value={def.schedule ? def.schedule.every : ''}
          onChange={(e) => set({ schedule: e.target.value ? { every: e.target.value as 'hour', at: def.schedule?.at ?? '08:00', enabled: true, input: def.schedule?.input } : undefined })}
        >
          <option value="">Run when I ask</option>
          <option value="hour">Every hour</option>
          <option value="day">Every day</option>
          <option value="week">Every week</option>
        </select>
        {def.schedule && def.schedule.every !== 'hour' && (
          <input type="time" aria-label="Time" value={def.schedule.at ?? '08:00'} onChange={(e) => set({ schedule: { ...def.schedule!, at: e.target.value } })} />
        )}
      </div>
      <p className="flow-hint muted">
        Use <code>{'{{input}}'}</code>, <code>{'{{date}}'}</code> and earlier steps by id, like <code>{`{{${ids[0] ?? 'search1'}}}`}</code> or <code>{`{{${ids[0] ?? 'search1'}.0.url}}`}</code>.
      </p>
      <ol className="flow-step-list">
        {def.steps.map((s, i) => (
          <li key={i} className="flow-step">
            <div className="flow-step-head">
              <span className="flow-step-n">{i + 1}</span>
              <span className={`step-pill ${s.type}`}>{STEP_TYPES.find((t) => t.type === s.type)?.label ?? s.type}</span>
              <input className="flow-step-id" value={s.id} aria-label="Step id" onChange={(e) => setStep(i, { ...s, id: e.target.value.replace(/[^a-z0-9_]/gi, '') })} />
              <span className="spacer" />
              <button className="icon-button small" aria-label="Move up" disabled={i === 0} onClick={() => { const st = [...def.steps]; [st[i - 1], st[i]] = [st[i], st[i - 1]]; set({ steps: st }) }}>↑</button>
              <button className="icon-button small" aria-label="Remove step" onClick={() => set({ steps: def.steps.filter((_, j) => j !== i) })}><TrashIcon size={13} /></button>
            </div>
            <StepFields step={s} onChange={(n) => setStep(i, n)} />
          </li>
        ))}
      </ol>
      <div className="flow-add">
        {STEP_TYPES.map((t) => (
          <button key={t.type} className="chip button" onClick={() => set({ steps: [...def.steps, blankStep(t.type, def.steps.length + 1)] })}>
            <PlusIcon size={12} /> {t.label}
          </button>
        ))}
      </div>
      {error && <p className="error-text">{error}</p>}
    </div>
  )
}

function StepFields({ step, onChange }: { step: FlowStep; onChange: (s: FlowStep) => void }) {
  const f = (key: string, label: string, multiline = false) => {
    const value = String((step as unknown as Record<string, unknown>)[key] ?? '')
    const props = { value, placeholder: label, 'aria-label': label, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange({ ...step, [key]: e.target.value } as FlowStep) }
    return multiline ? <textarea rows={3} {...props} /> : <input {...props} />
  }
  switch (step.type) {
    case 'search':
      return (
        <div className="step-fields">
          {f('query', 'Search for')}
          <select aria-label="Kind" value={step.kind ?? 'all'} onChange={(e) => onChange({ ...step, kind: e.target.value as 'all' })}>
            <option value="all">Web</option>
            <option value="shopping">Shopping</option>
            <option value="videos">Videos</option>
          </select>
          <input type="number" min={1} max={20} aria-label="Results" value={step.limit ?? 5} onChange={(e) => onChange({ ...step, limit: Number(e.target.value) })} />
        </div>
      )
    case 'open':
      return <div className="step-fields">{f('url', 'Page address, e.g. {{search1.0.url}}')}</div>
    case 'claude':
      return <div className="step-fields">{f('prompt', 'What should Claude do? Include earlier steps like {{search1}}', true)}</div>
    case 'extract':
      return (
        <div className="step-fields">
          {f('from', 'From step id')}
          <input value={step.fields.join(', ')} placeholder="Fields, e.g. name, price, rating" aria-label="Fields" onChange={(e) => onChange({ ...step, fields: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
        </div>
      )
    case 'save':
      return (
        <div className="step-fields">
          <select aria-label="Save as" value={step.as} onChange={(e) => onChange({ ...step, as: e.target.value as 'doc' })}>
            <option value="doc">Doc</option>
            <option value="sheet">Sheet</option>
          </select>
          {f('title', 'Title')}
          {f('content', step.as === 'sheet' ? 'Step with a list, e.g. {{extract1}}' : 'Content, e.g. {{claude1}}')}
        </div>
      )
    case 'notify':
      return (
        <div className="step-fields">
          {f('title', 'Title')}
          {f('body', 'Message')}
        </div>
      )
    case 'track':
      return (
        <div className="step-fields">
          {f('name', 'Name')}
          {f('query', 'Search for (or leave empty and give a link)')}
          {f('url', 'Link (optional)')}
          {f('target', 'Target price (optional)')}
        </div>
      )
    default:
      return <JsonStep step={step} onChange={onChange} />
  }
}

function JsonStep({ step, onChange }: { step: FlowStep; onChange: (s: FlowStep) => void }) {
  const [text, setText] = useState(JSON.stringify(step, null, 2))
  const [bad, setBad] = useState(false)
  return (
    <textarea
      className={`step-json${bad ? ' bad' : ''}`}
      rows={8}
      value={text}
      aria-label="Step as JSON"
      onChange={(e) => {
        setText(e.target.value)
        try {
          onChange(JSON.parse(e.target.value))
          setBad(false)
        } catch {
          setBad(true)
        }
      }}
    />
  )
}

// ---------- Skills ----------

const SKILL_TEMPLATE = `---
name: my-skill
title: My skill
description: What it does, in one line
input: optional text after /my-skill
tools: [read_page, search_google, open_tab]
---
Describe what Claude should do. The text typed after the command is {{input}}; the current page is {{title}} ({{url}}).
`

/** A /command's Markdown file, edited in place. */
function CommandEditor({ file, onDone }: { file: string | null; onDone: () => void }) {
  const { prism } = window
  const [text, setText] = useState<string | null>(file ? null : SKILL_TEMPLATE)
  const [error, setError] = useState('')
  useEffect(() => {
    if (file) void prism.skills.readCommand(file).then(setText)
  }, [file])
  if (text === null) return <p className="muted">Loading…</p>
  const name = /^name:\s*([a-z0-9-]+)\s*$/m.exec(text)?.[1]
  return (
    <form
      className="card command-editor"
      onSubmit={(e) => {
        e.preventDefault()
        if (!name) return setError('Give it a name: lowercase letters, numbers and dashes (name: my-skill).')
        void prism.skills.saveCommand(name, text, file ?? undefined).then((r) => (r?.error ? setError(r.error) : onDone()))
      }}
    >
      <p className="muted small-text">The part between the --- lines sets its name (run it with /{name ?? 'name'}), title, description, what input it takes and which tools Claude may use. Below is what Claude does.</p>
      <textarea className="command-text" rows={14} value={text} spellCheck={false} aria-label="Skill" onChange={(e) => setText(e.target.value)} />
      {error && <p className="error-text">{error}</p>}
      <div className="row">
        <button className="primary small" type="submit">Save</button>
        <button className="ghost small" type="button" onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}

function Skills({ config, onDraft }: { config: PrismConfig; onDraft: (t: string) => void }) {
  const { prism } = window
  const [editingCmd, setEditingCmd] = useState<{ file: string | null } | null>(null)
  const [editingFlow, setEditingFlow] = useState<FlowDef | null>(null)
  const [runInput, setRunInput] = useState<Record<string, string>>({})
  const [open, setOpen] = useState<string | null>(null)
  const [body, setBody] = useState('')
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ title: '', description: '', body: '' })
  useEffect(() => {
    if (open) void prism.skills.body(open).then(setBody)
  }, [open])
  if (editingFlow) return <FlowBuilder initial={editingFlow} onDone={() => setEditingFlow(null)} />
  const commands = [
    ...config.workflows.map((w) => ({ name: w.name, title: w.title, description: w.description, input: w.input, edit: () => setEditingCmd({ file: w.file }), module: w.module })),
    ...config.flows.filter((f) => !recurring(f)).map((f) => ({ name: f.name, title: f.title || f.name, description: f.description, input: f.input, edit: () => setEditingFlow(structuredClone(f)), module: undefined as string | undefined }))
  ].sort((a, b) => a.name.localeCompare(b.name))
  const run = (name: string): void => {
    const input = (runInput[name] ?? '').trim()
    if (config.flows.some((f) => f.name === name) && !config.workflows.some((w) => w.name === name)) void prism.flows.start(name, input).then(() => toast(`Running /${name}`))
    else void prism.claude.runWorkflow(name, input).then(() => toast(`Running /${name}`))
  }
  return (
    <div className="hub-skills">
      <p className="muted hub-lead">Skills are what you run with a slash: type /name in the search bar, or run one here. Make your own, or edit any of them.</p>
      {editingCmd ? (
        <CommandEditor file={editingCmd.file} onDone={() => setEditingCmd(null)} />
      ) : (
        <div className="row">
          <button className="primary small" onClick={() => setEditingCmd({ file: null })}><PlusIcon size={14} /> New skill</button>
          <button className="ghost small" onClick={() => setEditingFlow({ name: '', title: '', description: '', steps: [blankStep('search', 1)] })}>New step-by-step skill</button>
          <button className="ghost small" onClick={() => onDraft('Make me a new /skill with save_workflow (or save_flow if it needs several steps) that: ')}>Ask Claude to make one</button>
        </div>
      )}
      <ul className="command-list">
        {commands.map((c) => (
          <li key={c.name}>
            <code>/{c.name}</code>
            <span className="command-main">
              <strong>{c.title}</strong>
              <small>{c.description}</small>
            </span>
            {c.input && <input className="command-input" placeholder={c.input} aria-label={`Input for /${c.name}`} value={runInput[c.name] ?? ''} onChange={(e) => setRunInput({ ...runInput, [c.name]: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && run(c.name)} />}
            <button className="ghost small" onClick={() => run(c.name)}>Run</button>
            {!c.module && <button className="ghost small" onClick={c.edit}>Edit</button>}
          </li>
        ))}
      </ul>
      <h2 className="hub-subhead">Background instructions</h2>
      <p className="muted hub-lead">Instructions Claude loads by itself when a task matches (no slash needed). Only their names cost anything until used.</p>
      <ul className="skill-list">
        {config.skills.map((s) => (
          <li key={s.name} className={s.enabled ? '' : 'off'}>
            <button className="skill-main" aria-expanded={open === s.name} onClick={() => setOpen(open === s.name ? null : s.name)}>
              <BookIcon size={16} />
              <span>
                <strong>{s.title}</strong>
                <small>{s.description}</small>
              </span>
            </button>
            <button role="switch" aria-checked={s.enabled} aria-label={`${s.title} on`} className={`toggle${s.enabled ? ' on' : ''}`} onClick={() => void prism.skills.toggle(s.name, !s.enabled)}>
              <span />
            </button>
            {open === s.name && (
              <div className="skill-body">
                <pre>{body}</pre>
                <button className="ghost small" onClick={() => void prism.config.openFile(s.file)}>Edit file</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {adding ? (
        <form
          className="card skill-form"
          onSubmit={(e) => {
            e.preventDefault()
            void prism.skills.save(form.title, form.title, form.description, form.body).then(() => {
              setAdding(false)
              setForm({ title: '', description: '', body: '' })
            })
          }}
        >
          <input required value={form.title} placeholder="Name, e.g. Email editor" aria-label="Skill name" onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <input required value={form.description} placeholder="When to use it" aria-label="When to use it" onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <textarea required rows={5} value={form.body} placeholder="Instructions for Claude" aria-label="Instructions" onChange={(e) => setForm({ ...form, body: e.target.value })} />
          <div className="row">
            <button className="primary small" type="submit">Save skill</button>
            <button className="ghost small" type="button" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="row">
          <button className="ghost small" onClick={() => setAdding(true)}><PlusIcon size={14} /> New skill</button>
          <button className="ghost small" onClick={() => onDraft('Write me a new skill with save_skill for: ')}>Ask Claude to write one</button>
        </div>
      )}
    </div>
  )
}

// ---------- Tracking ----------

function Sparkline({ points }: { points: number[] }) {
  if (points.length < 2) return <svg className="sparkline" viewBox="0 0 100 28" aria-hidden="true" />
  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min || 1
  const d = points.map((p, i) => `${(i / (points.length - 1)) * 100},${26 - ((p - min) / span) * 24}`).join(' ')
  return (
    <svg className="sparkline" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={d} fill="none" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function Tracking({ live, go, onDraft }: { live: ReturnType<typeof useLive>; go: (url: string) => void; onDraft: (t: string) => void }) {
  const { prism } = window
  const [form, setForm] = useState({ what: '', target: '', every: '6' })
  const [busy, setBusy] = useState<string | null>(null)
  const add = (): void => {
    const what = form.what.trim()
    if (!what) return
    const isUrl = /^https?:\/\//.test(what)
    const target = parseFloat(form.target)
    void prism.trackers
      .add({ name: isUrl ? new URL(what).hostname.replace(/^www\./, '') : what, url: isUrl ? what : undefined, query: isUrl ? undefined : what, target: Number.isFinite(target) ? target : undefined, every: Number(form.every) })
      .then(() => setForm({ what: '', target: '', every: form.every }))
  }
  return (
    <div className="hub-tracking">
      <form
        className="track-add"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input value={form.what} onChange={(e) => setForm({ ...form, what: e.target.value })} placeholder="Product link, or what to track: “gold price per ounce”, “Taylor Swift tickets Chicago”" aria-label="What to track" />
        <input className="track-target" inputMode="decimal" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} placeholder="Alert at" aria-label="Alert at price" />
        <select aria-label="Check every" value={form.every} onChange={(e) => setForm({ ...form, every: e.target.value })}>
          <option value="1">Hourly</option>
          <option value="6">Every 6 h</option>
          <option value="24">Daily</option>
        </select>
        <button className="primary small" type="submit" disabled={!form.what.trim()}>Track</button>
      </form>
      {live.trackers.length === 0 ? (
        <div className="empty-note">
          <p>Track any price: products, tickets, flights, gold. You get an alert when it hits your target, drops, or reaches a new low.</p>
          <button className="ghost small" onClick={() => onDraft('Track the price of ')}>Ask Claude to set one up</button>
        </div>
      ) : (
        <ul className="tracker-list">
          {live.trackers.map((t) => {
            const prices = t.history.map((h) => h.price)
            const now = prices[prices.length - 1]
            const prev = prices[prices.length - 2]
            const low = prices.length ? Math.min(...prices) : undefined
            const trend = now !== undefined && prev !== undefined ? (now < prev ? 'down' : now > prev ? 'up' : 'flat') : 'flat'
            const hit = t.target !== undefined && now !== undefined && now <= t.target
            return (
              <li key={t.id} className={`tracker${t.paused ? ' paused' : ''}${hit ? ' hit' : ''}`}>
                <div className="tracker-main">
                  <button className="tracker-name" onClick={() => t.url && go(t.url)} disabled={!t.url}>
                    {t.name}
                  </button>
                  <small className="muted">
                    {t.error ? <span className="error-text">{t.error}</span> : `Checked ${ago(t.lastCheck)}`}
                    {t.paused ? ' · paused' : ` · every ${t.every} h`}
                  </small>
                </div>
                <Sparkline points={prices.slice(-40)} />
                <div className="tracker-price">
                  <strong className={trend}>{money(now, t.currency)}</strong>
                  <small>low {money(low, t.currency)}</small>
                </div>
                <input
                  className="track-target"
                  inputMode="decimal"
                  aria-label={`Alert price for ${t.name}`}
                  defaultValue={t.target ?? ''}
                  placeholder="Target"
                  onBlur={(e) => {
                    const v = parseFloat(e.target.value)
                    const target = Number.isFinite(v) ? v : undefined
                    if (target !== t.target) void prism.trackers.update(t.id, { target, alerts: { ...t.alerts, below: target !== undefined } })
                  }}
                />
                <div className="tracker-actions">
                  <button className="icon-button small" aria-label="Check now" disabled={busy === t.id} onClick={() => { setBusy(t.id); void prism.trackers.check(t.id).finally(() => setBusy(null)) }}>
                    <ReloadIcon size={14} />
                  </button>
                  <button className="icon-button small" aria-label={t.paused ? 'Resume' : 'Pause'} onClick={() => void prism.trackers.update(t.id, { paused: !t.paused })}>
                    {t.paused ? <BoltIcon size={14} /> : <StopIcon size={12} />}
                  </button>
                  <button
                    className="icon-button small"
                    aria-label="Stop tracking"
                    onClick={() => {
                      void prism.trackers.remove(t.id)
                      toast(`Stopped tracking ${t.name}`, { undo: () => void prism.trackers.add({ name: t.name, url: t.url, query: t.query, target: t.target, kind: t.kind, every: t.every }) })
                    }}
                  >
                    <TrashIcon size={14} />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <p className="muted hub-foot">
        Alerts show here and as Windows notifications. To get them on your phone, add an ntfy topic in{' '}
        <button className="link" onClick={() => go('prism://settings/notify')}>Settings</button>.
      </p>
    </div>
  )
}

// ---------- Learning ----------

function Learning({ config, onDraft }: { config: PrismConfig; onDraft: (t: string, learn?: boolean) => void }) {
  const { prism } = window
  const [topic, setTopic] = useState('')
  const toggle = (plan: LearningPlan, i: number): void =>
    void prism.plans.save({ ...plan, items: plan.items.map((it, j) => (j === i ? { ...it, done: !it.done } : it)) })
  const starters = ['Quiz me on this page', 'Explain this page step by step', 'Make flashcards from this page', 'Build an interactive lesson on this topic']
  return (
    <div className="hub-learning">
      <form
        className="hub-ask"
        onSubmit={(e) => {
          e.preventDefault()
          if (topic.trim()) onDraft(`Make me a study plan for ${topic.trim()}: find out what I know first, then save it with save_learning_plan.`, true)
        }}
      >
        <LearnIcon size={16} />
        <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="What do you want to learn? Claude builds a plan and schedule" aria-label="What do you want to learn" />
        <button className="primary small" type="submit" disabled={!topic.trim()}>Plan it</button>
      </form>
      <div className="learn-starters">
        {starters.map((s) => (
          <button key={s} className="chip button" onClick={() => onDraft(s, true)}>{s}</button>
        ))}
      </div>
      {config.learningPlans.length === 0 ? (
        <p className="muted">Your study plans show up here and on the New Tab page.</p>
      ) : (
        <div className="plan-grid">
          {config.learningPlans.map((p) => {
            const done = p.items.filter((i) => i.done).length
            const next = p.items.find((i) => !i.done)
            return (
              <div key={p.id} className="card plan-card">
                <div className="plan-head">
                  <strong>{p.title}</strong>
                  <span className="muted">{done}/{p.items.length}</span>
                </div>
                <div className="plan-bar" role="progressbar" aria-valuenow={done} aria-valuemax={p.items.length}>
                  <span style={{ width: `${p.items.length ? (done / p.items.length) * 100 : 0}%` }} />
                </div>
                <ul className="plan-items">
                  {p.items.map((it, i) => (
                    <li key={i} className={it.done ? 'done' : ''}>
                      <button className="plan-check" role="checkbox" aria-checked={Boolean(it.done)} aria-label={it.title} onClick={() => toggle(p, i)}>
                        {it.done && <CheckIcon size={12} />}
                      </button>
                      <span>{it.title}</span>
                      {it.date && <small>{it.date}</small>}
                    </li>
                  ))}
                </ul>
                <div className="row">
                  {next && <button className="primary small" onClick={() => onDraft(`Teach me the next part of my "${p.title}" plan: ${next.title}. Finish with a short quiz.`, true)}>Next lesson</button>}
                  <button className="ghost small" onClick={() => onDraft(`Quiz me on everything I've done so far in "${p.title}".`, true)}>Review quiz</button>
                  <span className="spacer" />
                  <button className="icon-button small" aria-label="Delete plan" onClick={() => void prism.plans.remove(p.id)}><TrashIcon size={13} /></button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ---------- Tools ----------

const TIER_LABEL = { read: 'Looks only', navigate: 'Asks first', interact: 'Asks first' }

function Tools({ config }: { config: PrismConfig }) {
  const { prism } = window
  const [list, setList] = useState<{ name: string; tier: 'read' | 'navigate' | 'interact'; description: string }[]>([])
  const [q, setQ] = useState('')
  useEffect(() => void prism.tools().then(setList), [])
  const prefs = config.settings.tools
  const save = (patch: Partial<typeof prefs>): void => void prism.config.updateSettings({ tools: { ...prefs, ...patch } })
  const shown = useMemo(() => list.filter((t) => !q || `${t.name} ${t.description} ${TOOL_LABELS[t.name] ?? ''}`.toLowerCase().includes(q.toLowerCase())), [list, q])
  return (
    <div className="hub-tools">
      <div className="hub-tools-head">
        <p className="muted hub-lead">What Claude can use. Turn off what you don't want; let trusted actions run without asking.</p>
        <label className="search-input">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter tools" aria-label="Filter tools" />
        </label>
      </div>
      <table className="tool-table">
        <thead>
          <tr>
            <th>Tool</th>
            <th>Permission</th>
            <th>On</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((t) => {
            const off = prefs.disabled.includes(t.name)
            const auto = prefs.autoApprove.includes(t.name)
            return (
              <tr key={t.name} className={off ? 'off' : ''}>
                <td>
                  <strong>{TOOL_LABELS[t.name] ?? t.name}</strong>
                  <small>{t.description}</small>
                </td>
                <td>
                  {t.tier === 'read' ? (
                    <span className="muted">{TIER_LABEL.read}</span>
                  ) : (
                    <select
                      aria-label={`${t.name} permission`}
                      value={auto ? 'auto' : 'ask'}
                      onChange={(e) => save({ autoApprove: e.target.value === 'auto' ? [...prefs.autoApprove, t.name] : prefs.autoApprove.filter((x) => x !== t.name) })}
                    >
                      <option value="ask">{TIER_LABEL[t.tier]}</option>
                      <option value="auto">Always allow</option>
                    </select>
                  )}
                </td>
                <td>
                  <button
                    role="switch"
                    aria-checked={!off}
                    aria-label={`${t.name} on`}
                    className={`toggle${off ? '' : ' on'}`}
                    onClick={() => save({ disabled: off ? prefs.disabled.filter((x) => x !== t.name) : [...prefs.disabled, t.name] })}
                  >
                    <span />
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="muted hub-foot">
        <WrenchIcon size={13} /> Claude never clicks or types in your own tabs, only in its private browser.
      </p>
    </div>
  )
}
