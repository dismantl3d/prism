import { useEffect, useMemo, useRef, useState } from 'react'
import { engineName, parseOmnibox, type OmniboxAction, type OmniboxOptions } from '@shared/omnibox'
import type { HistoryEntry, PrismConfig, TabInfo, WorkflowInfo } from '@shared/types'
import { buildSuggestions, type Suggestion } from '../omniSuggest'
import { BoltIcon, BookmarkIcon, ClockIcon, GearIcon, GlobeIcon, SearchIcon, SparkIcon, StarIcon, TabsIcon } from './icons'
import { openService, ServiceIcon } from './Launcher'
import { Tip } from './Tip'

export interface FocusSignal {
  n: number
  ask: boolean
}

interface Props {
  variant: 'bar' | 'hero'
  /** URL to show while the bar isn't being edited. */
  currentUrl?: string
  workflows: WorkflowInfo[]
  focusSignal?: FocusSignal
  placeholder?: string
  options?: OmniboxOptions
  /** The bookmark star at the end of the address bar. */
  star?: { on: boolean; toggle: () => void }
  /** Autocomplete as the user types: open tabs, Prism apps, bookmarks, history, workflows, search. */
  suggest?: { config: PrismConfig }
  onAction: (action: OmniboxAction, raw: string) => void
}

type Found = { pages: HistoryEntry[]; searches: string[] }
const NO_HISTORY: Found = { pages: [], searches: [] }

