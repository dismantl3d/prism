import { useEffect, useMemo, useRef, useState } from 'react'
import type { DriveFile, FileInfo, FileKind, PrismConfig } from '@shared/types'
import { formatBytes } from '../state'
import { toast } from './Toasts'
import {
  BriefcaseIcon,
  ClockIcon,
  CloseIcon,
  CodeIcon,
  DocIcon,
  DotsIcon,
  DownloadIcon,
  FileIcon,
  FolderIcon,
  GlobeIcon,
  GridIcon,
  ImageIcon,
  ListIcon,
  PageIcon,
  PlusIcon,
  SearchIcon,
  SheetIcon,
  SlidesIcon,
  StarIcon,
  TrashIcon
} from './icons'

const clean = (e: unknown): string => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

type View = { type: 'all' | 'recent' | 'starred' | 'drive' } | { type: 'kind'; kind: FileKind } | { type: 'folder'; name: string }

const KINDS: { kind: FileKind; label: string; plural: string; Icon: typeof DocIcon }[] = [
  { kind: 'doc', label: 'Doc', plural: 'Docs', Icon: DocIcon },
  { kind: 'sheet', label: 'Sheet', plural: 'Sheets', Icon: SheetIcon },
  { kind: 'slides', label: 'Presentation', plural: 'Presentations', Icon: SlidesIcon },
  { kind: 'project', label: 'Code project', plural: 'Code projects', Icon: CodeIcon },
  { kind: 'page', label: 'Page', plural: 'Pages Claude built', Icon: PageIcon },
  { kind: 'file', label: 'File', plural: 'Files', Icon: FileIcon }
]
const kindInfo = (k: FileKind): (typeof KINDS)[number] => KINDS.find((x) => x.kind === k)!

/** Where an item opens. */
export function urlFor(f: Pick<FileInfo, 'kind' | 'id'>): string {
  switch (f.kind) {
    case 'sheet':
      return `prism://sheet/${f.id}`
    case 'doc':
      return `prism://doc/${f.id}`
    case 'page':
      return `prism://files/pages/${f.id}.html`
    case 'slides':
      return `prism://slides/${f.id}`
    case 'project':
      return `prism://runnit/${f.id}`
    default:
      return `prism://briefcase/file/${f.id}`
  }
}

function ItemIcon({ f, size = 18 }: { f: FileInfo; size?: number }) {
  if (f.kind === 'file' && f.mime?.startsWith('image/')) return <ImageIcon size={size} />
  const Icon = kindInfo(f.kind).Icon
  return <Icon size={size} />
}

function subtitle(f: FileInfo): string {
  if (f.kind === 'file') return [f.mime?.split('/').pop()?.replace(/^vnd\..*\./, '').toUpperCase().slice(0, 12), formatBytes(f.size)].filter(Boolean).join(' · ')
  if (f.kind === 'project') return f.language ? `${kindInfo('project').label} · ${f.language}` : kindInfo('project').label
  return kindInfo(f.kind).label
}

const when = (t: number): string => {
  const d = new Date(t)
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}

