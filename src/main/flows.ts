import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { mdToHtml } from '@shared/mdToHtml'
import type { FlowDef, FlowRun, FlowStep } from '@shared/types'
import type { AgentBrowser } from './agentBrowser'
import type { Library } from './library'
import type { Notifier } from './notify'
import type { PrismSearch } from './searchEngine'
import type { Quick, Trackers } from './tracker'

/**
 * Workflows that run steps: search, open pages, ask Claude, extract fields, loop, branch, save,
 * notify, track prices. Each step's output feeds later ones through {{templates}}, so Claude is
 * only called where thinking is needed, and everything else runs as plain code: fast and cheap.
 *
 * A flow is a JSON file in the Prism folder's flows/ folder (name.flow.json).
 */
export interface FlowDeps {
  dir: string
  defaultsDir: string
  search: PrismSearch
  agent: AgentBrowser
  quick: (prompt: string, signal: AbortSignal) => ReturnType<Quick>
  library: Library
  notify: Notifier
  trackers: Trackers
  /** Show what a flow made: open a doc or sheet in a tab. */
  open: (url: string) => void
}

type Vars = Record<string, unknown>

const STEP_LABEL: Record<FlowStep['type'], (s: never) => string> = {
  search: (s: { query: string }) => `Search “${s.query}”`,
  open: (s: { url: string }) => `Read ${s.url}`,
  claude: () => 'Ask Claude',
  extract: (s: { fields: string[] }) => `Extract ${s.fields.join(', ')}`,
  forEach: (s: { items: string }) => `For each of ${s.items}`,
  if: (s: { value: string; op: string }) => `If ${s.value} ${s.op}`,
  save: (s: { as: string; title: string }) => `Save ${s.as} “${s.title}”`,
  notify: (s: { title: string }) => `Notify “${s.title}”`,
  track: (s: { name: string }) => `Track ${s.name}`
}

/** Reads `steps.search.0.url`, `item.title`, `input`… out of the variables. */
function lookup(vars: Vars, ref: string): unknown {
  let v: unknown = vars
  for (const part of ref.trim().split('.')) {
    if (v === null || v === undefined) return undefined
    v = (v as Record<string, unknown>)[part]
  }
  return v
}

function show(v: unknown): string {
  if (v === undefined || v === null) return ''
  if (typeof v === 'string') return v
  if (Array.isArray(v) && v.every((x) => x && typeof x === 'object' && 'title' in x))
    return v.map((x: { title: string; url?: string; snippet?: string }, i) => `${i + 1}. ${x.title}${x.url ? ` (${x.url})` : ''}${x.snippet ? `\n   ${x.snippet}` : ''}`).join('\n')
  return JSON.stringify(v, null, 1)
}

/**
 * `{{input}}`, `{{item.title}}` and `{{steps.x}}` read variables; anything else is a step id: `{{x.0.url}}`.
 * `.output` and `.result` at the end mean the step's whole output (`{{news.output}}` = `{{news}}`).
 */
function normalize(ref: string): string {
  return ref.trim().replace(/\.(output|result|text|value)$/, '').replace(/^steps\.([\w-]+)\.(output|result)\b/, 'steps.$1')
}
function resolve(vars: Vars, ref: string): unknown {
  const r = normalize(ref)
  const head = r.split('.')[0]
  return lookup(vars, head in vars ? r : `steps.${r}`)
}

/** The references a template uses: "{{news}} and {{item.title}}" → ["news", "item.title"]. */
export function refsIn(tpl: string): string[] {
  return [...String(tpl ?? '').matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map((m) => normalize(m[1]))
}

export function fill(tpl: string, vars: Vars, empty?: string[]): string {
  return tpl.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_m, ref: string) => {
    const v = show(resolve(vars, ref))
    if (!v.trim() || v === '[]' || v === '{}') empty?.push(ref)
    return v
  })
}

const TEMPLATE_FIELDS = ['query', 'url', 'prompt', 'title', 'body', 'content', 'value', 'compare', 'name', 'target', 'items', 'from']

/**
 * Checks a workflow before it's saved: valid step types and ids, required fields, and that every
 * {{reference}} points at an earlier step or a known variable. Returns a list of problems.
 */
