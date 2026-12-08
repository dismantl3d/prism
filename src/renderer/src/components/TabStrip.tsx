import { useEffect, useRef, useState } from 'react'
import type { Space, TabInfo, TabsState } from '@shared/types'
import { hostOf } from '../state'
import { CloseIcon, PlusIcon, SplitIcon } from './icons'
import { PrismLogo } from './PrismLogo'
import { TabIcon } from './TabIcon'
import { Tip } from './Tip'

function hostLabel(tab: TabInfo): string {
  return tab.internal ? 'Prism' : hostOf(tab.url)
}

/** Chrome-style hover card: appears after a pause, then follows the pointer across tabs instantly. */
function useHoverCard() {
  const [hovered, setHovered] = useState<{ id: number; left: number } | null>(null)
  const warm = useRef(false)
  const timer = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const enter = (id: number, el: HTMLElement): void => {
    window.clearTimeout(timer.current)
    const left = el.getBoundingClientRect().left
    if (warm.current) setHovered({ id, left })
    else
      timer.current = window.setTimeout(() => {
        warm.current = true
        setHovered({ id, left })
      }, 550)
  }
  const leaveStrip = (): void => {
    window.clearTimeout(timer.current)
    setHovered(null)
    // Stay "warm" briefly so re-entering the strip shows cards without the delay again.
    timer.current = window.setTimeout(() => (warm.current = false), 400)
  }
  return { hovered, enter, leaveStrip, dismiss: () => setHovered(null) }
}

