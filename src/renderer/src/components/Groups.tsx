import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { TabGroup, TabsState } from '@shared/types'
import { CheckIcon } from './icons'

/** The eight group colors, as in Chrome. Group colors are data the user picks, stored with the group. */
export const GROUP_COLORS: { name: string; value: string }[] = [
  { name: 'Grey', value: '#5f6368' },
  { name: 'Blue', value: '#1a73e8' },
  { name: 'Red', value: '#d93025' },
  { name: 'Yellow', value: '#f9ab00' },
  { name: 'Green', value: '#188038' },
  { name: 'Pink', value: '#d01884' },
  { name: 'Purple', value: '#a142f4' },
  { name: 'Cyan', value: '#007b83' }
]

/** Name, color, ungroup and close for one tab group, shown under its chip. */
export function GroupPanel({ group, onClose }: { group: TabGroup; onClose: () => void }) {
  const { tabs } = window.prism
  const [name, setName] = useState(group.name)
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 120, top: 44 })
  const input = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => {
    const chip = document.querySelector<HTMLElement>(`[data-group="${group.id}"]`)
    const r = chip?.getBoundingClientRect()
    if (r) setPos({ left: Math.max(8, Math.min(window.innerWidth - 300, r.left)), top: r.bottom + 6 })
    input.current?.focus()
    input.current?.select()
  }, [group.id])

  const saveName = (): void => {
    if (name.trim() !== group.name) void tabs.updateGroup(group.id, { name: name.trim().slice(0, 24) })
  }
  const close = (): void => {
    saveName()
    onClose()
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  })

  return (
    <>
      <div className="popover-scrim" onMouseDown={close} />
      <div className="group-panel" role="dialog" aria-label="Tab group" style={{ left: pos.left, top: pos.top }}>
        <input
          ref={input}
          className="group-name"
          value={name}
          placeholder="Name this group"
          aria-label="Group name"
          maxLength={24}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && close()}
        />
        <div className="group-colors" role="radiogroup" aria-label="Group color">
          {GROUP_COLORS.map((c) => (
            <button
              key={c.value}
              role="radio"
              aria-checked={group.color === c.value}
              aria-label={c.name}
              title={c.name}
              className={`group-color${group.color === c.value ? ' on' : ''}`}
              style={{ ['--swatch' as string]: c.value }}
              onClick={() => void tabs.updateGroup(group.id, { color: c.value })}
            >
              {group.color === c.value && <CheckIcon size={12} />}
            </button>
          ))}
        </div>
        <div className="group-actions">
          <button
            className="group-action"
            onClick={() => {
              void tabs.state().then((s) => tabs.ungroup(s.tabs.filter((t) => t.group === group.id).map((t) => t.id)))
              onClose()
            }}
          >
            Ungroup
          </button>
          <button
            className="group-action"
            onClick={() => {
              void tabs.closeGroup(group.id)
              onClose()
            }}
          >
            Close group
            <small>Reopen it from the bookmarks bar</small>
          </button>
        </div>
      </div>
    </>
  )
}

type Saved = { name: string; color: string; urls: string[]; closed: number }

/** Tab groups on the bookmarks bar: open ones jump to the group, closed ones reopen it. */
export function GroupChips({ state }: { state: TabsState }) {
  const { tabs } = window.prism
  const [saved, setSaved] = useState<Saved[]>([])
  useEffect(() => {
    void tabs.savedGroups().then(setSaved)
    return tabs.onSavedGroups(setSaved)
  }, [])
  const open = state.groups ?? []
  if (!open.length && !saved.length) return null
  return (
    <span className="bookmark-groups">
      {open.map((g) => {
        const members = state.tabs.filter((t) => t.group === g.id)
        return (
          <button
            key={g.id}
            className="bm-group"
            style={{ ['--group-color' as string]: g.color }}
            title={`${g.name || 'Unnamed group'} · ${members.length} tab${members.length === 1 ? '' : 's'}`}
            onClick={() => {
              if (g.collapsed) void tabs.updateGroup(g.id, { collapsed: false })
              if (members[0]) void tabs.activate(members[0].id)
            }}
          >
            <span className="bm-group-dot" />
            {g.name || 'Group'}
          </button>
        )
      })}
      {saved.map((g, i) => (
        <button
          key={`${g.name}-${g.closed}`}
          className="bm-group closed"
          style={{ ['--group-color' as string]: g.color }}
          title={`Reopen ${g.name || 'group'} (${g.urls.length} tabs). Right-click to forget it.`}
          onClick={() => void tabs.reopenGroup(i)}
          onContextMenu={(e) => {
            e.preventDefault()
            void tabs.forgetGroup(i)
          }}
        >
          <span className="bm-group-dot" />
          {g.name || 'Group'}
        </button>
      ))}
      <span className="bm-sep" aria-hidden="true" />
    </span>
  )
}