export function validate(def: FlowDef): string[] {
  const problems: string[] = []
  const TYPES = ['search', 'open', 'claude', 'extract', 'forEach', 'if', 'save', 'notify', 'track']
  const REQUIRED: Record<string, string[]> = { search: ['query'], open: ['url'], claude: ['prompt'], extract: ['from', 'fields'], forEach: ['items', 'steps'], if: ['value', 'op', 'then'], save: ['as', 'title', 'content'], notify: ['title', 'body'], track: ['name'] }
  const walk = (steps: FlowStep[], known: Set<string>, scope: string[]): void => {
    for (const s of steps) {
      const where = `step "${s.id || '?'}"`
      if (!s.id || !/^[a-z][a-z0-9_]*$/i.test(s.id)) problems.push(`${where}: needs an id of letters, numbers and _`)
      if (!TYPES.includes(s.type)) {
        problems.push(`${where}: unknown type "${String(s.type)}" (use ${TYPES.join(', ')})`)
        continue
      }
      for (const f of REQUIRED[s.type]) {
        const v = (s as unknown as Record<string, unknown>)[f]
        if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) problems.push(`${where} (${s.type}) is missing "${f}"`)
      }
      for (const f of TEMPLATE_FIELDS) {
        const v = (s as unknown as Record<string, unknown>)[f]
        if (typeof v !== 'string') continue
        const refs = f === 'items' || f === 'from' ? [normalize(v.replace(/^\{\{\s*|\s*\}\}$/g, ''))] : refsIn(v)
        for (const r of refs) {
          const head = r.split('.')[0]
          const ok = ['input', 'date', 'steps', ...scope].includes(head) || known.has(head)
          if (!ok) problems.push(`${where}: {{${r}}} doesn't match an earlier step. Earlier step ids: ${[...known].join(', ') || '(none)'}`)
          if (head === 'steps' && !known.has(r.split('.')[1] ?? '')) problems.push(`${where}: {{${r}}} doesn't match an earlier step`)
        }
      }
      if (s.type === 'forEach') walk(s.steps ?? [], new Set(known), [...scope, 'item', 'index'])
      if (s.type === 'if') {
        walk(s.then ?? [], new Set(known), scope)
        walk(s.else ?? [], new Set(known), scope)
      }
      known.add(s.id)
    }
  }
  walk(def.steps ?? [], new Set(), [])
  const ids = (def.steps ?? []).map((s) => s.id)
  for (const id of new Set(ids)) if (ids.filter((x) => x === id).length > 1) problems.push(`two steps share the id "${id}"`)
  if (def.schedule && def.input && !def.schedule.input) problems.push(`it runs on a schedule and takes "${def.input}", so set schedule.input (what to use each time)`)
  return problems
}

const READ_TEXT = `(document.title + '\\n' + (document.body?.innerText ?? '')).replace(/\\n{3,}/g, '\\n\\n')`

export class Flows extends EventEmitter {
  list: FlowDef[] = []
  errors: string[] = []
  private runs: FlowRun[] = []
  private aborts = new Map<string, AbortController>()
  private lastScheduled: Record<string, number> = {}

  constructor(private deps: FlowDeps) {
    super()
    this.load()
    try {
      this.lastScheduled = JSON.parse(fs.readFileSync(path.join(deps.dir, '.flow-schedule.json'), 'utf8'))
    } catch {
      this.lastScheduled = {}
    }
    setInterval(() => this.tick(), 60_000).unref()
  }

  private get userDir(): string {
    return path.join(this.deps.dir, 'flows')
  }

  load(): void {
    this.errors = []
    const read = (dir: string): FlowDef[] => {
      if (!fs.existsSync(dir)) return []
      return fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.flow.json'))
        .flatMap((f) => {
          try {
            const def = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as FlowDef
            def.name = (def.name || f.replace(/\.flow\.json$/, '')).toLowerCase().replace(/[^a-z0-9_-]/g, '-')
            if (!Array.isArray(def.steps)) throw new Error('it has no steps')
            return [def]
          } catch (err) {
            this.errors.push(`flows/${f}: ${(err as Error).message}`)
            return []
          }
        })
    }
    const mine = read(this.userDir)
    this.list = [...mine, ...read(path.join(this.deps.defaultsDir, 'flows')).filter((d) => !mine.some((m) => m.name === d.name))]
  }

  get(name: string): FlowDef | undefined {
    return this.list.find((f) => f.name === name)
  }

  recent(): FlowRun[] {
    return this.runs
  }

