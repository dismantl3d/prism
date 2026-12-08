import type { ReactNode } from 'react'

const I = ({ children, size = 16 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

export const BoldIcon = () => (
  <I>
    <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" strokeWidth={2.4} />
  </I>
)
export const ItalicIcon = () => (
  <I>
    <path d="M11 5h7M6 19h7M14.5 5l-5 14" />
  </I>
)
export const UnderlineIcon = () => (
  <I>
    <path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14" />
  </I>
)
export const StrikeIcon = () => (
  <I>
    <path d="M4 12h16M16.5 7.5C16 5.6 14.2 4.5 12 4.5c-2.6 0-4.5 1.4-4.5 3.4 0 1.5 1 2.5 3 3.1M8 16.5c.5 1.9 2 3 4.3 3 2.7 0 4.7-1.4 4.7-3.6 0-.8-.3-1.5-.8-2" />
  </I>
)
export const TextColorIcon = () => (
  <I>
    <path d="M6.5 17L12 4l5.5 13M8.5 12.5h7" />
  </I>
)
export const HighlightIcon = () => (
  <I>
    <path d="M14.5 4.5l5 5-8 8H6.5v-5zM4 20h8" />
  </I>
)
export const FillIcon = () => (
  <I>
    <path d="M11 3l8 8-6.5 6.5a2 2 0 0 1-2.8 0L4.5 12.3a2 2 0 0 1 0-2.8zM4.5 11h13M20 15.5s1.5 2 1.5 3a1.5 1.5 0 0 1-3 0c0-1 1.5-3 1.5-3z" />
  </I>
)
export const AlignLeftIcon = () => (
  <I>
    <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />
  </I>
)
export const AlignCenterIcon = () => (
  <I>
    <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />
  </I>
)
export const AlignRightIcon = () => (
  <I>
    <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />
  </I>
)
export const WrapIcon = () => (
  <I>
    <path d="M4 6h16M4 12h13a3 3 0 0 1 0 6h-4M15 16l-2 2 2 2M4 18h5" />
  </I>
)
export const MergeIcon = () => (
  <I>
    <path d="M3 5v14M21 5v14M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3" />
  </I>
)
export const UnmergeIcon = () => (
  <I>
    <path d="M12 5v14M3 12h6M6 9l3 3-3 3M21 12h-6M18 9l-3 3 3 3" />
  </I>
)
export const RowAddIcon = () => (
  <I>
    <rect x="3" y="4" width="18" height="6" rx="1.5" />
    <path d="M12 14v6M9 17h6" />
  </I>
)
export const RowDelIcon = () => (
  <I>
    <rect x="3" y="4" width="18" height="6" rx="1.5" />
    <path d="M9 17h6" />
  </I>
)
export const ColAddIcon = () => (
  <I>
    <rect x="4" y="3" width="6" height="18" rx="1.5" />
    <path d="M17 9v6M14 12h6" />
  </I>
)
export const ColDelIcon = () => (
  <I>
    <rect x="4" y="3" width="6" height="18" rx="1.5" />
    <path d="M14 12h6" />
  </I>
)
export const EraseIcon = () => (
  <I>
    <path d="M8 20h12M5.5 14.5l8-8a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L12 18H9z" />
  </I>
)
export const ShiftUpIcon = () => (
  <I>
    <rect x="5" y="13" width="14" height="7" rx="1.5" />
    <path d="M12 10V3M9 6l3-3 3 3" />
  </I>
)
export const ChartIcon = () => (
  <I>
    <path d="M4 20h16M7 16v-5M12 16V6M17 16v-8" />
  </I>
)
export const UndoIcon = () => (
  <I>
    <path d="M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2" />
  </I>
)
export const RedoIcon = () => (
  <I>
    <path d="M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h2" />
  </I>
)
export const ListIcon = () => (
  <I>
    <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" strokeWidth={2.4} />
  </I>
)
export const NumListIcon = () => (
  <I>
    <path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M3.8 13.5c.3-.9 2.7-1 2.4.6-.2.8-2.4 2.4-2.4 2.4h2.6" />
  </I>
)
export const QuoteIcon = () => (
  <I>
    <path d="M7 7h4v5c0 3-1.5 4.5-4 5M14 7h4v5c0 3-1.5 4.5-4 5" />
  </I>
)
export const LinkIcon = () => (
  <I>
    <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />
  </I>
)
export const ShapesIcon = () => (
  <I>
    <circle cx="8" cy="8" r="4.5" />
    <path d="M13 20l4-7 4 7zM4 14h6v6H4z" />
  </I>
)
export const SigmaIcon = () => (
  <I>
    <path d="M18 5H6l6 7-6 7h12" />
  </I>
)
export const HrIcon = () => (
  <I>
    <path d="M3 12h18M7 7h10M7 17h10" />
  </I>
)
export const TableIcon = () => (
  <I>
    <rect x="3.5" y="4.5" width="17" height="15" rx="1.5" />
    <path d="M3.5 9.5h17M3.5 14.5h17M9.5 4.5v15M14.5 4.5v15" />
  </I>
)