export function TabStrip({ state, spaces = [], vertical = false, renaming, onRenamed }: { state: TabsState; spaces?: Space[]; vertical?: boolean; renaming?: string | null; onRenamed?: () => void }) {
  const { tabs } = window.prism
  const card = useHoverCard()
  const [dragId, setDragId] = useState<number | null>(null)
  // Closed tabs linger for a moment as "ghosts" so they can shrink away instead of vanishing.
  const prev = useRef<TabInfo[]>(state.tabs)
  const [ghosts, setGhosts] = useState<{ tab: TabInfo; index: number }[]>([])
  // When each tab was first drawn; those present at startup count as old.
  const born = useRef(new Map<number, number>(state.tabs.map((t) => [t.id, 0])))
  useEffect(() => {
    const now = new Set(state.tabs.map((t) => t.id))
    const gone = prev.current.map((t, index) => ({ tab: t, index })).filter((g) => !now.has(g.tab.id))
    prev.current = state.tabs
    if (!gone.length || gone.length > 6) return
    setGhosts((g) => [...g, ...gone])
    // Not cleared when the tabs change again: each ghost always leaves after its animation.
    setTimeout(() => setGhosts((g) => g.filter((x) => !gone.some((y) => y.tab.id === x.tab.id))), 200)
  }, [state.tabs])
  // Tabs that appear after the first paint grow in; the ones there at startup don't animate.
  const fresh = (id: number): boolean => {
    if (!born.current.has(id)) born.current.set(id, Date.now())
    return Date.now() - born.current.get(id)! < 250
  }
  const hoveredTab = card.hovered && state.tabs.find((t) => t.id === card.hovered!.id)
  // The card reaches over the page, so the shell shows a still of the page while it's open.
  const showing = Boolean(hoveredTab && !vertical)
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('prism-hovercard', { detail: showing }))
  }, [showing])
  const split = state.split
  const inSplit = (id: number): boolean => Boolean(split && (split.left === id || split.right === id))
  const activeIndex = state.tabs.findIndex((t) => t.id === state.activeId)
  const groups = new Map((state.groups ?? []).map((g) => [g.id, g]))
  // Keep the active tab in view when the strip scrolls.
  useEffect(() => {
    document.querySelector('.tabs .tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [state.activeId, state.tabs.length])
  const spaceOf = (id?: string): Space | undefined => (id ? spaces.find((s) => s.id === id) : undefined)

  return (
    <div className={`tabstrip${vertical ? ' vertical' : ''}`}>
      <div className="brand" aria-hidden="true">
        <PrismLogo size={18} />
      </div>
      <div
        className={`tabs${state.tabs.length >= 20 ? ' crowded' : ''}`}
        role="tablist"
        aria-label="Tabs"
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        onMouseLeave={card.leaveStrip}
        onWheel={(e) => {
          // Lots of tabs: the wheel scrolls the strip sideways.
          if (!vertical && e.currentTarget.scrollWidth > e.currentTarget.clientWidth) e.currentTarget.scrollLeft += e.deltaY || e.deltaX
        }}
      >
        {state.tabs.map((t, i) => {
          const g = t.group ? groups.get(t.group) : undefined
          const firstOfGroup = g && state.tabs[i - 1]?.group !== g.id
          const chip = firstOfGroup && renaming === g.id ? (
            <input
              key={`g-${g.id}`}
              className="group-chip editing"
              style={{ ['--group-color' as string]: g.color }}
              autoFocus
              defaultValue={g.name}
              aria-label="Group name"
              placeholder="Name this group"
              onBlur={(e) => {
                void tabs.updateGroup(g.id, { name: e.target.value.trim().slice(0, 24) })
                onRenamed?.()
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
              }}
            />
          ) : firstOfGroup ? (
            <button
              key={`g-${g.id}`}
              data-group={g.id}
              className={`group-chip${g.collapsed ? ' collapsed' : ''}`}
              style={{ ['--group-color' as string]: g.color }}
              aria-expanded={!g.collapsed}
              onClick={() => void tabs.updateGroup(g.id, { collapsed: !g.collapsed })}
              onDoubleClick={() => window.dispatchEvent(new CustomEvent('prism-group-panel', { detail: g.id }))}
              onContextMenu={(e) => {
                e.preventDefault()
                window.dispatchEvent(new CustomEvent('prism-group-panel', { detail: g.id }))
              }}
              title={g.collapsed ? `${g.name}: ${state.tabs.filter((x) => x.group === g.id).length} tabs` : g.name}
            >
              {g.name || ' '}
            </button>
          ) : null
          if (g?.collapsed) return chip
          const space = spaceOf(t.space)
          const active = t.id === state.activeId
          // Chrome hides the divider next to the active tab and the one being hovered.
          const quietDivider = active || i === activeIndex - 1
          const ghostsHere = ghosts.filter((g) => Math.min(g.index, state.tabs.length) === i)
          return [
            ...ghostsHere.map((g) => (
              <div key={`ghost-${g.tab.id}`} className="tab closing" aria-hidden="true">
                <span className="tab-icon">
                  <TabIcon tab={g.tab} />
                </span>
                <span className="tab-title">{g.tab.title}</span>
              </div>
            )),
            chip,
            <div
              key={t.id}
              role="tab"
              tabIndex={active ? 0 : -1}
              aria-selected={active}
              aria-label={`${t.title}, ${hostLabel(t)}`}
              draggable
              className={`tab${active ? ' active' : ''}${t.loading ? ' loading' : ''}${quietDivider ? ' no-divider' : ''}${dragId === t.id ? ' dragging' : ''}${inSplit(t.id) ? ' in-split' : ''}${g ? ' grouped' : ''}${t.asleep ? ' asleep' : ''}${fresh(t.id) ? ' opening' : ''}${t.claude ? ' claude-control' : ''}`}
              style={g || space ? { ['--group-color' as string]: g?.color, ['--space-color' as string]: space?.color } : undefined}
              onMouseEnter={(e) => card.enter(t.id, e.currentTarget)}
              onMouseDown={(e) => {
                card.dismiss()
                if (e.button === 1) {
                  e.preventDefault()
                  void tabs.close(t.id)
                } else if (e.button === 0) void tabs.activate(t.id)
              }}
              onContextMenu={(e) => {
                e.preventDefault()
                card.dismiss()
                void tabs.menu(t.id)
              }}
              onDragStart={(e) => {
                setDragId(t.id)
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', t.url)
              }}
              onDragEnd={() => setDragId(null)}
              onDragOver={(e) => {
                if (dragId === null || dragId === t.id) return
                e.preventDefault()
                const r = e.currentTarget.getBoundingClientRect()
                const after = vertical ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2
                const from = state.tabs.findIndex((x) => x.id === dragId)
                let to = after ? i + 1 : i
                if (from < to) to--
                if (from !== to) void tabs.move(dragId, to)
              }}
              onKeyDown={(e) => {
                const fwd = vertical ? 'ArrowDown' : 'ArrowRight'
                const bwd = vertical ? 'ArrowUp' : 'ArrowLeft'
                const dir = e.key === fwd ? 1 : e.key === bwd ? -1 : 0
                if (!dir) return
                const next = state.tabs[(i + dir + state.tabs.length) % state.tabs.length]
                void tabs.activate(next.id)
                requestAnimationFrame(() => (document.querySelector('.tab.active') as HTMLElement | null)?.focus())
              }}
            >
              <span className="tab-icon">
                <TabIcon tab={t} />
              </span>
              <span className="tab-title">{t.title}</span>
              {space && <span className="tab-space" title={`In ${space.name}`} aria-label={`In virtual browser ${space.name}`} />}
              {inSplit(t.id) && (
                <span className="tab-split-mark" aria-label="In split view">
                  <SplitIcon size={12} />
                </span>
              )}
              <button
                className="tab-close"
                aria-label={`Close ${t.title}`}
                tabIndex={-1}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => void tabs.close(t.id)}
              >
                <CloseIcon size={12} />
              </button>
            </div>
          ]
        })}
        {ghosts
          .filter((g) => g.index >= state.tabs.length)
          .map((g) => (
            <div key={`ghost-${g.tab.id}`} className="tab closing" aria-hidden="true">
              <span className="tab-icon">
                <TabIcon tab={g.tab} />
              </span>
              <span className="tab-title">{g.tab.title}</span>
            </div>
          ))}
        <Tip label="New tab" shortcut="Ctrl+T">
          <button className="new-tab" aria-label="New tab" onClick={() => void tabs.create()}>
            <PlusIcon size={18} />
          </button>
        </Tip>
      </div>
      {hoveredTab && !vertical && (
        <div className="hover-card" style={{ left: Math.max(8, card.hovered!.left) }} aria-hidden="true">
          <span className="hover-card-icon">
            <TabIcon tab={hoveredTab} />
          </span>
          <div className="hover-card-body">
            <div className="hover-card-title">{hoveredTab.title}</div>
            <div className="hover-card-url">{hoveredTab.internal ? hoveredTab.url.replace(/\?.*$/, '') : hoveredTab.url.replace(/^https?:\/\/(www\.)?/, '')}</div>
            {(hoveredTab.loading || (!hoveredTab.internal && /^http:\/\//.test(hoveredTab.url)) || hoveredTab.asleep) && (
              <div className="hover-card-meta">
                {hoveredTab.loading && <span>Loading…</span>}
                {hoveredTab.asleep && <span>Sleeping to save memory</span>}
                {!hoveredTab.internal && /^http:\/\//.test(hoveredTab.url) && <span className="warn">Not secure</span>}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