export function Omnibar({ variant, currentUrl = '', workflows, focusSignal, placeholder, options, star, suggest, onAction }: Props) {
  const [text, setText] = useState(currentUrl)
  const [editing, setEditing] = useState(false)
  const [askMode, setAskMode] = useState(false)
  // Autocomplete: the highlighted row, and what the main process found for recent text.
  const [sel, setSel] = useState(0)
  const [typed, setTyped] = useState(false)
  const [openTabs, setOpenTabs] = useState<{ tabs: TabInfo[]; activeId: number }>({ tabs: [], activeId: 0 })
  const [hist, setHist] = useState<{ q: string; v: Found }>({ q: '', v: NO_HISTORY })
  const [remote, setRemote] = useState<{ q: string; v: string[] }>({ q: '', v: [] })
  const input = useRef<HTMLInputElement>(null)
  const listId = useRef(`omni-${Math.random().toString(36).slice(2, 8)}`).current

  useEffect(() => {
    if (!editing) setText(currentUrl)
  }, [currentUrl, editing])

  useEffect(() => {
    if (!focusSignal?.n) return
    setAskMode(focusSignal.ask)
    if (focusSignal.ask) setText('')
    input.current?.focus()
    requestAnimationFrame(() => input.current?.select())
  }, [focusSignal?.n, focusSignal?.ask])

  const action = useMemo(() => parseOmnibox(text, askMode, options), [text, askMode, options])

  // When the user pauses on what will be a Prism Search, start fetching it: Enter then shows results sooner.
  useEffect(() => {
    if (!editing || action?.kind !== 'search' || !action.url.startsWith('prism://search') || action.query.length < 3) return
    const t = setTimeout(() => void window.prism.search.query(action.query, 'all'), 300)
    return () => clearTimeout(t)
  }, [editing, action])
  const completion = useMemo(() => {
    const m = /^\/([\w-]*)$/.exec(text.trim())
    if (!m) return undefined
    return workflows.find((w) => w.name.startsWith(m[1].toLowerCase()) && w.name !== m[1].toLowerCase())
  }, [text, workflows])

  // History answers in a few milliseconds; Google's suggestions wait for a short pause in typing.
  const q = text.trim()
  const lower = q.toLowerCase()
  const wantSuggest = Boolean(suggest) && editing && typed && q.length > 0
  useEffect(() => {
    if (!wantSuggest || askMode || /^[>/]/.test(q)) return
    let live = true
    void window.prism.omnibox.history(q).then((v) => live && setHist({ q, v }))
    const t = setTimeout(() => void window.prism.omnibox.remote(q).then((v) => live && setRemote({ q, v })), 140)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [wantSuggest, q, askMode])

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!wantSuggest || !suggest) return []
    // While newer results load, keep the last ones that still fit what's typed, so the list doesn't flicker.
    const fits = (k: string): boolean => k.length > 0 && lower.startsWith(k.toLowerCase())
    const first = lower.split(/\s+/)[0]
    const history = hist.q === q ? hist.v : fits(hist.q) ? { pages: hist.v.pages.filter((p) => `${p.title} ${p.url}`.toLowerCase().includes(first)), searches: hist.v.searches.filter((x) => x.toLowerCase().startsWith(lower)) } : NO_HISTORY
    const fromGoogle = remote.q === q ? remote.v : fits(remote.q) ? remote.v.filter((x) => x.toLowerCase().startsWith(lower)) : []
    return buildSuggestions(text, askMode, options ?? {}, { tabs: openTabs.tabs, activeTab: openTabs.activeId, bookmarks: suggest.config.bookmarks, workflows, history, remote: fromGoogle })
  }, [wantSuggest, suggest, text, q, lower, askMode, options, openTabs, workflows, hist, remote])
  useEffect(() => setSel(0), [q, askMode])
  const showList = suggestions.length > 1

  // In the toolbar the list hangs over the page, and website views draw above the shell.
  useEffect(() => {
    if (variant === 'bar') window.dispatchEvent(new CustomEvent('prism-omni-suggest', { detail: showList }))
  }, [variant, showList])
  useEffect(
    () => () => {
      if (variant === 'bar') window.dispatchEvent(new CustomEvent('prism-omni-suggest', { detail: false }))
    },
    [variant]
  )

  const hint = describe(action, workflows, completion, engineName(options?.engine))

  const finish = (): void => {
    setAskMode(false)
    setEditing(false)
    setTyped(false)
    input.current?.blur()
  }

  const submit = (): void => {
    if (showList && sel > 0 && suggestions[sel]) return pick(suggestions[sel])
    if (!action) return
    onAction(action, text.trim())
    if (variant === 'hero' || action.kind === 'ask' || action.kind === 'workflow') setText(variant === 'hero' ? '' : currentUrl)
    finish()
  }

  /** Runs a suggestion. Rows that need more typing (a workflow that takes input) fill the bar instead. */
  function pick(sg: Suggestion): void {
    if (sg.id === 'typed') return submitTyped()
    if (sg.kind === 'tab' && sg.tabId !== undefined) {
      void window.prism.tabs.activate(sg.tabId)
      setText(currentUrl)
      return finish()
    }
    if (sg.service) {
      openService(sg.service, (url) => onAction({ kind: 'navigate', url }, url), { dock: () => window.dispatchEvent(new Event('prism-open-dock')) })
      setText(variant === 'hero' ? '' : currentUrl)
      return finish()
    }
    if (!sg.action && sg.fill) {
      setText(sg.fill)
      setSel(0)
      input.current?.focus()
      return
    }
    const act: OmniboxAction | null = sg.action ?? (sg.url ? { kind: 'navigate', url: sg.url } : null)
    if (!act) return
    onAction(act, act.kind === 'search' ? act.query : act.kind === 'navigate' ? act.url : sg.title)
    setText(variant === 'hero' || act.kind !== 'navigate' ? (variant === 'hero' ? '' : currentUrl) : act.url)
    finish()
  }
  function submitTyped(): void {
    if (!action) return
    onAction(action, text.trim())
    if (variant === 'hero' || action.kind === 'ask' || action.kind === 'workflow') setText(variant === 'hero' ? '' : currentUrl)
    finish()
  }

  // At rest, show the address the way browsers do: the site in full strength, the rest quieter.
  const pretty = !editing && variant === 'bar' && currentUrl && text === currentUrl ? splitUrl(currentUrl) : null

  return (
    <div className={`omnibar omnibar-${variant}${askMode || action?.kind === 'ask' ? ' asking' : ''}${showList ? ' suggesting' : ''}`}>
      <span className="omni-icon">{icon(action)}</span>
      {pretty?.insecure && <span className="omni-insecure">Not secure</span>}
      {pretty && (
        <span className="omni-url" aria-hidden="true">
          <span className="omni-host">{pretty.host}</span>
          <span className="omni-rest">{pretty.rest}</span>
        </span>
      )}
      <input
        ref={input}
        className={`omni-input${pretty ? ' showing-url' : ''}`}
        aria-label="Search or address"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={showList ? listId : undefined}
        aria-activedescendant={showList ? `${listId}-${sel}` : undefined}
        value={text}
        spellCheck={false}
        placeholder={
          askMode
            ? 'Ask Claude about this page or anything else…'
            : (placeholder ?? `Search ${engineName(options?.engine)}, type a URL, > to ask Claude, / for workflows`)
        }
        onFocus={(e) => {
          setEditing(true)
          e.currentTarget.select()
          if ((options?.engine ?? 'prism') === 'prism') void window.prism.search.warm()
          if (suggest) void window.prism.tabs.state().then((st) => setOpenTabs({ tabs: st.tabs, activeId: st.activeId }))
        }}
        onBlur={() => {
          setEditing(false)
          setAskMode(false)
          setTyped(false)
        }}
        onChange={(e) => {
          setText(e.target.value)
          setTyped(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            submit()
          } else if (e.key === 'ArrowDown' && showList) {
            e.preventDefault()
            setSel((i) => (i + 1) % suggestions.length)
          } else if (e.key === 'ArrowUp' && showList) {
            e.preventDefault()
            setSel((i) => (i - 1 + suggestions.length) % suggestions.length)
          } else if (e.key === 'Escape') {
            // First Esc closes the list, the next one puts the address back.
            if (showList) {
              setTyped(false)
              return
            }
            setText(currentUrl)
            setAskMode(false)
            input.current?.blur()
          } else if (e.key === 'Tab' && !e.shiftKey) {
            e.preventDefault()
            const row = showList && sel > 0 ? suggestions[sel] : undefined
            if (row?.fill) setText(row.fill)
            else if (row && (row.kind === 'search' || row.kind === 'history' || row.kind === 'bookmark')) setText(row.kind === 'search' ? `${row.title} ` : (row.url ?? row.title))
            else if (completion) setText(`/${completion.name} `)
            else setAskMode((a) => !a)
            if (row) setSel(0)
          }
        }}
      />
      {editing && hint && !showList && <span className="omni-hint">{hint}</span>}
      {star && !editing && (
        <Tip label={star.on ? 'Edit bookmark' : 'Bookmark this tab'} shortcut="Ctrl+D" placement="left">
          <button className={`omni-star${star.on ? ' on' : ''}`} aria-label={star.on ? 'Edit bookmark' : 'Bookmark this tab'} aria-pressed={star.on} onMouseDown={(e) => e.preventDefault()} onClick={star.toggle}>
            <StarIcon size={16} filled={star.on} />
          </button>
        </Tip>
      )}
      {showList && (
        <ul className="omni-suggest" id={listId} role="listbox" aria-label="Suggestions" onMouseDown={(e) => e.preventDefault()}>
          {suggestions.map((sg, i) => (
            <li
              key={sg.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === sel}
              className={`omni-row k-${sg.kind}${i === sel ? ' on' : ''}`}
              onMouseMove={() => i !== sel && setSel(i)}
              onClick={() => pick(sg)}
            >
              <span className="omni-row-icon">{rowIcon(sg)}</span>
              <span className="omni-row-title">{highlight(sg.title, q)}</span>
              {sg.detail && <span className="omni-row-detail">{sg.detail}</span>}
              {i === sel && <kbd className="omni-row-key">{sg.fill && !sg.action ? 'Tab' : '↵'}</kbd>}
            </li>
          ))}
          <li className="omni-foot" aria-hidden="true">
            ↑↓ choose · ↵ open · Tab fill in · Esc close
          </li>
        </ul>
      )}
    </div>
  )
}

