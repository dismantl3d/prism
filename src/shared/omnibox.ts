// Decides what the search bar does with what the user typed.
//   > question       ask Claude
//   /name input      run a workflow
//   yt cats          a search shortcut from a module
//   example.com      open a URL
//   anything else    search (Prism Search or Google, from Settings)

import type { SearchKind } from './types'

export type OmniboxAction =
  | { kind: 'navigate'; url: string }
  | { kind: 'search'; url: string; query: string }
  | { kind: 'ask'; prompt: string }
  | { kind: 'workflow'; name: string; input: string }

export interface OmniboxOptions {
  engine?: SearchEngineId
  shortcuts?: Record<string, string>
}

export const googleSearchUrl = (query: string): string =>
  `https://www.google.com/search?q=${encodeURIComponent(query)}`

export const prismSearchUrl = (query: string, kind: SearchKind = 'all'): string =>
  `prism://search?q=${encodeURIComponent(query)}${kind === 'all' ? '' : `&t=${kind}`}`

export type SearchEngineId = 'prism' | 'google' | 'bing' | 'duckduckgo' | 'yahoo'

/** The search engines the search bar can use. Prism Search is Prism's own results page. */
export const SEARCH_ENGINES: { id: SearchEngineId; name: string; url: (q: string) => string }[] = [
  { id: 'prism', name: 'Prism Search', url: (q) => prismSearchUrl(q) },
  { id: 'google', name: 'Google', url: googleSearchUrl },
  { id: 'bing', name: 'Bing', url: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}` },
  { id: 'duckduckgo', name: 'DuckDuckGo', url: (q) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}` },
  { id: 'yahoo', name: 'Yahoo', url: (q) => `https://search.yahoo.com/search?p=${encodeURIComponent(q)}` }
]

export const engineName = (engine?: string): string => SEARCH_ENGINES.find((e) => e.id === engine)?.name ?? 'Prism Search'

export const searchUrl = (query: string, engine: SearchEngineId = 'prism'): string =>
  (SEARCH_ENGINES.find((e) => e.id === engine) ?? SEARCH_ENGINES[0]).url(query)

export function parseOmnibox(raw: string, askMode = false, opts: OmniboxOptions = {}): OmniboxAction | null {
  const text = raw.trim()
  if (!text) return null

  if (text.startsWith('>')) {
    const prompt = text.slice(1).trim()
    return prompt ? { kind: 'ask', prompt } : null
  }
  if (askMode) return { kind: 'ask', prompt: text }

  const wf = /^\/([a-z0-9][\w-]*)(?:\s+([\s\S]*))?$/i.exec(text)
  if (wf) return { kind: 'workflow', name: wf[1].toLowerCase(), input: (wf[2] ?? '').trim() }

  const sc = /^(\S+)\s+([\s\S]+)$/.exec(text)
  const template = sc && opts.shortcuts?.[sc[1].toLowerCase()]
  if (sc && template) {
    return { kind: 'search', url: template.replace('%s', encodeURIComponent(sc[2].trim())), query: sc[2].trim() }
  }

  const url = toUrl(text)
  if (url) return { kind: 'navigate', url }

  return { kind: 'search', url: searchUrl(text, opts.engine), query: text }
}

export function toUrl(text: string): string | null {
  if (/\s/.test(text)) return null
  if (/^(https?|prism):\/\/\S+$/i.test(text) || /^about:blank$/i.test(text)) return text
  if (/^localhost(:\d+)?(\/\S*)?$/i.test(text)) return `http://${text}`
  if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/\S*)?$/.test(text)) return `http://${text}`
  // host.tld[:port][/path], where the TLD has at least two letters
  if (/^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(text)) return `https://${text}`
  return null
}

export const INTERNAL_PAGES: Record<string, string> = {
  'prism://home': 'New tab',
  'prism://settings': 'Settings',
  'prism://hub': 'Prism Dashboard',
  'prism://security': 'Security',
  'prism://passwords': 'Password manager',
  'prism://spaces': 'Virtual browsers',
  'prism://briefcase': 'Briefcase',
  'prism://runnit': 'Runnit',
  'prism://smartbox': 'SmartBox',
  'prism://calendar': 'Calendar',
  'prism://pdf': 'PDF',
  'prism://workflows': 'Prism Dashboard',
  'prism://downloads': 'Downloads',
  'prism://safety': 'Check a file',
  'prism://warning': 'Dangerous site',
  'prism://welcome': 'Welcome to Prism',
  'prism://store': 'Prism Store',
  'prism://files': 'Briefcase',
  'prism://history': 'History'
}

/**
 * Prism pages drawn by the shell UI. `prism://files/...` is different: those are pages Claude
 * built (dashboards, lessons), shown in a sandboxed website view.
 */
export const isInternalUrl = (url: string): boolean => url.startsWith('prism://') && !url.startsWith('prism://files/')

/** The route of a Prism page: "prism://sheet/abc?x" → { page: "sheet", arg: "abc" }. */
export function internalRoute(url: string): { page: string; arg: string; params: URLSearchParams } {
  const m = /^prism:\/\/([a-z]+)\/?([^?#]*)(?:\?([^#]*))?/i.exec(url)
  return { page: (m?.[1] ?? 'home').toLowerCase(), arg: decodeURIComponent(m?.[2] ?? ''), params: new URLSearchParams(m?.[3] ?? '') }
}

/** True when `url` is a Prism page Prism knows how to draw. */
export function isKnownInternal(url: string): boolean {
  if (INTERNAL_PAGES[url]) return true
  const { page, arg } = internalRoute(url)
  if (page === 'settings') return true
  if (page === 'search') return true
  if (['hub', 'warning', 'security', 'passwords', 'briefcase', 'runnit', 'smartbox', 'calendar', 'pdf'].includes(page)) return true
  if (page === 'slides' && arg) return true
  if ((page === 'sheet' || page === 'doc') && arg) return true
  return false
}