  /** Save a flow the user built (or Claude wrote) to the Prism folder. */
  save(def: FlowDef): FlowDef {
    if (!def.name || !Array.isArray(def.steps) || !def.steps.length) throw new Error('A workflow needs a name and at least one step.')
    const problems = validate(def)
    if (problems.length) throw new Error(`This workflow has problems:\n- ${problems.join('\n- ')}`)
    def.name = def.name.toLowerCase().replace(/[^a-z0-9_-]/g, '-')
    fs.mkdirSync(this.userDir, { recursive: true })
    fs.writeFileSync(path.join(this.userDir, `${def.name}.flow.json`), JSON.stringify(def, null, 2))
    this.load()
    this.emit('change')
    return def
  }

  remove(name: string): void {
    // Names are saved as [a-z0-9_-] (see save): anything else could point outside the folder.
    if (!/^[a-z0-9_-]+$/.test(String(name))) return
    const f = path.join(this.userDir, `${name}.flow.json`)
    if (fs.existsSync(f)) fs.rmSync(f)
    this.load()
    this.emit('change')
  }

  stop(runId: string): void {
    this.aborts.get(runId)?.abort()
  }

  /** Start a flow; returns its run (updates arrive as 'run' events). */
  /**
   * Run a workflow without its side effects (no alerts, saved files or trackers): what save_flow
   * does to prove a new workflow works before the user relies on it.
   */
  async test(def: FlowDef, input: string): Promise<FlowRun> {
    const run: FlowRun = { id: randomUUID(), flow: def.name, started: Date.now(), status: 'running', steps: [], costUsd: 0 }
    await this.exec(def, run, input, new AbortController().signal, true)
    return run
  }

  start(name: string, input = '', scheduled = false): FlowRun {
    const def = this.get(name)
    if (!def) throw new Error(`No workflow named ${name}.`)
    const run: FlowRun = { id: randomUUID(), flow: name, started: Date.now(), status: 'running', steps: [], costUsd: 0 }
    this.runs = [run, ...this.runs].slice(0, 30)
    const abort = new AbortController()
    this.aborts.set(run.id, abort)
    void this.exec(def, run, input, abort.signal).then(() => {
      // A scheduled run that fails tells the user, instead of failing silently.
      if (scheduled && run.status === 'failed') void this.deps.notify.send({ title: `${def.title || def.name} didn't run`, body: run.error ?? 'Something went wrong.' })
    })
    return run
  }

  private cache = new Map<string, { at: number; output: string }>()

  /**
   * For live widgets: only flows that just read (search, open, claude, extract, if, forEach) may
   * run, and results are reused for maxAge minutes so a New Tab page doesn't re-run them each time.
   */
  async forWidget(name: string, input: string, maxAgeMin: number): Promise<{ output?: string; error?: string }> {
    const def = this.get(name)
    if (!def) return { error: `No workflow named ${name}.` }
    const readOnly = (steps: FlowStep[]): boolean =>
      steps.every((s) => (s.type === 'forEach' ? readOnly(s.steps) : s.type === 'if' ? readOnly(s.then) && readOnly(s.else ?? []) : ['search', 'open', 'claude', 'extract'].includes(s.type)))
    if (!readOnly(def.steps)) return { error: 'Widgets can only run workflows that read (no saving, alerts or tracking).' }
    const key = `${name}
${input}`
    const hit = this.cache.get(key)
    if (hit && Date.now() - hit.at < Math.max(15, maxAgeMin) * 60_000) return { output: hit.output }
    const run = await this.runToEnd(name, input)
    if (run.status !== 'done') return { error: run.error ?? 'The workflow stopped.' }
    this.cache.set(key, { at: Date.now(), output: run.output ?? '' })
    return { output: run.output ?? '' }
  }

  /** Run a flow and wait for its output (Claude's run_flow tool). */
  async runToEnd(name: string, input = ''): Promise<FlowRun> {
    const run = this.start(name, input)
    while (run.status === 'running') await new Promise((r) => setTimeout(r, 300))
    return run
  }

  private changed(run: FlowRun): void {
    this.emit('run', { ...run, steps: [...run.steps] })
  }

  private async exec(def: FlowDef, run: FlowRun, input: string, signal: AbortSignal, dry = false): Promise<void> {
    const vars: Vars = { input, date: new Date().toLocaleDateString(), steps: {}, __dry: dry }
    this.changed(run)
    try {
      const out = await this.steps(def.steps, vars, run, signal)
      run.output = show(out)
      run.status = 'done'
    } catch (err) {
      run.status = signal.aborted ? 'stopped' : 'failed'
      run.error = signal.aborted ? undefined : (err as Error).message
    }
    run.finished = Date.now()
    this.aborts.delete(run.id)
    this.changed(run)
  }

