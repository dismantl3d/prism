import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Bookmark } from '@shared/types'
import { faviconFor } from '../state'
import { ChevronDownIcon } from './icons'
import { InternalIcon, SiteIcon } from './TabIcon'

interface Props {
  /** Shown before the bookmarks (tab groups). */
  lead?: React.ReactNode
  bookmarks: Bookmark[]
  onOpen: (url: string, newTab: boolean) => void
}

/** The bookmarks bar under the toolbar. Drag to reorder, right-click for more, » for what doesn't fit. */
export function BookmarkBar({ bookmarks, onOpen, lead }: Props) {
  const { prism } = window
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [dragId, setDragId] = useState<string | null>(null)
  const [fit, setFit] = useState(bookmarks.length)
  const bar = useRef<HTMLDivElement>(null)

  useEffect(
    () =>
      prism.bookmarks.onRename((id) => {
        setRenaming(id)
        setDraft(bookmarks.find((b) => b.id === id)?.title ?? '')
      }),
    [bookmarks]
  )

  // Count how many bookmarks fit; the rest go in the overflow menu.
  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    const measure = (): void => {
      const max = el.clientWidth - 40 - (el.querySelector<HTMLElement>('.bookmark-groups')?.offsetWidth ?? 0)
      let used = 0
      let n = 0
      for (const child of el.querySelectorAll<HTMLElement>('.bookmark')) {
        used += child.offsetWidth + 2
        if (used > max) break
        n++
      }
      setFit(n)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [bookmarks])

  const save = (list: Bookmark[]): void => void prism.bookmarks.set(list)

  if (bookmarks.length === 0) {
    return (
      <div className="bookmarks empty" aria-label="Bookmarks">
        {lead}
        <span>For quick access, bookmark pages with the star in the address bar or Ctrl+D.</span>
      </div>
    )
  }

  const overflow = bookmarks.slice(fit)
  return (
    <div className="bookmarks" ref={bar} aria-label="Bookmarks" role="toolbar">
      {lead}
      {bookmarks.map((b, i) =>
        renaming === b.id ? (
          <input
            key={b.id}
            className="bookmark-rename"
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              if (draft.trim()) save(bookmarks.map((x) => (x.id === b.id ? { ...x, title: draft.trim() } : x)))
              setRenaming(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') setRenaming(null)
            }}
          />
        ) : (
          <button
            key={b.id}
            className={`bookmark${i >= fit ? ' hidden' : ''}${dragId === b.id ? ' dragging' : ''}`}
            draggable
            onClick={(e) => onOpen(b.url, e.ctrlKey || e.metaKey)}
            onAuxClick={(e) => e.button === 1 && onOpen(b.url, true)}
            onContextMenu={(e) => {
              e.preventDefault()
              void prism.bookmarks.menu(b.id)
            }}
            onDragStart={() => setDragId(b.id)}
            onDragEnd={() => setDragId(null)}
            onDragOver={(e) => {
              if (!dragId || dragId === b.id) return
              e.preventDefault()
            }}
            onDrop={(e) => {
              e.preventDefault()
              if (!dragId) return
              const list = bookmarks.filter((x) => x.id !== dragId)
              const moving = bookmarks.find((x) => x.id === dragId)!
              const r = e.currentTarget.getBoundingClientRect()
              const at = list.findIndex((x) => x.id === b.id) + (e.clientX > r.left + r.width / 2 ? 1 : 0)
              list.splice(at, 0, moving)
              save(list)
            }}
          >
            {b.url.startsWith('prism://') ? <InternalIcon url={b.url} size={14} /> : <SiteIcon src={faviconFor(b.url)} size={14} />}
            <span>{b.title}</span>
          </button>
        )
      )}
      {overflow.length > 0 && (
        <button
          className="bookmark overflow"
          aria-label={`${overflow.length} more bookmarks`}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            void prism.bookmarks.overflow(overflow.map((b) => b.id), r.left, r.bottom)
          }}
        >
          <ChevronDownIcon size={14} />
        </button>
      )}
    </div>
  )
}
