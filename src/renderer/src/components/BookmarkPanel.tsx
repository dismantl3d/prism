import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Bookmark, TabInfo } from '@shared/types'
import { faviconFor } from '../state'
import { TabIcon, SiteIcon } from './TabIcon'

/** Opens under the star: rename the bookmark, change its link, or remove it. */
export function BookmarkPanel({ url, bookmarks, tab, onClose }: { url: string; bookmarks: Bookmark[]; tab?: TabInfo; onClose: () => void }) {
  const { prism } = window
  const mark = bookmarks.find((b) => b.url === url)
  const [title, setTitle] = useState(mark?.title ?? tab?.title ?? '')
  const [link, setLink] = useState(url)
  const [pos, setPos] = useState<{ right: number; top: number }>({ right: 16, top: 100 })
  const name = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => {
    const r = document.querySelector('.omni-star')?.getBoundingClientRect()
    if (r) setPos({ right: Math.max(8, window.innerWidth - r.right - 6), top: r.bottom + 10 })
    name.current?.focus()
    name.current?.select()
  }, [])

  const done = (): void => {
    const t = title.trim() || mark?.title || url
    const l = link.trim()
    if (mark && (t !== mark.title || l !== mark.url) && /^(https?|prism):\/\//.test(l)) {
      void prism.bookmarks.set(bookmarks.map((b) => (b.url === url ? { ...b, title: t, url: l } : b)))
    }
    onClose()
  }
  const remove = (): void => {
    void prism.bookmarks.set(bookmarks.filter((b) => b.url !== url))
    onClose()
  }
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') done()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  return (
    <>
      <div className="popover-scrim" onMouseDown={done} />
      <div className="bookmark-panel" role="dialog" aria-label="Bookmark" style={{ right: pos.right, top: pos.top }}>
        <h2>{mark ? 'Bookmark added' : 'Bookmark'}</h2>
        <div className="bookmark-panel-body">
          <span className="bookmark-panel-icon">{tab ? <TabIcon tab={tab} size={32} /> : <SiteIcon src={faviconFor(url, 64)} size={32} />}</span>
          <div className="bookmark-panel-fields">
            <label>
              <span>Name</span>
              <input ref={name} value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && done()} />
            </label>
            <label>
              <span>Link</span>
              <input value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && done()} spellCheck={false} />
            </label>
          </div>
        </div>
        <div className="bookmark-panel-actions">
          <button className="ghost small" onClick={remove}>Remove</button>
          <button className="primary small" onClick={done}>Done</button>
        </div>
      </div>
    </>
  )
}
