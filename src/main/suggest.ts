import { toUrl } from '@shared/omnibox'

/**
 * Search suggestions from Google for the search bar. Only called while the user allows it
 * (`privacy.searchSuggestions`), never for addresses, `>` questions or `/workflows`, and sent with
 * no cookies (Node's fetch has no cookie jar), so Google can't tie them to the user's account.
 */
export class RemoteSuggest {
  private cache = new Map<string, { at: number; list: string[] }>()
  private inflight?: AbortController

  constructor(private allowed: () => boolean) {}

  /** Text that may be sent: plain words, not an address, a question for Claude or a workflow. */
  static sendable(q: string): boolean {
    const t = q.trim()
    return t.length > 0 && t.length <= 120 && !/^[>/]/.test(t) && !toUrl(t) && !/^[a-z]+:\/\//i.test(t)
  }

  async get(query: string): Promise<string[]> {
    const q = query.trim()
    if (!this.allowed() || !RemoteSuggest.sendable(q)) return []
    const key = q.toLowerCase()
    const hit = this.cache.get(key)
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.list
    // A newer keystroke makes the older request pointless.
    this.inflight?.abort()
    const abort = new AbortController()
    this.inflight = abort
    const timer = setTimeout(() => abort.abort(), 1500)
    try {
      const r = await fetch(`https://suggestqueries.google.com/complete/search?client=firefox&ie=utf-8&oe=utf-8&q=${encodeURIComponent(q)}`, {
        signal: abort.signal,
        credentials: 'omit',
        headers: { accept: 'application/json' }
      })
      if (!r.ok) return []
      const data = (await r.json()) as [string, unknown]
      const list = (Array.isArray(data?.[1]) ? data[1] : [])
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.trim())
        .filter((x) => x && x.toLowerCase() !== key)
        .slice(0, 6)
      this.cache.set(key, { at: Date.now(), list })
      if (this.cache.size > 300) this.cache.delete(this.cache.keys().next().value!)
      return list
    } catch {
      return [] // offline, slow or blocked: local suggestions still show
    } finally {
      clearTimeout(timer)
      if (this.inflight === abort) this.inflight = undefined
    }
  }
}