/** The typed text in bold inside a suggestion. */
function highlight(title: string, q: string) {
  const i = q ? title.toLowerCase().indexOf(q.toLowerCase()) : -1
  if (i < 0) return title
  return (
    <>
      {title.slice(0, i)}
      <b>{title.slice(i, i + q.length)}</b>
      {title.slice(i + q.length)}
    </>
  )
}

function rowIcon(sg: Suggestion) {
  switch (sg.kind) {
    case 'ask':
      return <SparkIcon size={15} />
    case 'workflow':
      return <BoltIcon size={15} />
    case 'tab':
      return <TabsIcon size={15} />
    case 'service':
      return <ServiceIcon id={sg.service?.id ?? ''} size={15} />
    case 'settings':
      return <GearIcon size={15} />
    case 'bookmark':
      return <BookmarkIcon size={15} />
    case 'history':
      return <ClockIcon size={15} />
    case 'typed':
      return <GlobeIcon size={15} />
    default:
      return <SearchIcon size={15} />
  }
}

function splitUrl(url: string): { host: string; rest: string; insecure: boolean } | null {
  try {
    const u = new URL(url)
    if (!/^https?:$/.test(u.protocol)) return null
    const rest = `${u.pathname === '/' ? '' : u.pathname}${u.search}${u.hash}`
    return { host: u.host.replace(/^www\./, ''), rest, insecure: u.protocol === 'http:' && u.hostname !== 'localhost' }
  } catch {
    return null
  }
}

function icon(action: OmniboxAction | null) {
  switch (action?.kind) {
    case 'ask':
      return <SparkIcon />
    case 'workflow':
      return <BoltIcon />
    case 'navigate':
      return <GlobeIcon />
    default:
      return <SearchIcon />
  }
}

function describe(action: OmniboxAction | null, workflows: WorkflowInfo[], completion: WorkflowInfo | undefined, engine: string): string {
  if (completion) return `Tab ↹ /${completion.name} — ${completion.title}`
  if (!action) return 'Tab ↹ ask Claude'
  switch (action.kind) {
    case 'ask':
      return 'Enter ↵ ask Claude'
    case 'workflow': {
      const wf = workflows.find((w) => w.name === action.name)
      return wf ? `Run /${wf.name} — ${wf.title}` : `No such workflow — Enter searches ${engine}`
    }
    case 'navigate':
      return 'Open site'
    case 'search':
      return action.url.startsWith('prism://') || action.url.includes('google.') ? `Search ${engine} · Tab ↹ ask Claude` : `Search ${hostOf(action.url)}`
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}