  private async steps(list: FlowStep[], vars: Vars, run: FlowRun, signal: AbortSignal): Promise<unknown> {
    let last: unknown
    for (const step of list) {
      if (signal.aborted) throw new Error('Stopped.')
      const raw = (STEP_LABEL[step.type] as (s: FlowStep) => string)(step)
      const label = step.type === 'if' || step.type === 'forEach' ? raw : fill(raw, vars)
      const entry = { id: step.id, label: label.replace(/\s+/g, ' ').slice(0, 100), status: 'running' as const }
      const row: FlowRun['steps'][number] = { ...entry }
      run.steps.push(row)
      this.changed(run)
      try {
        last = await this.step(step, vars, run, signal)
        ;(vars.steps as Vars)[step.id] = last
        row.status = 'done'
        row.detail = summary(last)
      } catch (err) {
        row.status = 'failed'
        row.detail = (err as Error).message
        this.changed(run)
        throw err
      }
      this.changed(run)
    }
    return last
  }

  private async step(s: FlowStep, vars: Vars, run: FlowRun, signal: AbortSignal): Promise<unknown> {
    const d = this.deps
    switch (s.type) {
      case 'search': {
        const r = await d.search.search(fill(s.query, vars), s.kind ?? 'all', 0, 'agent')
        const n = s.limit ?? 5
        if (s.kind === 'shopping') return (r.products ?? []).slice(0, n).map((p) => ({ title: p.title, url: p.url, price: p.price, store: p.store }))
        if (s.kind === 'videos') return (r.videos ?? []).slice(0, n).map((v) => ({ title: v.title, url: v.url, snippet: v.meta ?? v.site }))
        const web = (r.web ?? []).slice(0, n).map((w) => ({ title: w.title, url: w.url, snippet: w.snippet }))
        if (!web.length) throw new Error(r.error ?? `The search for "${fill(s.query, vars)}" found nothing.`)
        return r.overview?.text ? Object.assign(web, { overview: r.overview.text }) : web
      }
      case 'open': {
        const url = fill(s.url, vars).trim()
        if (!/^https?:\/\//.test(url)) throw new Error(`Not a web address: ${url.slice(0, 80)}`)
        const id = d.agent.open(url)
        try {
          await d.agent.waitForLoad(id, 15000)
          const wc = d.agent.contents(id)
          const text = wc ? String(await wc.executeJavaScript(READ_TEXT)) : ''
          return `<page url="${wc?.getURL() || url}">\n${text.slice(0, s.chars ?? 6000)}\n</page>`
        } finally {
          d.agent.close(id)
        }
      }
      case 'claude': {
        // Don't let Claude answer from nothing: an empty {{reference}} means an earlier step failed quietly.
        const empty: string[] = []
        const prompt = fill(s.prompt, vars, empty)
        if (empty.length) throw new Error(`No data for ${empty.map((e) => `{{${e}}}`).join(', ')}: an earlier step returned nothing.`)
        const r = await d.quick(prompt, signal)
        run.costUsd = (run.costUsd ?? 0) + r.cost
        const out = r.text.trim()
        if (!out || !/[\p{L}\p{N}]{3}/u.test(out.replace(/^[\s*•\-\d.]+$/gm, ''))) throw new Error('Claude returned an empty answer.')
        return out
      }
      case 'extract': {
        const r = await d.quick(
          `From the text below, extract: ${s.fields.join(', ')}.\nIf there are several items, return a JSON array of objects; otherwise one object. Use null for anything missing. Reply with JSON only.\n<text>\n${fill(`{{${s.from}}}`, vars).slice(0, 20000)}\n</text>`,
          signal
        )
        run.costUsd = (run.costUsd ?? 0) + r.cost
        const m = /[[{][\s\S]*[\]}]/.exec(r.text)
        try {
          return m ? JSON.parse(m[0]) : null
        } catch {
          throw new Error("Claude's answer wasn't valid data.")
        }
      }
      case 'forEach': {
        let items = resolve(vars, s.items.replace(/^\{\{\s*|\s*\}\}$/g, ''))
        if (typeof items === 'string') items = items.split('\n').map((x) => x.trim()).filter(Boolean)
        if (!Array.isArray(items)) throw new Error(`${s.items} isn't a list.`)
        const out: unknown[] = []
        for (const [i, item] of items.slice(0, s.limit ?? 10).entries()) {
          out.push(await this.steps(s.steps, { ...vars, item, index: i + 1 }, run, signal))
        }
        return out
      }
      case 'if': {
        const v = fill(s.value, vars)
        const c = fill(s.compare ?? '', vars)
        const num = (x: string): number => parseFloat(x.replace(/[^0-9.-]/g, ''))
        const ok =
          s.op === 'contains' ? v.toLowerCase().includes(c.toLowerCase())
          : s.op === 'equals' ? v.trim().toLowerCase() === c.trim().toLowerCase()
          : s.op === 'below' ? num(v) < num(c)
          : s.op === 'above' ? num(v) > num(c)
          : s.op === 'empty' ? !v.trim() || v === '[]' || v === 'null'
          : Boolean(v.trim()) && v !== '[]' && v !== 'null'
        const branch = ok ? s.then : (s.else ?? [])
        return branch.length ? this.steps(branch, vars, run, signal) : ok
      }
      case 'save': {
        const title = fill(s.title, vars).slice(0, 120) || 'Workflow result'
        if (vars.__dry) return `(test run: would save a ${s.as} called "${title}")`
        if (s.as === 'sheet') {
          const data = /^\{\{\s*[\w.-]+\s*\}\}$/.test(s.content.trim()) ? resolve(vars, s.content.trim().slice(2, -2)) : undefined
          const rows = Array.isArray(data) ? data : data && typeof data === 'object' ? [data] : null
          let id: string
          if (rows && rows.every((r) => r && typeof r === 'object')) {
            const header = [...new Set(rows.flatMap((r) => Object.keys(r as object)))]
            id = d.library.createSheet(title, header, rows.map((r) => header.map((h) => show((r as Record<string, unknown>)[h]))))
          } else {
            const lines = fill(s.content, vars).split('\n').filter(Boolean).map((l) => l.split(/\t|,/))
            id = d.library.createSheet(title, lines[0] ?? [], lines.slice(1))
          }
          d.open(`prism://sheet/${id}`)
          return `prism://sheet/${id}`
        }
        const id = d.library.createDoc(title, mdToHtml(fill(s.content, vars)))
        d.open(`prism://doc/${id}`)
        return `prism://doc/${id}`
      }
      case 'notify': {
        const empty: string[] = []
        const title = fill(s.title, vars, empty).slice(0, 120)
        const body = fill(s.body, vars, empty).slice(0, 1000)
        if (empty.length || !body.trim()) throw new Error(`The alert would be empty (${empty.map((e) => `{{${e}}}`).join(', ') || 'no text'}), so it wasn't sent.`)
        if (vars.__dry) return `(test run: would send "${title}": ${body})`
        await d.notify.send({ title, body })
        return 'sent'
      }
      case 'track': {
        if (vars.__dry) return `(test run: would track ${fill(s.name, vars)})`
        const target = s.target ? parseFloat(fill(s.target, vars).replace(/[^0-9.]/g, '')) : undefined
        const t = d.trackers.add({ name: fill(s.name, vars), url: s.url ? fill(s.url, vars) : undefined, query: s.query ? fill(s.query, vars) : undefined, target: Number.isFinite(target) ? target : undefined })
        return `Tracking ${t.name}`
      }
    }
  }

  /** Scheduled flows: hourly, daily or weekly, at an optional time of day ("08:00"). */
  private tick(): void {
    const now = new Date()
    for (const f of this.list) {
      const s = f.schedule
      if (!s?.enabled) continue
      const last = this.lastScheduled[f.name] ?? 0
      const gap = s.every === 'hour' ? 3600_000 : s.every === 'day' ? 86400_000 : 7 * 86400_000
      if (Date.now() - last < gap - 60_000) continue
      if (s.at && s.every !== 'hour') {
        const [h, m] = s.at.split(':').map(Number)
        if (now.getHours() < h || (now.getHours() === h && now.getMinutes() < (m || 0))) continue
      }
      this.lastScheduled[f.name] = Date.now()
      fs.writeFileSync(path.join(this.deps.dir, '.flow-schedule.json'), JSON.stringify(this.lastScheduled))
      this.start(f.name, s.input ?? '', true)
    }
  }
}

function summary(v: unknown): string {
  if (Array.isArray(v)) return `${v.length} item${v.length === 1 ? '' : 's'}`
  const s = show(v).replace(/\s+/g, ' ').trim()
  return s.length > 90 ? `${s.slice(0, 90)}…` : s
}
