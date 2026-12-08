import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { engineName, parseOmnibox, searchUrl, type OmniboxAction } from '@shared/omnibox'
import type { PrismConfig, TabsState } from '@shared/types'
import { BoltIcon, CloseIcon, CodeIcon, DocIcon, GearIcon, LearnIcon, LensIcon, PlusIcon, ReloadIcon, SearchIcon, SheetIcon, SparkIcon, SplitIcon } from './icons'
import { SERVICES } from '@shared/services'
import { createIn, openService, ServiceIcon } from './Launcher'
import { TabIcon } from './TabIcon'

interface Item {
  id: string
  group: 'Tabs' | 'Workflows' | 'Apps' | 'Actions' | 'Styles' | 'Claude'
  label: string
  hint?: string
  shortcut?: string
  icon: ReactNode
  /** Return true to keep the palette open (e.g. a workflow waiting for input). */
  run: () => boolean | void
}

interface Props {
  tabs: TabsState
  config: PrismConfig
  onClose: () => void
  onAction: (action: OmniboxAction, raw: string) => void
  onToggleDock: () => void
  onLens: () => void
}

const GROUP_ORDER: Item['group'][] = ['Claude', 'Tabs', 'Apps', 'Workflows', 'Actions', 'Styles']

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Every word of the query must appear; matches at the start of the label rank first. */
function score(item: Item, q: string): number {
  if (!q) return 1
  const hay = `${item.label} ${item.hint ?? ''}`.toLowerCase()
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.every((w) => hay.includes(w))) return 0
  return item.label.toLowerCase().startsWith(words[0]) ? 3 : 2
}

