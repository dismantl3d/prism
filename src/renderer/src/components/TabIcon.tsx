import { useState } from 'react'
import { internalRoute } from '@shared/omnibox'
import type { TabInfo } from '@shared/types'
import {
  BagIcon,
  BoltIcon,
  ClockIcon,
  DocIcon,
  GearIcon,
  GlobeIcon,
  PageIcon,
  SearchIcon,
  SheetIcon
} from './icons'
import { PrismLogo } from './PrismLogo'

/** The icon for a Prism page: a drawn glyph per page, the Prism mark for New Tab. */
export function InternalIcon({ url, size = 16 }: { url: string; size?: number }) {
  if (url.startsWith('prism://files/')) return <PageIcon size={size} />
  const { page } = internalRoute(url)
  switch (page) {
    case 'settings':
      return <GearIcon size={size} />
    case 'history':
      return <ClockIcon size={size} />
    case 'store':
      return <BagIcon size={size} />
    case 'workflows':
      return <BoltIcon size={size} />
    case 'sheet':
      return <SheetIcon size={size} />
    case 'doc':
    case 'files':
      return <DocIcon size={size} />
    case 'search':
      return <SearchIcon size={size} />
    default:
      return <PrismLogo size={size} framed={false} />
  }
}

const broken = new Set<string>()

/** A site's favicon, falling back to the globe when there is none or it fails to load. */
export function SiteIcon({ src, size = 16 }: { src?: string; size?: number }) {
  const [, force] = useState(0)
  if (!src || broken.has(src)) return <GlobeIcon size={size - 1} />
  return (
    <img
      className="favicon"
      src={src}
      alt=""
      style={{ width: size, height: size }}
      onError={() => {
        broken.add(src)
        force((n) => n + 1)
      }}
    />
  )
}

export function TabIcon({ tab, size = 16 }: { tab: TabInfo; size?: number }) {
  if (tab.loading) return <span className="spinner small" />
  if (tab.internal || tab.url.startsWith('prism://')) return <InternalIcon url={tab.url} size={size} />
  return <SiteIcon src={tab.favicon} size={size} />
}
