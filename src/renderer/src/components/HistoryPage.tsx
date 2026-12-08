import { useEffect, useRef, useState } from 'react'
import type { HistoryEntry, PrismConfig, PromptEntry } from '@shared/types'
import { faviconFor, hostOf } from '../state'
import { CheckIcon, ClockIcon, CloseIcon, SearchIcon, SparkIcon, TrashIcon } from './icons'
import { toast } from './Toasts'
import { SiteIcon } from './TabIcon'

function dayLabel(t: number): string {
  const d = new Date(t)
  const today = new Date()
  const y = new Date(Date.now() - 86400_000)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })
}

/** prism://history: pages you visited and questions you asked Claude, while tracking is on. */
export function HistoryPage({ config, go, embedded }: { config: PrismConfig; go: (url: string) => void; embedded?: boolean }) {
  const { prism } = window
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<'visits' | 'prompts'>('visits')
  const [data, setData] = useState<{ visits: HistoryEntry[]; prompts: PromptEntry[] }>()
  const load = (): void => void prism.history.list(q).then(setData)
  useEffect(load, [q])
  // New visits appear as they happen.
  useEffect(() => prism.onHistoryChange(() => load()), [q])
  const tracking = config.settings.privacy.tracking
  // Selection: keys are "kind:time". Shift+click selects a range from the last click; Ctrl+click toggles one.
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const anchor = useRef<number | null>(null)
  useEffect(() => {
    setSelected(new Set())
    anchor.current = null
  }, [tab, q])

  const list = tab === 'visits' ? (data?.visits ?? []) : (data?.prompts ?? [])
  const groups: { day: string; items: (HistoryEntry | PromptEntry)[] }[] = []
  const kindOf = (item: HistoryEntry | PromptEntry): 'visit' | 'prompt' => ('url' in item ? 'visit' : 'prompt')
  const keyOf = (item: HistoryEntry | PromptEntry): string => `${kindOf(item)}:${item.time}`
  const pick = (index: number, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }, toggleOnly = false): void => {
    setSelected((cur) => {
      const next = new Set(cur)
      if (e.shiftKey && anchor.current !== null) {
        const [a, b] = [Math.min(anchor.current, index), Math.max(anchor.current, index)]
        if (!(e.ctrlKey || e.metaKey)) next.clear()
        for (let i = a; i <= b; i++) next.add(keyOf(list[i]))
      } else {
        const k = keyOf(list[index])
        if (next.has(k)) next.delete(k)
        else next.add(k)
        anchor.current = index
      }
      if (!toggleOnly && !e.shiftKey) anchor.current = index
      return next
    })
  }
  const deleteSelected = async (): Promise<void> => {
    const items = [...selected].map((k) => {
      const [kind, time] = k.split(':')
      return { kind: kind as 'visit' | 'prompt', time: Number(time) }
    })
    await prism.history.removeMany(items)
    setSelected(new Set())
    toast(`Deleted ${items.length} item${items.length === 1 ? '' : 's'} from history`)
    load()
  }
  const flatIndex = new Map(list.map((item, i) => [keyOf(item), i]))
  for (const item of list) {
    const day = dayLabel(item.time)
    if (groups[groups.length - 1]?.day !== day) groups.push({ day, items: [] })
    groups[groups.length - 1].items.push(item)
  }

  return (
    <div className={embedded ? 'history embedded' : 'page history'}>
      {!embedded && (
        <div className="page-head">
          <span className="page-icon"><ClockIcon size={22} /></span>
          <h1>History</h1>
        </div>
      )}
      {!tracking && (
        <div className="notice">
          <p>
            <strong>History is off.</strong> Prism isn't keeping the pages you visit or the questions you ask Claude. Turn it on to get search
            results and answers that fit you better.
          </p>
          <button className="primary small" onClick={() => void prism.config.updateSettings({ privacy: { ...config.settings.privacy, tracking: true } })}>
            Turn on history
          </button>
        </div>
      )}
      <div className="history-tools">
        <div className="segmented" role="tablist">
          <button role="tab" aria-selected={tab === 'visits'} className={tab === 'visits' ? 'on' : ''} onClick={() => setTab('visits')}>Pages</button>
          <button role="tab" aria-selected={tab === 'prompts'} className={tab === 'prompts' ? 'on' : ''} onClick={() => setTab('prompts')}>Claude questions</button>
        </div>
        <label className="search-input">
          <SearchIcon size={15} />
          <input value={q} placeholder="Search history" aria-label="Search history" onChange={(e) => setQ(e.target.value)} />
        </label>
        <span className="spacer" />
        {selected.size > 0 && (
          <div className="history-selection" role="toolbar" aria-label="Selected history">
            <span>{selected.size} selected</span>
            <button className="primary small" onClick={() => void deleteSelected()}>
              <TrashIcon size={13} /> Delete
            </button>
            <button className="icon-button small" aria-label="Clear selection" onClick={() => setSelected(new Set())}>
              <CloseIcon size={13} />
            </button>
          </div>
        )}
        <button
          className="ghost small"
          onClick={() => setSelected(selected.size === list.length ? new Set() : new Set(list.map(keyOf)))}
          disabled={list.length === 0}
        >
          {selected.size === list.length && list.length > 0 ? 'Select none' : 'Select all'}
        </button>
        <button
          className="ghost small"
          disabled={!data || (data.visits.length === 0 && data.prompts.length === 0)}
          onClick={async () => {
            if (!confirm('Clear all history and Claude questions? This can’t be undone.')) return
            await prism.history.clear()
            load()
          }}
        >
          Clear all
        </button>
      </div>
      {data && list.length === 0 && (tracking || q) && <p className="empty-note">{q ? 'Nothing matches that search.' : tab === 'visits' ? 'No pages yet.' : 'No questions yet.'}</p>}
      {groups.map((g) => (
        <section key={g.day} className="history-day">
          <h2>{g.day}</h2>
          <ul>
            {g.items.map((item) => {
              const visit = 'url' in item
              const idx = flatIndex.get(keyOf(item)) ?? 0
              const on = selected.has(keyOf(item))
              return (
                <li key={item.time} className={on ? 'selected' : ''}>
                  <button
                    className={`history-check${on ? ' on' : ''}${selected.size ? ' shown' : ''}`}
                    role="checkbox"
                    aria-checked={on}
                    aria-label={`Select ${visit ? item.title : item.text}`}
                    onClick={(e) => pick(idx, e, true)}
                  >
                    {on && <CheckIcon size={11} />}
                  </button>
                  <span className="history-time">{new Date(item.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                  {visit ? (
                    <button
                      className="history-row"
                      onClick={(e) => {
                        if (e.shiftKey || e.ctrlKey || e.metaKey || selected.size) pick(idx, e)
                        else go(item.url)
                      }}
                    >
                      <SiteIcon src={faviconFor(item.url)} size={16} />
                      <span className="history-title">{item.title}</span>
                      <span className="history-host">{hostOf(item.url)}</span>
                    </button>
                  ) : (
                    <div className="history-row" onClick={(e) => pick(idx, e)}>
                      <SparkIcon size={15} />
                      <span className="history-title">{item.text}</span>
                      <span className="history-host">{item.source}</span>
                    </div>
                  )}
                  <button
                    className="icon-button"
                    aria-label="Remove from history"
                    onClick={async () => {
                      await prism.history.remove(item.time, visit ? 'visit' : 'prompt')
                      load()
                    }}
                  >
                    <TrashIcon size={14} />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