export function CommandPalette({ tabs, config, onClose, onAction, onToggleDock, onLens }: Props) {
  const { prism } = window
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => input.current?.focus(), [])

  const go = (url: string): void => void prism.tabs.navigate(tabs.activeId, url)

  const items = useMemo<Item[]>(() => {
    const active = tabs.tabs.find((t) => t.id === tabs.activeId)
    const base: Item[] = [
      ...tabs.tabs.map<Item>((t) => ({
        id: `tab-${t.id}`,
        group: 'Tabs',
        label: t.title,
        hint: t.internal ? 'Prism' : host(t.url),
        icon: <TabIcon tab={t} />,
        run: () => void prism.tabs.activate(t.id)
      })),
      ...config.workflows.map<Item>((w) => ({
        id: `wf-${w.name}`,
        group: 'Workflows',
        label: `/${w.name}`,
        hint: w.title,
        icon: <BoltIcon />,
        run: () => {
          if (w.input) {
            setQuery(`/${w.name} `)
            return true
          }
          void prism.claude.runWorkflow(w.name, '')
        }
      })),
      { id: 'new-tab', group: 'Actions', label: 'New tab', shortcut: 'Ctrl+T', icon: <PlusIcon />, run: () => void prism.tabs.create() },
      {
        id: 'close-tab',
        group: 'Actions',
        label: 'Close tab',
        shortcut: 'Ctrl+W',
        icon: <CloseIcon size={15} />,
        run: () => void prism.tabs.close(tabs.activeId)
      },
      { id: 'reload', group: 'Actions', label: 'Reload page', shortcut: 'F5', icon: <ReloadIcon />, run: () => void prism.tabs.reload() },
      { id: 'dock', group: 'Actions', label: 'Open or close the Claude dock', shortcut: 'Ctrl+Space', icon: <SparkIcon />, run: onToggleDock },
      { id: 'new-chat', group: 'Actions', label: 'New Claude chat', icon: <SparkIcon />, run: () => void prism.dock.newChat('chat') },
      { id: 'new-lesson', group: 'Actions', label: 'New lesson in Learning mode', icon: <LearnIcon />, run: () => { void prism.dock.newChat('learn'); onToggleDock() } },
      { id: 'lens', group: 'Actions', label: 'Ask Claude about part of the screen', shortcut: 'Ctrl+Shift+Space', icon: <LensIcon />, run: onLens },
      ...(active
        ? [{ id: 'split', group: 'Actions' as const, label: tabs.split ? 'Exit split screen' : 'Split screen with a new tab', icon: <SplitIcon />, run: () => void (tabs.split ? prism.tabs.unsplit() : prism.tabs.create('prism://home').then((id) => prism.tabs.split(id))) }]
        : []),
      ...(active && !active.internal ? [{ id: 'devtools', group: 'Actions' as const, label: 'Developer tools', shortcut: 'F12', icon: <CodeIcon />, run: () => void prism.tabs.toggleDevtools() }] : []),
      { id: 'new-sheet', group: 'Actions', label: 'New sheet', icon: <SheetIcon />, run: () => void prism.files.create('sheet').then((id) => prism.tabs.create(`prism://sheet/${id}`)) },
      { id: 'new-doc', group: 'Actions', label: 'New doc', icon: <DocIcon />, run: () => void prism.files.create('doc').then((id) => prism.tabs.create(`prism://doc/${id}`)) },
      { id: 'new-slides', group: 'Actions', label: 'New presentation', icon: <DocIcon />, run: () => void prism.slides.create('Untitled presentation').then((id) => prism.tabs.create(`prism://slides/${id}`)) },
      // Every Prism app and page, from the same list as the New Tab launcher.
      ...SERVICES.filter((s) => s.action !== 'palette').map<Item>((s) => ({
        id: `svc-${s.id}`,
        group: 'Apps',
        label: s.title,
        hint: s.description,
        shortcut: s.id === 'history' ? 'Ctrl+H' : undefined,
        icon: <ServiceIcon id={s.id} size={16} />,
        run: () => openService(s, go, { dock: onToggleDock })
      })),
      { id: 'new-email', group: 'Actions', label: 'New email', hint: 'SmartBox', icon: <DocIcon />, run: () => void createIn('mail', go) },
      { id: 'new-project', group: 'Actions', label: 'New code project', hint: 'Runnit', icon: <CodeIcon />, run: () => void createIn('project', go) },
      ...(active && !active.internal
        ? [{ id: 'copy-url', group: 'Actions' as const, label: 'Copy page address', hint: host(active.url), icon: <CopyGlyph />, run: () => void prism.copy(active.url) }]
        : []),
      { id: 'folder', group: 'Actions', label: 'Open Prism folder', hint: 'Customize with Claude Code', icon: <GearIcon />, run: () => void prism.config.openFolder() },
      ...config.presets.map<Item>((p) => ({
        id: `style-${p.name}`,
        group: 'Styles',
        label: `Style: ${p.title}`,
        hint: config.theme.preset === p.name ? 'Current' : undefined,
        icon: <span className="swatch" style={{ background: p.tokens['accent'] }} />,
        run: () => void prism.config.setPreset(p.name)
      }))
    ]
    return base
  }, [tabs, config])

  const results = useMemo<Item[]>(() => {
    const q = query.trim()
    const typed = parseOmnibox(q, false, { engine: config.settings.search.engine })
    // Slash and > prefixes behave exactly like the search bar.
    if (typed && (typed.kind === 'ask' || (typed.kind === 'workflow' && /^\/\S+\s+\S/.test(query)))) {
      return [
        {
          id: 'typed',
          group: 'Claude' as const,
          label: typed.kind === 'ask' ? `Ask Claude: ${typed.prompt}` : `Run ${q}`,
          icon: typed.kind === 'ask' ? <SparkIcon /> : <BoltIcon />,
          run: () => onAction(typed, q)
        }
      ]
    }
    const matched = items
      .map((item) => ({ item, s: score(item, q) }))
      .filter((m) => m.s > 0)
      .sort((a, b) => GROUP_ORDER.indexOf(a.item.group) - GROUP_ORDER.indexOf(b.item.group) || b.s - a.s)
      .map((m) => m.item)
    if (!q) return matched
    const fallback: Item[] = [
      { id: 'ask', group: 'Claude', label: `Ask Claude: ${q}`, icon: <SparkIcon />, run: () => onAction({ kind: 'ask', prompt: q }, q) },
      {
        id: 'search',
        group: 'Claude',
        label: `${config.settings.search.engine === 'prism' ? 'Prism Search' : `Search ${engineName(config.settings.search.engine)}`}: ${q}`,
        icon: <SearchIcon />,
        run: () => onAction({ kind: 'search', url: searchUrl(q, config.settings.search.engine), query: q }, q)
      }
    ]
    // A question reads as a question: lead with Claude. Otherwise lead with what matched.
    const question = /\?$/.test(q) || q.split(/\s+/).length >= 4 || matched.length === 0
    return question ? [...fallback, ...matched] : [...matched, ...fallback]
  }, [items, query, onAction, config])

  useEffect(() => setIndex(0), [query])
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [index])

  const choose = (item: Item | undefined): void => {
    if (!item) return
    if (item.run() !== true) onClose()
  }

  let lastGroup = ''
  return (
    <div className="palette-scrim" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-label="Command palette" onMouseDown={(e) => e.stopPropagation()}>
        <div className="palette-input">
          <SearchIcon />
          <input
            ref={input}
            value={query}
            spellCheck={false}
            placeholder="Search tabs, workflows and actions, or ask Claude…"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={results[index] ? `pal-${results[index].id}` : undefined}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setIndex((i) => Math.min(i + 1, results.length - 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setIndex((i) => Math.max(i - 1, 0))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                choose(results[index])
              } else if (e.key === 'Escape') {
                e.preventDefault()
                onClose()
              }
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="palette-list" id="palette-list" role="listbox" ref={list}>
          {results.length === 0 && <p className="palette-empty">Nothing matches.</p>}
          {results.map((item, i) => {
            const heading = item.group !== lastGroup ? item.group : null
            lastGroup = item.group
            return (
              <div key={item.id}>
                {heading && <div className="palette-group">{heading}</div>}
                <div
                  id={`pal-${item.id}`}
                  role="option"
                  aria-selected={i === index}
                  className="palette-item"
                  onMouseMove={() => setIndex(i)}
                  onClick={() => choose(item)}
                >
                  <span className="palette-icon">{item.icon}</span>
                  <span className="palette-label">{item.label}</span>
                  {item.hint && <span className="palette-hint">{item.hint}</span>}
                  {item.shortcut && <kbd>{item.shortcut}</kbd>}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

const CopyGlyph = () => (
  <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
  </svg>
)