/** prism://briefcase: everything you've made or brought into Prism, organized. */
export function Briefcase({ config, go, kind }: { config: PrismConfig; go: (url: string, newTab?: boolean) => void; kind?: FileKind }) {
  const { prism } = window
  const [items, setItems] = useState<FileInfo[]>()
  const [folders, setFolders] = useState<string[]>([])
  const [view, setView] = useState<View>(kind ? { type: 'kind', kind } : { type: 'all' })
  // prism://briefcase/sheets and the like open on that kind.
  useEffect(() => setView(kind ? { type: 'kind', kind } : { type: 'all' }), [kind])
  const [q, setQ] = useState('')
  const [layout, setLayout] = useState<'list' | 'grid'>(() => (localStorage.getItem('briefcase.layout') as 'list' | 'grid') || 'list')
  const [menu, setMenu] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [newFolder, setNewFolder] = useState<string | null>(null)
  const [drive, setDrive] = useState(false)
  const [newMenu, setNewMenu] = useState(false)
  const [over, setOver] = useState<string | null>(null)
  const dragged = useRef<FileInfo | null>(null)

  const load = (): void =>
    void prism.briefcase.list().then((r) => {
      setItems(r.items)
      setFolders(r.folders)
    })
  useEffect(load, [])
  // Drive files that came in on their own, in the background.
  useEffect(() => prism.drive.onSynced(load), [])
  useEffect(() => {
    try {
      localStorage.setItem('briefcase.layout', layout)
    } catch {
      /* fine */
    }
  }, [layout])
  useEffect(() => {
    if (!menu && !newMenu) return
    const close = (): void => {
      setMenu(null)
      setNewMenu(false)
    }
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [menu, newMenu])

  const key = (f: FileInfo): string => `${f.kind}:${f.id}`
  const shown = useMemo(() => {
    let list = items ?? []
    if (view.type === 'recent') list = list.filter((f) => Date.now() - f.updated < 7 * 86400_000)
    if (view.type === 'starred') list = list.filter((f) => f.starred)
    if (view.type === 'drive') list = list.filter((f) => f.source === 'drive')
    if (view.type === 'kind') list = list.filter((f) => f.kind === view.kind)
    if (view.type === 'folder') list = list.filter((f) => f.folder === view.name)
    if (view.type === 'all' && !q) list = list.filter((f) => !f.folder)
    if (q.trim()) list = list.filter((f) => f.title.toLowerCase().includes(q.trim().toLowerCase()))
    return list
  }, [items, view, q])
  const count = (pred: (f: FileInfo) => boolean): number => (items ?? []).filter(pred).length

  const create = async (kind: 'doc' | 'sheet' | 'slides' | 'project'): Promise<void> => {
    setNewMenu(false)
    if (kind === 'project') return go('prism://runnit?new=1')
    const id = kind === 'slides' ? await prism.slides.create('Untitled presentation') : await prism.files.create(kind)
    if (view.type === 'folder') await prism.briefcase.meta(kind, id, { folder: view.name })
    go(urlFor({ kind, id }))
  }
  const move = async (f: FileInfo, folder: string): Promise<void> => {
    await prism.briefcase.meta(f.kind, f.id, { folder })
    toast(folder ? `Moved to ${folder}` : 'Moved out of the folder')
    load()
  }
  const remove = (f: FileInfo): void => {
    setItems((list) => list?.filter((x) => x !== f))
    toast(`Deleted “${f.title.slice(0, 40)}”`, { undo: load, commit: () => void prism.files.remove(f.kind, f.id).then(load) })
  }
  const addFiles = async (paths?: string[]): Promise<void> => {
    const r = await prism.briefcase.importFiles(paths, view.type === 'folder' ? view.name : undefined)
    const ok = r.filter((x) => x.ok).length
    if (r.length) toast(ok === r.length ? `Added ${ok} file${ok === 1 ? '' : 's'}` : `Added ${ok} of ${r.length}: ${r.find((x) => !x.ok)?.error ?? ''}`)
    load()
  }

  const title =
    view.type === 'all' ? 'All files' : view.type === 'recent' ? 'Recent' : view.type === 'starred' ? 'Starred' : view.type === 'drive' ? 'From Google Drive' : view.type === 'kind' ? kindInfo(view.kind).plural : view.type === 'folder' ? view.name : ''

  const nav = (v: View, label: string, Icon: typeof DocIcon, n?: number, folder?: string) => {
    const on = JSON.stringify(v) === JSON.stringify(view)
    return (
      <button
        key={label}
        className={`bc-nav${on ? ' on' : ''}${folder !== undefined && over === folder ? ' drop' : ''}`}
        onClick={() => setView(v)}
        onDragOver={folder !== undefined ? (e) => (e.preventDefault(), setOver(folder)) : undefined}
        onDragLeave={folder !== undefined ? () => setOver(null) : undefined}
        onDrop={
          folder !== undefined
            ? (e) => {
                e.preventDefault()
                setOver(null)
                if (dragged.current) void move(dragged.current, folder)
              }
            : undefined
        }
      >
        <Icon size={16} />
        <span>{label}</span>
        {n !== undefined && n > 0 && <small>{n}</small>}
      </button>
    )
  }

  return (
    <div
      className="briefcase"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        void addFiles([...e.dataTransfer.files].map((f) => prism.briefcase.pathOf(f)).filter(Boolean))
      }}
    >
      <aside className="bc-side" aria-label="Briefcase sections">
        <div className="bc-brand">
          <BriefcaseIcon size={22} />
          <h1>Briefcase</h1>
        </div>
        <div className="bc-new-wrap">
          <button
            className="primary bc-new"
            onClick={(e) => {
              e.stopPropagation()
              setNewMenu((o) => !o)
            }}
          >
            <PlusIcon size={16} /> New
          </button>
          {newMenu && (
            <div className="bc-menu" role="menu" onClick={(e) => e.stopPropagation()}>
              <button role="menuitem" onClick={() => void create('doc')}><DocIcon size={15} /> Doc</button>
              <button role="menuitem" onClick={() => void create('sheet')}><SheetIcon size={15} /> Sheet</button>
              <button role="menuitem" onClick={() => void create('slides')}><SlidesIcon size={15} /> Presentation</button>
              <button role="menuitem" onClick={() => void create('project')}><CodeIcon size={15} /> Code project</button>
              <hr />
              <button role="menuitem" onClick={() => (setNewMenu(false), setNewFolder(''))}><FolderIcon size={15} /> Folder</button>
              <button role="menuitem" onClick={() => (setNewMenu(false), void addFiles())}><DownloadIcon size={15} /> Add files from computer</button>
              <button role="menuitem" onClick={() => (setNewMenu(false), setDrive(true))}><GlobeIcon size={15} /> Bring from Google Drive</button>
            </div>
          )}
        </div>
        <nav>
          {nav({ type: 'all' }, 'All files', BriefcaseIcon)}
          {nav({ type: 'recent' }, 'Recent', ClockIcon)}
          {nav({ type: 'starred' }, 'Starred', StarIcon, count((f) => Boolean(f.starred)))}
          {nav({ type: 'drive' }, 'From Google Drive', GlobeIcon, count((f) => f.source === 'drive'))}
        </nav>
        <h2>Types</h2>
        <nav>{KINDS.map((k) => nav({ type: 'kind', kind: k.kind }, k.plural, k.Icon, count((f) => f.kind === k.kind)))}</nav>
        <h2>
          Folders
          <button className="icon-button small" aria-label="New folder" onClick={() => setNewFolder('')}>
            <PlusIcon size={13} />
          </button>
        </h2>
        <nav>
          {folders.map((name) => nav({ type: 'folder', name }, name, FolderIcon, count((f) => f.folder === name), name))}
          {newFolder !== null && (
            <form
              className="bc-folder-form"
              onSubmit={(e) => {
                e.preventDefault()
                if (newFolder.trim()) void prism.briefcase.folder('add', newFolder.trim()).then(load)
                setNewFolder(null)
              }}
            >
              <FolderIcon size={16} />
              <input autoFocus value={newFolder} placeholder="Folder name" aria-label="Folder name" onChange={(e) => setNewFolder(e.target.value)} onBlur={(e) => e.currentTarget.form?.requestSubmit()} onKeyDown={(e) => e.key === 'Escape' && setNewFolder(null)} />
            </form>
          )}
          {folders.length === 0 && newFolder === null && <p className="bc-hint">Make folders to group work by class, project or client. Drag files onto them.</p>}
        </nav>
      </aside>

      <main className="bc-main">
        <header className="bc-head">
          <h2>{title}</h2>
          {view.type === 'folder' && (
            <button
              className="ghost small"
              onClick={() => {
                if (confirm(`Remove the folder “${view.name}”? Its files move to All files.`)) void prism.briefcase.folder('remove', view.name).then(() => (setView({ type: 'all' }), load()))
              }}
            >
              Remove folder
            </button>
          )}
          <span className="spacer" />
          <label className="search-input">
            <SearchIcon size={15} />
            <input value={q} placeholder="Search Briefcase" aria-label="Search Briefcase" onChange={(e) => setQ(e.target.value)} />
          </label>
          <div className="segmented small" role="radiogroup" aria-label="Layout">
            <button role="radio" aria-checked={layout === 'list'} aria-label="List" className={layout === 'list' ? 'on' : ''} onClick={() => setLayout('list')}><ListIcon size={14} /></button>
            <button role="radio" aria-checked={layout === 'grid'} aria-label="Grid" className={layout === 'grid' ? 'on' : ''} onClick={() => setLayout('grid')}><GridIcon size={14} /></button>
          </div>
        </header>

        {view.type === 'all' && !q && folders.length > 0 && (
          <div className="bc-folders">
            {folders.map((name) => (
              <button
                key={name}
                className={`bc-folder${over === name ? ' drop' : ''}`}
                onClick={() => setView({ type: 'folder', name })}
                onDragOver={(e) => (e.preventDefault(), setOver(name))}
                onDragLeave={() => setOver(null)}
                onDrop={(e) => {
                  e.preventDefault()
                  setOver(null)
                  if (dragged.current) void move(dragged.current, name)
                }}
              >
                <FolderIcon size={18} />
                <span>{name}</span>
                <small>{count((f) => f.folder === name)}</small>
              </button>
            ))}
          </div>
        )}

        {items && shown.length === 0 && (
          <div className="bc-empty">
            <BriefcaseIcon size={28} />
            <p>{q ? 'Nothing matches that search.' : view.type === 'drive' ? 'Nothing from Drive yet.' : 'Nothing here yet.'}</p>
            <div className="row">
              <button className="ghost small" onClick={() => setDrive(true)}>Bring from Google Drive</button>
              <button className="ghost small" onClick={() => void addFiles()}>Add files</button>
            </div>
            <small className="muted">You can also drop files anywhere on this page.</small>
          </div>
        )}

        <ul className={`bc-items ${layout}`}>
          {shown.map((f) => (
            <li
              key={key(f)}
              draggable
              onDragStart={(e) => {
                dragged.current = f
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={() => (dragged.current = null)}
              className="bc-item"
            >
              <button className="bc-open" onClick={() => go(urlFor(f))} onAuxClick={(e) => e.button === 1 && go(urlFor(f), true)}>
                <span className={`bc-icon k-${f.kind}`}>
                  <ItemIcon f={f} size={layout === 'grid' ? 28 : 18} />
                </span>
                {renaming === key(f) ? (
                  <input
                    className="bc-rename"
                    autoFocus
                    defaultValue={f.title}
                    aria-label="New name"
                    onClick={(e) => e.stopPropagation()}
                    onBlur={(e) => {
                      if (e.target.value.trim() && e.target.value !== f.title) void prism.briefcase.rename(f.kind, f.id, e.target.value).then(load)
                      setRenaming(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur()
                      if (e.key === 'Escape') setRenaming(null)
                    }}
                  />
                ) : (
                  <span className="bc-title">{f.title}</span>
                )}
                <span className="bc-sub">{subtitle(f)}</span>
                {f.source === 'drive' && <span className="bc-tag">Drive</span>}
                {f.folder && view.type !== 'folder' && <span className="bc-folder-tag"><FolderIcon size={12} /> {f.folder}</span>}
                <span className="bc-date">{when(f.updated)}</span>
              </button>
              <button
                className={`icon-button small bc-star${f.starred ? ' on' : ''}`}
                aria-label={f.starred ? 'Unstar' : 'Star'}
                onClick={() => void prism.briefcase.meta(f.kind, f.id, { starred: !f.starred }).then(load)}
              >
                <StarIcon size={15} filled={f.starred} />
              </button>
              <button
                className="icon-button small"
                aria-label={`More for ${f.title}`}
                aria-haspopup="menu"
                onClick={(e) => {
                  e.stopPropagation()
                  setMenu(menu === key(f) ? null : key(f))
                }}
              >
                <DotsIcon size={16} />
              </button>
              {menu === key(f) && (
                <div className="bc-menu right" role="menu" onClick={(e) => e.stopPropagation()}>
                  <button role="menuitem" onClick={() => (setMenu(null), go(urlFor(f)))}>Open</button>
                  <button role="menuitem" onClick={() => (setMenu(null), go(urlFor(f), true))}>Open in new tab</button>
                  <button role="menuitem" onClick={() => (setMenu(null), setRenaming(key(f)))}>Rename</button>
                  {f.kind === 'file' && (
                    <>
                      <button role="menuitem" onClick={() => (setMenu(null), void prism.briefcase.open(f.id).then((err) => err && toast(err)))}>Open with its app</button>
                      <button role="menuitem" onClick={() => (setMenu(null), void prism.briefcase.show(f.id))}>Show in folder</button>
                      <button role="menuitem" onClick={() => (setMenu(null), void prism.briefcase.saveCopy(f.id).then((p) => p && toast('Saved a copy')))}>Save a copy…</button>
                    </>
                  )}
                  <hr />
                  <span className="bc-menu-label">Move to</span>
                  {f.folder && <button role="menuitem" onClick={() => (setMenu(null), void move(f, ''))}>All files (no folder)</button>}
                  {folders.filter((x) => x !== f.folder).map((name) => (
                    <button key={name} role="menuitem" onClick={() => (setMenu(null), void move(f, name))}>
                      <FolderIcon size={14} /> {name}
                    </button>
                  ))}
                  <hr />
                  <button role="menuitem" className="danger" onClick={() => (setMenu(null), remove(f))}>
                    <TrashIcon size={14} /> Delete
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </main>

      {drive && <DrivePanel config={config} folder={view.type === 'folder' ? view.name : undefined} onClose={() => setDrive(false)} onDone={load} go={go} />}
    </div>
  )
}

const DRIVE_KINDS: { id: 'all' | 'doc' | 'sheet' | 'slides' | 'file'; label: string }[] = [
  { id: 'all', label: 'Everything' },
  { id: 'doc', label: 'Docs' },
  { id: 'sheet', label: 'Sheets' },
  { id: 'slides', label: 'Slides' },
  { id: 'file', label: 'Other files' }
]

/** Pick Drive files and bring them in: Docs, Sheets and Slides become editable Prism files; the rest are copied as they are. */
function DrivePanel({ config, folder, onClose, onDone, go }: { config: PrismConfig; folder?: string; onClose: () => void; onDone: () => void; go: (url: string) => void }) {
  const { prism } = window
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<(typeof DRIVE_KINDS)[number]['id']>('all')
  const [files, setFiles] = useState<DriveFile[]>()
  const [error, setError] = useState<string>()
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [progress, setProgress] = useState<{ done: number; total: number; name: string } | null>(null)
  const connected = config.google.oauth
  // Drive access is asked for the first time it's needed, not when Google is connected.
  const needsDrive = connected && config.google.drive === false
  const [allowing, setAllowing] = useState(false)
  const allowDrive = async (): Promise<void> => {
    setAllowing(true)
    setError(undefined)
    const r = await prism.google.connect(['drive'])
    setAllowing(false)
    if (r.error) setError(r.error)
  }
  useEffect(() => prism.briefcase.onProgress((p) => !(p as { background?: boolean }).background && setProgress(p)), [])
  useEffect(() => {
    if (!connected || needsDrive) return
    setFiles(undefined)
    const t = setTimeout(
      () =>
        void prism.drive.list(q, kind).then((r) => {
          setFiles(r.files)
          setError(r.error)
        }),
      q ? 300 : 0
    )
    return () => clearTimeout(t)
  }, [q, kind, connected, needsDrive])

  const toggle = (id: string): void =>
    setPicked((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const bring = async (): Promise<void> => {
    const list = (files ?? []).filter((f) => picked.has(f.id))
    if (!list.length) return
    setProgress({ done: 0, total: list.length, name: list[0].name })
    try {
      const r = await prism.briefcase.transfer(list, folder)
      const ok = r.filter((x) => x.ok && !x.skipped).length
      const skipped = r.filter((x) => x.skipped).length
      const failed = r.filter((x) => !x.ok)
      toast(
        [ok && `Brought over ${ok}`, skipped && `${skipped} already here`, failed.length && `${failed.length} failed: ${failed[0].error}`].filter(Boolean).join(' · ') || 'Done'
      )
      onDone()
      if (list.length === 1 && r[0]?.ok && r[0].id && r[0].kind) go(urlFor({ kind: r[0].kind, id: r[0].id }))
      else onClose()
    } catch (e) {
      setError(clean(e))
    } finally {
      setProgress(null)
      setPicked(new Set())
    }
  }

  return (
    <div className="bc-drive-scrim" onMouseDown={(e) => e.target === e.currentTarget && !progress && onClose()}>
      <div className="bc-drive" role="dialog" aria-label="Bring files from Google Drive">
        <header>
          <h2>Bring from Google Drive</h2>
          <span className="spacer" />
          <button className="icon-button small" aria-label="Close" onClick={onClose} disabled={Boolean(progress)}>
            <CloseIcon size={14} />
          </button>
        </header>
        {!connected ? (
          <div className="bc-drive-connect">
            <p>{config.google.expired ? 'Google ended Prism’s access to your Drive. Reconnect to see it here.' : 'Connect your Google account to see your Drive here.'}</p>
            <button className="primary" onClick={() => go('prism://settings/google')}>{config.google.expired ? 'Reconnect' : 'Set up Google'}</button>
          </div>
        ) : needsDrive ? (
          <div className="bc-drive-connect">
            <p>Prism needs your permission to see your Drive files. Google's page opens in your usual browser; Prism only reads, it never changes your Drive.</p>
            <button className="primary" disabled={allowing} onClick={() => void allowDrive()}>
              {allowing ? 'Waiting for your browser…' : 'Allow Drive access'}
            </button>
            {error && <p className="error-text">{error}</p>}
          </div>
        ) : (
          <>
            <div className="bc-drive-tools">
              <label className="search-input">
                <SearchIcon size={14} />
                <input value={q} autoFocus placeholder="Search your Drive" aria-label="Search your Drive" onChange={(e) => setQ(e.target.value)} />
              </label>
              <div className="segmented small" role="radiogroup" aria-label="Type">
                {DRIVE_KINDS.map((k) => (
                  <button key={k.id} role="radio" aria-checked={kind === k.id} className={kind === k.id ? 'on' : ''} onClick={() => setKind(k.id)}>
                    {k.label}
                  </button>
                ))}
              </div>
            </div>
            <p className="bc-drive-note muted">Docs, Sheets and Slides become editable copies in Prism. Other files are copied as they are. Your Drive doesn't change.</p>
            <div className="bc-drive-list">
              {error && <p className="error-text">{error}</p>}
              {!files && !error && <p className="muted">Loading your Drive…</p>}
              {files?.length === 0 && <p className="muted">Nothing found.</p>}
              {Boolean(files?.length) && (
                <label className="bc-drive-row bc-drive-all">
                  <input
                    type="checkbox"
                    checked={picked.size > 0 && picked.size === files?.length}
                    ref={(el) => {
                      if (el) el.indeterminate = picked.size > 0 && picked.size < (files?.length ?? 0)
                    }}
                    disabled={Boolean(progress)}
                    onChange={() => setPicked(picked.size === files?.length ? new Set() : new Set(files?.map((f) => f.id)))}
                  />
                  <span className="bc-title">
                    {picked.size === files?.length ? `All ${files?.length} selected` : `Select all ${files?.length} ${kind === 'all' ? 'files' : 'shown'}`}
                  </span>
                </label>
              )}
              {files?.map((f) => (
                <label key={f.id} className={`bc-drive-row${picked.has(f.id) ? ' on' : ''}`}>
                  <input type="checkbox" checked={picked.has(f.id)} onChange={() => toggle(f.id)} />
                  <span className={`bc-icon k-${f.kind === 'slides' ? 'slides' : f.kind}`}>
                    {f.kind === 'doc' ? <DocIcon size={16} /> : f.kind === 'sheet' ? <SheetIcon size={16} /> : f.kind === 'slides' ? <SlidesIcon size={16} /> : <FileIcon size={16} />}
                  </span>
                  <span className="bc-title">{f.name}</span>
                  <span className="bc-sub">{f.size ? formatBytes(f.size) : ''}</span>
                  <span className="bc-date">{when(f.modified)}</span>
                </label>
              ))}
            </div>
            <footer>
              {progress ? (
                <div className="bc-progress" role="status">
                  <span>
                    Bringing over {Math.min(progress.done + 1, progress.total)} of {progress.total}: {progress.name}
                  </span>
                  <div className="download-bar">
                    <span style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
                  </div>
                </div>
              ) : (
                <span className="muted">{picked.size ? `${picked.size} selected` : 'Pick files to bring over'}{folder ? ` into ${folder}` : ''}</span>
              )}
              <span className="spacer" />
              <button className="ghost small" disabled={!files?.length || Boolean(progress)} onClick={() => setPicked(picked.size === files?.length ? new Set() : new Set(files?.map((f) => f.id)))}>
                {picked.size && picked.size === files?.length ? 'Select none' : 'Select all'}
              </button>
              <button className="primary small" disabled={!picked.size || Boolean(progress)} onClick={() => void bring()}>
                Bring to Briefcase
              </button>
            </footer>
          </>
        )}
      </div>
    </div>
  )
}

/** prism://briefcase/file/<id>: a brought-in file, shown inside Prism when it can be. */
export function BriefcaseFile({ id, go }: { id: string; go: (url: string) => void }) {
  const { prism } = window
  const [info, setInfo] = useState<{ title: string; name: string; mime: string; size: number } | null | undefined>(undefined)
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    void prism.briefcase.fileInfo(id).then((i) => {
      setInfo(i)
      if (i && (i.mime.startsWith('text/') || /json|xml|javascript/.test(i.mime) || /\.(py|js|ts|java|c|cpp|h|cs|go|rs|rb|php|md|txt|csv|log|yml|yaml|toml|ini|sh|ps1)$/i.test(i.name))) {
        void prism.briefcase.text(id).then(setText)
      }
    })
  }, [id])
  if (info === undefined) return <div className="page" />
  if (info === null) return <div className="page"><p className="muted">This file was deleted or moved.</p></div>
  const src = `prism://bfile/${id}`
  const kind = info.mime.startsWith('image/') ? 'image' : info.mime === 'application/pdf' ? 'pdf' : info.mime.startsWith('video/') ? 'video' : info.mime.startsWith('audio/') ? 'audio' : text !== null ? 'text' : 'other'
  return (
    <div className="bc-file">
      <header className="bc-file-head">
        <button className="ghost small" onClick={() => go('prism://briefcase')}><BriefcaseIcon size={14} /> Briefcase</button>
        <strong>{info.title}</strong>
        <span className="muted">{formatBytes(info.size)}</span>
        <span className="spacer" />
        {kind === 'text' && (
          <button className="ghost small" onClick={() => void prism.runnit.fromText(info.name, text ?? '').then((pid) => go(`prism://runnit/${pid}`))}>
            <CodeIcon size={14} /> Open in Runnit
          </button>
        )}
        <button className="ghost small" onClick={() => void prism.briefcase.open(id).then((err) => err && toast(err))}>Open with its app</button>
        <button className="ghost small" onClick={() => void prism.briefcase.saveCopy(id).then((p) => p && toast('Saved a copy'))}>Save a copy</button>
      </header>
      <div className={`bc-file-body ${kind}`}>
        {kind === 'image' && <img src={src} alt={info.title} />}
        {kind === 'pdf' && <iframe title={info.title} src={src} />}
        {kind === 'video' && <video src={src} controls />}
        {kind === 'audio' && <audio src={src} controls />}
        {kind === 'text' && <pre>{text}</pre>}
        {kind === 'other' && (
          <div className="bc-empty">
            <FileIcon size={28} />
            <p>Prism can't show this kind of file ({info.name.split('.').pop()?.toUpperCase()}).</p>
            <button className="primary small" onClick={() => void prism.briefcase.open(id).then((err) => err && toast(err))}>Open with its app</button>
          </div>
        )}
      </div>
    </div>
  )
}
