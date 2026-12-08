import { engineName, isInternalUrl, parseOmnibox, searchUrl, type OmniboxAction, type OmniboxOptions } from '@shared/omnibox'
import { matchService, SERVICES, SETTINGS_SECTIONS, type PrismService } from '@shared/services'
import type { Bookmark, HistoryEntry, TabInfo, WorkflowInfo } from '@shared/types'

export type SuggestionKind = 'typed' | 'ask' | 'tab' | 'service' | 'settings' | 'bookmark' | 'history' | 'workflow' | 'search'

export interface Suggestion {
  id: string
  kind: SuggestionKind
  title: string
  /** The address or a short description, shown quieter. */
  detail?: string
  url?: string
  tabId?: number
  service?: PrismService
  /** What the row does when picked. */
  action?: OmniboxAction
  /** Text Tab puts in the bar (e.g. "/sum "), for rows that need more typing. */
  fill?: string
}

export interface SuggestSources {
  tabs: TabInfo[]
  activeTab?: number
  bookmarks: Bookmark[]
  workflows: WorkflowInfo[]
  history: { pages: HistoryEntry[]; searches: string[] }
  remote: string[]
}

const MAX = 9

const bare = (url: string): string => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')

/** Every word appears in the title or address; addresses starting with the text rank first. */
function score(title: string, url: string, q: string): number {
  const t = title.toLowerCase()
  const u = bare(url).toLowerCase()
  const words = q.split(/\s+/)
  if (!words.every((w) => t.includes(w) || u.includes(w))) return 0
  if (u.startsWith(q)) return 4
  if (t.startsWith(q)) return 3
  if (u.split(/[./?#-]/).some((p) => p.startsWith(words[0])) || t.split(/\s+/).some((p) => p.startsWith(words[0]))) return 2
  return 1
}

/**
 * The search bar's suggestion list for what the user typed. The first row is always what Enter
 * does with the text as typed; the rest come from open tabs, Prism's services, bookmarks,
 * history, workflows and (when allowed) Google's suggestions, without repeats.
 */
export function buildSuggestions(text: string, askMode: boolean, opts: OmniboxOptions, src: SuggestSources): Suggestion[] {
  const raw = text.trim()
  if (!raw) return []
  const typed = parseOmnibox(raw, askMode, opts)
  const out: Suggestion[] = []
  const seen = new Set<string>()
  const add = (s: Suggestion): void => {
    const key = s.url ? bare(s.url).toLowerCase() : `${s.kind}:${s.title.toLowerCase()}`
    if (seen.has(key) || out.length >= MAX) return
    seen.add(key)
    out.push(s)
  }
  const engine = engineName(opts.engine)

  if (typed) {
    const first: Suggestion =
      typed.kind === 'ask'
        ? { id: 'typed', kind: 'ask', title: typed.prompt, detail: 'Ask Claude', action: typed }
        : typed.kind === 'workflow'
          ? { id: 'typed', kind: 'workflow', title: raw, detail: src.workflows.some((w) => w.name === typed.name) ? 'Run workflow' : `No such workflow · Enter searches ${engine}`, action: typed }
          : typed.kind === 'navigate'
            ? { id: 'typed', kind: 'typed', title: raw, detail: 'Open site', url: typed.url, action: typed }
            : { id: 'typed', kind: 'search', title: raw, detail: typed.url === searchUrl(typed.query, opts.engine) ? `${engine} search` : 'Search', action: typed }
    out.push(first)
    if (first.url) seen.add(bare(first.url).toLowerCase())
    else seen.add(`search:${raw.toLowerCase()}`)
  }
  if (askMode || typed?.kind === 'ask') return out

  // "/su" → the workflows starting with it.
  const slash = /^\/([\w-]*)$/.exec(raw)
  if (slash || typed?.kind === 'workflow') {
    const name = (slash?.[1] ?? (typed as { name: string }).name).toLowerCase()
    for (const w of src.workflows.filter((w) => w.name.startsWith(name)).slice(0, 7)) {
      add({ id: `wf-${w.name}`, kind: 'workflow', title: `/${w.name}`, detail: w.title, fill: `/${w.name} `, action: w.input ? undefined : { kind: 'workflow', name: w.name, input: '' } })
    }
    return out
  }

  const q = raw.toLowerCase()
  const question = /\?$/.test(raw) || raw.split(/\s+/).length >= 4

  // Open tabs: switch instead of opening it again.
  src.tabs
    .filter((t) => t.id !== src.activeTab && t.url !== 'prism://home')
    .map((t) => ({ t, n: score(t.title, t.url, q) }))
    .filter((x) => x.n > 1 || (x.n > 0 && q.length >= 3))
    .sort((a, b) => b.n - a.n)
    .slice(0, 2)
    .forEach(({ t }) => add({ id: `tab-${t.id}`, kind: 'tab', title: t.title || t.url, detail: isInternalUrl(t.url) ? 'Switch to this tab · Prism' : `Switch to this tab · ${bare(t.url)}`, url: `tab:${t.id}`, tabId: t.id }))

  // Prism's own apps and pages, and Settings sections.
  SERVICES.map((s) => ({ s, n: matchService(s, q) }))
    .filter((x) => x.n >= 2 || (x.n > 0 && q.length >= 4))
    .sort((a, b) => b.n - a.n)
    .slice(0, 2)
    .forEach(({ s }) => add({ id: `svc-${s.id}`, kind: 'service', title: s.title, detail: s.description, url: s.url || `action:${s.id}`, service: s }))
  if (q.length >= 3) {
    const settingsWord = /^settings?\s+/.test(q)
    const sq = q.replace(/^settings?\s+/, '')
    SETTINGS_SECTIONS.map((s) => ({ s, n: matchService(s, sq) }))
      .filter((x) => x.n >= (settingsWord ? 1 : 3))
      .sort((a, b) => b.n - a.n)
      .slice(0, settingsWord ? 3 : 1)
      .forEach(({ s }) => add({ id: `set-${s.id}`, kind: 'settings', title: `Settings: ${s.title}`, detail: 'Prism settings', url: `prism://settings/${s.id}` }))
  }

  // A question reads as one: offer Claude right after what Enter does.
  if (question && typed?.kind !== 'navigate') add({ id: 'ask', kind: 'ask', title: raw, detail: 'Ask Claude', action: { kind: 'ask', prompt: raw } })

  src.bookmarks
    .map((b) => ({ b, n: score(b.title, b.url, q) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 3)
    .forEach(({ b }) => add({ id: `bm-${b.id}`, kind: 'bookmark', title: b.title || bare(b.url), detail: bare(b.url), url: b.url, action: { kind: 'navigate', url: b.url } }))

  for (const h of src.history.pages.slice(0, 4)) {
    add({ id: `h-${h.url}`, kind: 'history', title: h.title && h.title !== h.url ? h.title : bare(h.url), detail: bare(h.url), url: h.url, action: { kind: 'navigate', url: h.url } })
  }

  if (q.length >= 2) {
    src.workflows
      .map((w) => ({ w, n: matchService({ title: w.name, description: w.title, keywords: w.description }, q) }))
      .filter((x) => x.n >= 2)
      .slice(0, 1)
      .forEach(({ w }) => add({ id: `wf-${w.name}`, kind: 'workflow', title: `/${w.name}`, detail: w.title, fill: `/${w.name} `, action: w.input ? undefined : { kind: 'workflow', name: w.name, input: '' } }))
  }

  for (const term of [...src.history.searches, ...src.remote.slice(0, 5)]) {
    add({ id: `s-${term}`, kind: 'search', title: term, detail: src.history.searches.includes(term) ? 'Searched before' : undefined, action: { kind: 'search', url: searchUrl(term, opts.engine), query: term } })
  }
  if (!question && out.length < MAX && raw.split(/\s+/).length >= 2) add({ id: 'ask', kind: 'ask', title: raw, detail: 'Ask Claude', action: { kind: 'ask', prompt: raw } })
  return out
}
