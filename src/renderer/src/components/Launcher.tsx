import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { matchService, SERVICES, type PrismService, type ServiceGroup } from '@shared/services'
import {
  BagIcon,
  BoltIcon,
  BookIcon,
  BriefcaseIcon,
  ClockIcon,
  CloseIcon,
  CodeIcon,
  CommandIcon,
  DocIcon,
  DownloadIcon,
  FileIcon,
  GearIcon,
  GridIcon,
  HomeIcon,
  LearnIcon,
  MailIcon,
  PageIcon,
  PlusIcon,
  SearchIcon,
  SheetIcon,
  ShieldIcon,
  SlidesIcon,
  SparkIcon,
  TagIcon,
  WrenchIcon
} from './icons'

const CalIcon = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </svg>
)
const PdfIcon = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5M8.5 15.5h1.2a1.3 1.3 0 0 0 0-2.6H8.5v4.2M13 12.9v4.2h.9a2.1 2.1 0 0 0 0-4.2z" />
  </svg>
)
export { CalIcon, PdfIcon }

const ICONS: Record<string, (p: { size?: number }) => ReactNode> = {
  calendar: CalIcon,
  pdf: PdfIcon,
  smartbox: MailIcon,
  runnit: CodeIcon,
  docs: DocIcon,
  sheets: SheetIcon,
  slides: SlidesIcon,
  briefcase: BriefcaseIcon,
  pages: PageIcon,
  dock: SparkIcon,
  hub: SparkIcon,
  workflows: BoltIcon,
  skills: BookIcon,
  tracking: TagIcon,
  learning: LearnIcon,
  tools: WrenchIcon,
  store: BagIcon,
  settings: GearIcon,
  history: ClockIcon,
  downloads: DownloadIcon,
  security: ShieldIcon,
  safety: FileIcon,
  welcome: HomeIcon,
  tutorial: BookIcon,
  palette: CommandIcon
}

export function ServiceIcon({ id, size = 20 }: { id: string; size?: number }) {
  const Icon = ICONS[id] ?? GridIcon
  return <Icon size={size} />
}

/** Opens a service: its page, or what it does when it's an action. */
export function openService(s: PrismService, go: (url: string) => void, hooks: { dock: () => void }): void {
  if (s.action === 'dock') hooks.dock()
  else if (s.action === 'tutorial') window.dispatchEvent(new Event('prism-tutorial'))
  else if (s.action === 'palette') window.dispatchEvent(new Event('prism-palette'))
  else if (s.action === 'pdf') void window.prism.pdf.openFile().then((u) => u && go(`prism://pdf?src=${encodeURIComponent(u)}`))
  else go(s.url)
}

/** Makes a new item in a service and opens it. */
export async function createIn(kind: NonNullable<PrismService['create']>['kind'], go: (url: string) => void): Promise<void> {
  const { prism } = window
  if (kind === 'project') return go('prism://runnit?new=1')
  if (kind === 'mail') return go('prism://smartbox?compose=1')
  if (kind === 'event') return go('prism://calendar?new=1')
  if (kind === 'slides') return go(`prism://slides/${await prism.slides.create('Untitled presentation')}`)
  go(`prism://${kind}/${await prism.files.create(kind)}`)
}

const GROUPS: ServiceGroup[] = ['Apps', 'Claude', 'Browser']

/** New Tab's launcher: the main apps in a row, and every Prism service one click away. */
export function Launcher({ go, onDock }: { go: (url: string) => void; onDock: () => void }) {
  const [open, setOpen] = useState(false)
  const primary = SERVICES.filter((s) => s.primary)
  return (
    <section className="launcher" aria-label="Prism apps">
      <div className="launcher-row">
        {primary.map((s) => (
          <div key={s.id} className="launcher-app">
            <button className="launcher-tile" onClick={() => openService(s, go, { dock: onDock })} title={s.description}>
              <span className={`launcher-icon svc-${s.id}`}>
                <ServiceIcon id={s.id} />
              </span>
              <span className="launcher-name">{s.title}</span>
            </button>
            {s.create && (
              <button className="launcher-new" aria-label={s.create.label} title={s.create.label} onClick={() => void createIn(s.create!.kind, go)}>
                <PlusIcon size={12} />
              </button>
            )}
          </div>
        ))}
        <div className="launcher-app">
          <button className="launcher-tile" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
            <span className="launcher-icon all">
              <GridIcon size={20} />
            </span>
            <span className="launcher-name">All services</span>
          </button>
        </div>
      </div>
      {open && <ServicePanel go={go} onDock={onDock} onClose={() => setOpen(false)} />}
    </section>
  )
}

/** Every Prism service, grouped, with a filter. Arrow keys move between tiles. */
export function ServicePanel({ go, onDock, onClose }: { go: (url: string) => void; onDock: () => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const grid = useRef<HTMLDivElement>(null)
  const shown = useMemo(() => {
    if (!q.trim()) return SERVICES
    return SERVICES.map((s) => ({ s, n: matchService(s, q) }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n)
      .map((x) => x.s)
  }, [q])
  useEffect(() => {
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  const pick = (s: PrismService): void => {
    onClose()
    openService(s, go, { dock: onDock })
  }
  // Arrow keys move focus through the tiles in reading order.
  const move = (e: React.KeyboardEvent): void => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
    const tiles = [...(grid.current?.querySelectorAll<HTMLButtonElement>('.svc-tile') ?? [])]
    const i = tiles.indexOf(document.activeElement as HTMLButtonElement)
    if (i < 0) return
    e.preventDefault()
    const cols = Math.max(1, Math.round((grid.current?.querySelector('.svc-grid')?.clientWidth ?? 600) / 150))
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? cols : -cols
    tiles[Math.max(0, Math.min(tiles.length - 1, i + step))]?.focus()
  }
  return (
    <div className="svc-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="svc-panel" role="dialog" aria-label="All Prism services" onKeyDown={move}>
        <header className="svc-head">
          <h2>Prism services</h2>
          <label className="svc-filter">
            <SearchIcon size={15} />
            <input
              autoFocus
              value={q}
              placeholder="Find a service"
              aria-label="Find a service"
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && shown[0]) pick(shown[0])
                else if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  grid.current?.querySelector<HTMLButtonElement>('.svc-tile')?.focus()
                }
              }}
            />
          </label>
          <button className="icon-button small" aria-label="Close" onClick={onClose}>
            <CloseIcon size={14} />
          </button>
        </header>
        <div className="svc-body" ref={grid}>
          {shown.length === 0 && <p className="muted">No service matches “{q}”.</p>}
          {(q.trim() ? [null] : GROUPS).map((g) => {
            const list = g ? shown.filter((s) => s.group === g) : shown
            if (!list.length) return null
            return (
              <section key={g ?? 'results'}>
                {g && <h3 className="svc-group">{g}</h3>}
                <div className="svc-grid">
                  {list.map((s) => (
                    <div key={s.id} className="svc-item">
                      <button className="svc-tile" onClick={() => pick(s)}>
                        <span className={`launcher-icon svc-${s.id}`}>
                          <ServiceIcon id={s.id} size={18} />
                        </span>
                        <span className="svc-text">
                          <strong>{s.title}</strong>
                          <small>{s.description}</small>
                        </span>
                      </button>
                      {s.create && (
                        <button className="svc-new ghost small" onClick={() => (onClose(), void createIn(s.create!.kind, go))}>
                          <PlusIcon size={11} /> {s.create.label}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}
