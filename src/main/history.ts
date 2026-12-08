import fs from 'node:fs'
import path from 'node:path'
import type { HistoryEntry, PromptEntry } from '@shared/types'

const MAX_VISITS = 5000
const MAX_PROMPTS = 1000

/**
 * The user's browsing history and the questions they asked Claude. Kept only while tracking is on,
 * only on this computer (in Prism's app data, not the Prism folder Claude Code can open).
 */
export class History {
  private visits: HistoryEntry[] = []
  private prompts: PromptEntry[] = []
  private saveTimer?: NodeJS.Timeout
  /** The latest visit in each tab, so its title can be filled in once the page sets one. */
  private lastByTab = new Map<number, HistoryEntry>()
  /** Called after any change, so an open History page can refresh. */
  onChange?: () => void

  constructor(
    private file: string,
    private enabled: () => boolean
  ) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { visits?: HistoryEntry[]; prompts?: PromptEntry[] }
      this.visits = data.visits ?? []
      this.prompts = data.prompts ?? []
    } catch {
      /* no history yet */
    }
  }

  /** While true (the interactive tutorial), nothing is recorded. */
  paused = false

  recordVisit(tabId: number, url: string, title: string, time = Date.now()): void {
    if (this.paused || !this.enabled() || !/^(https?:|prism:\/\/search)/.test(url)) return
    const prev = this.lastByTab.get(tabId)
    if (prev && prev.url === url && time - prev.time < 30_000) {
      // A reload or a redirect back to the same page: keep one entry.
      if (title) prev.title = title
    } else {
      const entry: HistoryEntry = { url, title: title || url, time }
      this.visits.push(entry)
      this.lastByTab.set(tabId, entry)
      if (this.visits.length > MAX_VISITS) this.visits.splice(0, this.visits.length - MAX_VISITS)
    }
    this.save()
  }

  /** Visits brought over from another browser, merged by time and de-duplicated. */
  importVisits(list: { url: string; title: string; time: number }[]): number {
    const seen = new Set(this.visits.map((v) => `${v.time}|${v.url}`))
    const add = list.filter((v) => !seen.has(`${v.time}|${v.url}`))
    this.visits = [...this.visits, ...add].sort((a, b) => a.time - b.time).slice(-MAX_VISITS)
    this.save()
    return add.length
  }

  updateTitle(tabId: number, title: string): void {
    const entry = this.lastByTab.get(tabId)
    if (entry && title && entry.title !== title) {
      entry.title = title
      this.save()
    }
  }

  recordPrompt(text: string, source: string): void {
    if (this.paused || !this.enabled() || !text.trim()) return
    this.prompts.push({ text: text.slice(0, 2000), source, time: Date.now() })
    if (this.prompts.length > MAX_PROMPTS) this.prompts.splice(0, this.prompts.length - MAX_PROMPTS)
    this.save()
  }

  list(query = '', limit = 300): { visits: HistoryEntry[]; prompts: PromptEntry[] } {
    const q = query.toLowerCase()
    const match = (s: string): boolean => !q || s.toLowerCase().includes(q)
    return {
      visits: this.visits.filter((v) => match(v.title) || match(v.url)).slice(-limit).reverse(),
      prompts: this.prompts.filter((p) => match(p.text)).slice(-limit).reverse()
    }
  }

  /**
   * Search-bar suggestions: pages matching `query`, ranked by how often and how lately they were
   * visited, plus searches made before. Empty while history is off.
   */
  suggest(query: string, limit = 6): { pages: HistoryEntry[]; searches: string[] } {
    const q = query.trim().toLowerCase()
    if (!q || !this.enabled()) return { pages: [], searches: [] }
    const words = q.split(/\s+/)
    const now = Date.now()
    const pages = new Map<string, { e: HistoryEntry; score: number }>()
    const searches = new Map<string, number>()
    for (let i = this.visits.length - 1, seen = 0; i >= 0 && seen < 4000; i--, seen++) {
      const v = this.visits[i]
      const age = (now - v.time) / 86400_000
      const fresh = age < 1 ? 4 : age < 7 ? 2 : age < 30 ? 1 : 0.4
      if (v.url.startsWith('prism://search')) {
        const term = new URLSearchParams(v.url.split('?')[1] ?? '').get('q')?.trim()
        if (term && term.toLowerCase().startsWith(q) && term.toLowerCase() !== q) searches.set(term, (searches.get(term) ?? 0) + fresh)
        continue
      }
      const url = v.url.replace(/#.*$/, '')
      const bare = url.replace(/^https?:\/\/(www\.)?/, '').toLowerCase()
      const title = (v.title || '').toLowerCase()
      const hay = `${bare} ${title}`
      if (!words.every((w) => hay.includes(w))) continue
      // Typing the start of an address beats a word somewhere in a title.
      const quality = bare.startsWith(q) ? 6 : bare.split(/[./]/).some((p) => p.startsWith(words[0])) ? 3 : title.startsWith(q) ? 2.5 : 1
      const hit = pages.get(url)
      if (hit) hit.score += fresh
      else pages.set(url, { e: { ...v, url }, score: quality * 2 + fresh })
    }
    return {
      pages: [...pages.values()].sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.e),
      searches: [...searches.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => t)
    }
  }

  remove(time: number, kind: 'visit' | 'prompt'): void {
    if (kind === 'visit') this.visits = this.visits.filter((v) => v.time !== time)
    else this.prompts = this.prompts.filter((p) => p.time !== time)
    this.save()
  }

  removeMany(items: { time: number; kind: 'visit' | 'prompt' }[]): void {
    const v = new Set(items.filter((i) => i.kind === 'visit').map((i) => i.time))
    const p = new Set(items.filter((i) => i.kind === 'prompt').map((i) => i.time))
    this.visits = this.visits.filter((x) => !v.has(x.time))
    this.prompts = this.prompts.filter((x) => !p.has(x.time))
    this.save()
  }

  /** Forget what happened since `since` (for "Clear the last hour"). */
  clearSince(since: number): void {
    this.visits = this.visits.filter((x) => x.time < since)
    this.prompts = this.prompts.filter((x) => x.time < since)
    this.save()
  }

  clear(): void {
    this.visits = []
    this.prompts = []
    this.lastByTab.clear()
    this.save()
  }

  /** Sites visited most over the last 30 days, for ranking search results and for Claude. */
  /** Visits to a host in the last 90 days (a site you use often is less likely a trap). */
  visitCount(host: string): number {
    const since = Date.now() - 90 * 86400_000
    let n = 0
    for (const v of this.visits) if (v.time >= since && hostOf(v.url) === host) n++
    return n
  }

  topSites(n = 10): string[] {
    const since = Date.now() - 30 * 86400_000
    const counts = new Map<string, number>()
    for (const v of this.visits) {
      if (v.time < since || !/^https?:/.test(v.url)) continue
      const host = hostOf(v.url)
      if (host && !/google\./.test(host)) counts.set(host, (counts.get(host) ?? 0) + 1)
    }
    return [...counts.entries()]
      .filter(([, c]) => c >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([h]) => h)
  }

  /** A few lines about what the user has been doing lately, for personalized answers. */
  summary(): string {
    if (!this.enabled()) return ''
    const sites = this.topSites(8)
    const recent = this.prompts.slice(-5).map((p) => p.text.replace(/\s+/g, ' ').slice(0, 100))
    const parts: string[] = []
    if (sites.length) parts.push(`Sites they visit often: ${sites.join(', ')}.`)
    if (recent.length) parts.push(`Recent questions to Claude: ${recent.map((r) => `"${r}"`).join('; ')}.`)
    return parts.join('\n')
  }

  private save(): void {
    this.onChange?.()
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.writeFileSync(this.file, JSON.stringify({ visits: this.visits, prompts: this.prompts }))
    }, 1000)
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}
