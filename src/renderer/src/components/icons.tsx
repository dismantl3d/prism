import type { ReactNode } from 'react'

/** One icon system: 24px grid, 1.9 stroke, round caps. Sizes scale the whole drawing. */
const Svg = ({ children, size = 16, fill = 'none' }: { children: ReactNode; size?: number; fill?: string }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill={fill}
    stroke="currentColor"
    strokeWidth={1.9}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
)

type P = { size?: number }

export const BackIcon = ({ size }: P) => (
  <Svg size={size ?? 18}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Svg>
)
export const ForwardIcon = ({ size }: P) => (
  <Svg size={size ?? 18}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Svg>
)
export const ReloadIcon = ({ size }: P) => (
  <Svg size={size ?? 18}>
    <path d="M20 11a8 8 0 1 0-2.3 5.7" />
    <path d="M20 4v7h-7" />
  </Svg>
)
export const CloseIcon = ({ size = 14 }: P) => (
  <Svg size={size}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
)
export const PlusIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
)
export const GearIcon = ({ size }: P) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </Svg>
)
export const SparkIcon = ({ size = 16 }: P) => (
  <Svg size={size}>
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8" />
  </Svg>
)
export const BoltIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
  </Svg>
)
export const SendIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </Svg>
)
export const StopIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="7" y="7" width="10" height="10" rx="1.5" />
  </Svg>
)
export const SearchIcon = ({ size }: P) => (
  <Svg size={size}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </Svg>
)
export const GlobeIcon = ({ size = 16 }: P) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
  </Svg>
)
export const CommandIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="M7 10l3 2-3 2M12 14h5" />
  </Svg>
)
export const StarIcon = ({ size = 16, filled = false }: P & { filled?: boolean }) => (
  <Svg size={size} fill={filled ? 'currentColor' : 'none'}>
    <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
  </Svg>
)
export const DotsIcon = ({ size = 18 }: P) => (
  <Svg size={size} fill="currentColor">
    <circle cx="12" cy="5.5" r="1.3" stroke="none" />
    <circle cx="12" cy="12" r="1.3" stroke="none" />
    <circle cx="12" cy="18.5" r="1.3" stroke="none" />
  </Svg>
)
export const LensIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
    <circle cx="12" cy="12" r="3.2" />
  </Svg>
)
export const ClipIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />
  </Svg>
)
export const FolderIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2.2h8.5A1.5 1.5 0 0 1 21 9.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />
  </Svg>
)
export const FileIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5" />
  </Svg>
)
export const ImageIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <circle cx="9" cy="10" r="1.8" />
    <path d="M21 16l-5-5-9 9" />
  </Svg>
)
export const ChatIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.1A8 8 0 1 1 20 12z" />
  </Svg>
)
export const LearnIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M2.5 9L12 4.5 21.5 9 12 13.5z" />
    <path d="M6.5 11v4.5c1.5 1.4 3.4 2 5.5 2s4-.6 5.5-2V11M21.5 9v5" />
  </Svg>
)
export const TrashIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4.5h6V7" />
  </Svg>
)
export const SheetIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
    <path d="M3.5 9h17M3.5 14.5h17M9.5 3.5v17" />
  </Svg>
)
export const DocIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5M8.5 13h7M8.5 16.5h5" />
  </Svg>
)
export const PageIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 8.5h18M8 13l-2 2 2 2M16 13l2 2-2 2" />
  </Svg>
)
export const BagIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M5 8h14l-1 12H6zM9 8V6.5a3 3 0 0 1 6 0V8" />
  </Svg>
)
export const ClockIcon = ({ size }: P) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Svg>
)
export const SplitIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="3" y="4.5" width="18" height="15" rx="2" />
    <path d="M12 4.5v15" />
  </Svg>
)
export const SwapIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M7 7h12l-3-3M17 17H5l3 3" />
  </Svg>
)
export const CodeIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M8.5 7L3.5 12l5 5M15.5 7l5 5-5 5" />
  </Svg>
)
export const PencilIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 20h4L19 9l-4-4L4 16z" />
    <path d="M13.5 6.5l4 4" />
  </Svg>
)
export const GripIcon = ({ size = 14 }: P) => (
  <Svg size={size} fill="currentColor">
    {[7, 12, 17].map((y) => (
      <g key={y}>
        <circle cx="9" cy={y} r="1.2" stroke="none" />
        <circle cx="15" cy={y} r="1.2" stroke="none" />
      </g>
    ))}
  </Svg>
)
export const CheckIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
)
export const ChevronDownIcon = ({ size = 14 }: P) => (
  <Svg size={size}>
    <path d="M6 9l6 6 6-6" />
  </Svg>
)
export const ChevronRightIcon = ({ size = 14 }: P) => (
  <Svg size={size}>
    <path d="M9 6l6 6-6 6" />
  </Svg>
)
export const DownloadIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />
  </Svg>
)
export const UserIcon = ({ size }: P) => (
  <Svg size={size}>
    <circle cx="12" cy="8.5" r="3.8" />
    <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
  </Svg>
)
export const ShieldIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M12 3l7.5 3v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6z" />
  </Svg>
)
export const PaletteIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.3-1.1-1.6-1.1-2.7 0-.9.7-1.6 1.7-1.6h2.1A4.5 4.5 0 0 0 21 10.5C21 6.4 17 3 12 3z" />
    <circle cx="7.5" cy="11" r="1" />
    <circle cx="10" cy="7" r="1" />
    <circle cx="15" cy="7" r="1" />
  </Svg>
)
export const PlugIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M9 3v5M15 3v5M6.5 8h11v3a5.5 5.5 0 0 1-11 0zM12 16.5V21" />
  </Svg>
)
export const KeyboardIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="2.5" y="6" width="19" height="12" rx="2" />
    <path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7 14h10" />
  </Svg>
)
export const WrenchIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M14.5 6.5a4 4 0 0 0 5 5l-8.8 8.8a2.1 2.1 0 0 1-3-3l8.8-8.8a4 4 0 0 1-2-2z" />
  </Svg>
)
export const PuzzleIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M10 4.5a2 2 0 1 1 4 0V6h4v4h-1.5a2 2 0 1 0 0 4H18v4h-4v-1.5a2 2 0 1 0-4 0V18H6v-4h1.5a2 2 0 1 0 0-4H6V6h4z" />
  </Svg>
)
export const BookmarkIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M6.5 3.5h11v17L12 16.5l-5.5 4z" />
  </Svg>
)
export const HomeIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 11l8-6.5 8 6.5M6 9.5V20h12V9.5" />
  </Svg>
)
export const ExternalIcon = ({ size = 13 }: P) => (
  <Svg size={size}>
    <path d="M14 4h6v6M20 4l-9 9M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />
  </Svg>
)
export const ResizeIcon = ({ size = 12 }: P) => (
  <Svg size={size}>
    <path d="M20 10v10H10M20 20L11 11" />
  </Svg>
)
export const FilterIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </Svg>
)
export const KeyIcon = ({ size }: P) => (
  <Svg size={size}>
    <circle cx="8" cy="15" r="4" />
    <path d="M10.8 12.2L19 4M16 7l2 2M14 9l2 2" />
  </Svg>
)
export const ArrowUpRightIcon = ({ size = 14 }: P) => (
  <Svg size={size}>
    <path d="M7 17L17 7M8 7h9v9" />
  </Svg>
)
export const MoonIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
  </Svg>
)
export const BookIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z" />
  </Svg>
)
export const TabsIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M3 19V8.5A1.5 1.5 0 0 1 4.5 7H9l1.5 2H19.5A1.5 1.5 0 0 1 21 10.5V19z" />
    <path d="M3 13h18" />
  </Svg>
)
export const EyeIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
)
export const TextSizeIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M3 19l5-13 5 13M4.8 14.5h6.4M14 19l3.5-9 3.5 9M15.2 16h4.6" />
  </Svg>
)
export const BriefcaseIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="3" y="7" width="18" height="13" rx="2" />
    <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18" />
  </Svg>
)
export const SlidesIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="3" y="4.5" width="18" height="12" rx="1.5" />
    <path d="M12 16.5V20M8.5 20h7M7 8.5h6M7 12h10" />
  </Svg>
)
export const MailIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m3.5 6.5 8.5 6.5 8.5-6.5" />
  </Svg>
)
export const PlayIcon = ({ size }: P) => (
  <Svg size={size} fill="currentColor">
    <path d="M7 4.8v14.4a.8.8 0 0 0 1.2.7l11.3-7.2a.8.8 0 0 0 0-1.4L8.2 4.1A.8.8 0 0 0 7 4.8z" stroke="none" />
  </Svg>
)
export const InboxIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M3 13.5 5.5 5h13l2.5 8.5V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    <path d="M3 13.5h5l1.5 2.5h5l1.5-2.5h5" />
  </Svg>
)
export const ReplyIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M10 6 4 12l6 6M4 12h10a6 6 0 0 1 6 6" />
  </Svg>
)
export const ArchiveIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="3" y="4" width="18" height="5" rx="1" />
    <path d="M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4" />
  </Svg>
)
export const FlagIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
  </Svg>
)
export const ListIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
  </Svg>
)
export const GridIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="4" y="4" width="7" height="7" rx="1.2" />
    <rect x="13" y="4" width="7" height="7" rx="1.2" />
    <rect x="4" y="13" width="7" height="7" rx="1.2" />
    <rect x="13" y="13" width="7" height="7" rx="1.2" />
  </Svg>
)
export const UndoIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" />
  </Svg>
)
export const RedoIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="m15 14 5-5-5-5M20 9H9a5 5 0 0 0 0 10h3" />
  </Svg>
)
export const TerminalIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <path d="M7 9l3 3-3 3M12.5 15H17" />
  </Svg>
)
export const UploadIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3" />
  </Svg>
)
export const FilePlusIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5M12 11.5v6M9 14.5h6" />
  </Svg>
)
export const FolderPlusIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z" />
    <path d="M12 11v6M9 14h6" />
  </Svg>
)
export const PauseIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M9 5v14M15 5v14" />
  </Svg>
)
export const CursorIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M5 3.5 18.5 10l-5.8 1.9L10.6 18z" />
  </Svg>
)
export const PanelRightIcon = ({ size }: P) => (
  <Svg size={size}>
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <path d="M15 4v16" />
  </Svg>
)
export const MinusIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M5 12h14" />
  </Svg>
)
export const TagIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M3 12V5a2 2 0 0 1 2-2h7l9 9-9 9z" />
    <circle cx="8" cy="8" r="1.4" />
  </Svg>
)
export const UsersIcon = ({ size }: P) => (
  <Svg size={size}>
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5M16 4.8a3.2 3.2 0 0 1 0 6.4M18 14.8c1.6.7 2.7 2.4 3 5.2" />
  </Svg>
)
export const InfoIcon = ({ size }: P) => (
  <Svg size={size}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v6M12 7.5v.5" />
  </Svg>
)
export const MailOpenIcon = ({ size }: P) => (
  <Svg size={size}>
    <path d="M3 10.5 12 4l9 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19z" />
    <path d="m3 10.5 9 6 9-6" />
  </Svg>
)
