import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FileInfo, ProjectEntry, ProjectFile, ProjectMeta, RunnitLanguage, TerminalShell } from '@shared/types'
import { CodeEditor, type CodeEditorHandle } from './CodeEditor'
import { ClaudeButton } from './ClaudeButton'
import { XTerm, type XTermHandle } from './XTerm'
import { toast } from './Toasts'
import {
  BriefcaseIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  CodeIcon,
  DotsIcon,
  DownloadIcon,
  FileIcon,
  FilePlusIcon,
  FolderIcon,
  FolderPlusIcon,
  GearIcon,
  PanelRightIcon,
  PlayIcon,
  PlusIcon,
  ReloadIcon,
  SparkIcon,
  StopIcon,
  TerminalIcon,
  UploadIcon
} from './icons'

const clean = (e: unknown): string => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
const keep = (k: string, v: unknown): void => {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    // storage is a nicety
  }
}
const kept = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k)
    return v === null ? d : (JSON.parse(v) as T)
  } catch {
    return d
  }
}
const parentOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const nameOf = (p: string): string => p.split('/').pop() ?? p
const extOf = (p: string): string => (nameOf(p).includes('.') ? (nameOf(p).split('.').pop() ?? '').toLowerCase() : '')
const sizeText = (n: number): string => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`)
const fileUrl = (id: string, path: string, bust?: number): string =>
  `prism://rfile/${encodeURIComponent(id)}/${path.split('/').map(encodeURIComponent).join('/')}${bust ? `?t=${bust}` : ''}`

/** prism://runnit and prism://runnit/<id>: Runnit, Prism's code editor and runner. */
export function Runnit({
  id,
  startNew,
  go,
  onDock,
  onAsk,
  completions = true
}: {
  id?: string
  startNew?: boolean
  go: (url: string) => void
  /** Open the Claude dock with a message started. */
  onDock: (text: string) => void
  /** Send a request to Claude in the dock now. */
  onAsk: (text: string) => void
  completions?: boolean
}) {
  return id ? <RunnitProject key={id} id={id} go={go} onDock={onDock} onAsk={onAsk} completions={completions} /> : <RunnitHome startNew={Boolean(startNew)} go={go} />
}

// ---------- Home: projects and new project ----------

function RunnitHome({ startNew, go }: { startNew: boolean; go: (url: string) => void }) {
  const { prism } = window
  const [projects, setProjects] = useState<FileInfo[]>()
  const [langs, setLangs] = useState<RunnitLanguage[]>()
  const [creating, setCreating] = useState(startNew)
  const [name, setName] = useState('')
  const [lang, setLang] = useState('python')
  const [refreshing, setRefreshing] = useState(false)
  const [showAll, setShowAll] = useState(false)
  useEffect(() => {
    void prism.briefcase.list().then((r) => setProjects(r.items.filter((f) => f.kind === 'project')))
    void prism.runnit.languages().then(setLangs)
  }, [])
  const create = async (): Promise<void> => {
    const pid = await prism.runnit.create(name.trim() || `${langs?.find((l) => l.id === lang)?.name ?? 'New'} project`, lang)
    go(`prism://runnit/${pid}`)
  }
  const installed = langs?.filter((l) => l.available) ?? []
  const shown = langs ? (showAll ? langs : [...installed, ...langs.filter((l) => !l.available)].slice(0, Math.max(12, installed.length))) : []
  const picked = langs?.find((l) => l.id === lang)
  return (
    <div className="page runnit-home">
      <div className="page-head">
        <span className="page-icon"><CodeIcon size={22} /></span>
        <h1>Runnit</h1>
        <span className="spacer" />
        <button className="primary" onClick={() => setCreating(true)}><PlusIcon size={15} /> New project</button>
      </div>
      <p className="muted lead-text">
        Build and run real projects: folders, any file type, a terminal, and Claude beside your code. {langs ? `${installed.length} of ${langs.length}` : '…'} languages are ready on this computer.
      </p>

      {creating && (
        <form
          className="card rn-new"
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
        >
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Project name" aria-label="Project name" />
          <div className="rn-langs" role="radiogroup" aria-label="Language">
            {shown.map((l) => (
              <button
                type="button"
                key={l.id}
                role="radio"
                aria-checked={lang === l.id}
                className={`rn-lang${lang === l.id ? ' on' : ''}${l.available ? '' : ' missing'}`}
                onClick={() => setLang(l.id)}
                title={l.available ? l.tool : `Not installed${l.install ? `: ${l.install}` : ''}`}
              >
                <strong>{l.name}</strong>
                <small>{l.available ? `.${l.ext}` : 'Not installed'}</small>
              </button>
            ))}
          </div>
          {langs && !showAll && langs.length > shown.length && (
            <button type="button" className="link rn-more-langs" onClick={() => setShowAll(true)}>
              Show all {langs.length} languages
            </button>
          )}
          {picked && !picked.available && (
            <p className="muted rn-missing">
              {picked.name} isn't installed, so it won't run yet. You can still write it, or set a run command later.
              {picked.install && (
                <>
                  {' '}
                  <button type="button" className="link" onClick={() => void prism.tabs.create(picked.install!.split(' ')[0])}>Get it</button>, then{' '}
                  <button type="button" className="link" onClick={() => (setRefreshing(true), void prism.runnit.languages(true).then(setLangs).finally(() => setRefreshing(false)))}>
                    {refreshing ? 'checking…' : 'check again'}
                  </button>
                  .
                </>
              )}
            </p>
          )}
          <div className="row">
            <button className="primary small" type="submit">Create</button>
            <button className="ghost small" type="button" onClick={() => setCreating(false)}>Cancel</button>
          </div>
        </form>
      )}

      <h2 className="rn-h2">Projects</h2>
      {projects?.length === 0 && <p className="empty-note">No projects yet. Make one, or ask Claude to build something.</p>}
      <ul className="rn-projects">
        {projects?.map((p) => (
          <li key={p.id}>
            <button onClick={() => go(`prism://runnit/${p.id}`)}>
              <CodeIcon size={18} />
              <span className="bc-title">{p.title}</span>
              <span className="bc-sub">{langs?.find((l) => l.id === p.language)?.name ?? p.language}</span>
              <span className="bc-date">{new Date(p.updated).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ---------- The project: explorer, editor, panels ----------

type Open = { file: ProjectFile; text: string; dirty: boolean; saved: string }
type Menu = { x: number; y: number; entry: ProjectEntry | null }
type Panel = 'output' | 'preview' | `term:${string}`

function RunnitProject({ id, go, onDock, onAsk, completions }: { id: string; go: (url: string) => void; onDock: (text: string) => void; onAsk: (text: string) => void; completions: boolean }) {
  const { prism } = window
  const [meta, setMeta] = useState<ProjectMeta | null | undefined>(undefined)
  const [langs, setLangs] = useState<RunnitLanguage[]>()
  const [tree, setTree] = useState<Record<string, ProjectEntry[]>>({})
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['']))
  const [selected, setSelected] = useState('')
  const [tabs, setTabs] = useState<string[]>([])
  const [active, setActive] = useState('')
  const [files, setFiles] = useState<Record<string, Open>>({})
  const [creating, setCreating] = useState<{ dir: string; kind: 'file' | 'folder' } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [dropOn, setDropOn] = useState<string | null>(null)
  const [panel, setPanel] = useState<Panel>('output')
  const [panelOpen, setPanelOpen] = useState(() => kept('runnit.panel', true))
  const [panelH, setPanelH] = useState(() => kept('runnit.panelH', 260))
  // AI suggestions follow Settings → Apps (settings.json → runnit.inlineCompletions).
  const suggestOn = completions
  const setSuggestOn = (inlineCompletions: boolean): void =>
    void prism.config.get().then((c) => prism.config.updateSettings({ runnit: { ...c.settings.runnit, inlineCompletions } }))
  const [settings, setSettings] = useState(false)
  const [run, setRun] = useState<{ id: string; started: number } | null>(null)
  const [last, setLast] = useState<{ code: number | null; ms: number } | null>(null)
  const [terms, setTerms] = useState<{ id: string; title: string; buffer: string; ended?: boolean }[]>([])
  const [shellList, setShellList] = useState<TerminalShell[]>([])
  const [outputKey, setOutputKey] = useState(0)
  const [previewBust, setPreviewBust] = useState(Date.now())
  const [consoleLines, setConsoleLines] = useState<{ stream: 'out' | 'err'; text: string }[]>([])
  const outTerm = useRef<XTermHandle>(null)
  const runRef = useRef<string | null>(null)
  const outBuffer = useRef('')
  const outListeners = useRef(new Set<(d: string) => void>())
  const editorRef = useRef<CodeEditorHandle | null>(null)
  const saveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const filesRef = useRef(files)
  filesRef.current = files

  const isWeb = meta?.language === 'web' || (!meta?.command && /\.html?$/i.test(meta?.main ?? ''))

  // ----- loading -----
  const loadDir = useCallback(
    async (dir: string) => {
      try {
        const list = await prism.runnit.list(id, dir)
        setTree((t) => ({ ...t, [dir]: list }))
      } catch {
        setTree((t) => {
          const n = { ...t }
          delete n[dir]
          return n
        })
      }
    },
    [id]
  )

  const openFile = useCallback(
    async (path: string, focus = true) => {
      setSelected(path)
      if (!filesRef.current[path]) {
        try {
          const f = await prism.runnit.read(id, path)
          setFiles((m) => ({ ...m, [path]: { file: f, text: f.text ?? '', dirty: false, saved: f.text ?? '' } }))
        } catch (e) {
          return toast(clean(e))
        }
      }
      setTabs((t) => (t.includes(path) ? t : [...t, path]))
      if (focus) setActive(path)
    },
    [id]
  )

  useEffect(() => {
    void prism.runnit.meta(id).then((m) => {
      setMeta(m)
      if (m?.main) void openFile(m.main)
    })
    void prism.runnit.languages().then(setLangs)
    void prism.term.shells().then(setShellList)
    void loadDir('')
    void prism.runnit.watch(id)
    // Reattach to a run and terminals that kept going while the page was closed.
    void prism.runnit.lastRun(id).then((r) => {
      if (!r) return
      outBuffer.current = r.buffer
      setOutputKey((k) => k + 1)
      if (r.exit) setLast(r.exit)
      else {
        runRef.current = r.runId
        setRun({ id: r.runId, started: Date.now() })
      }
    })
    void prism.term.list(id).then((l) => setTerms(l))
    const offs = [
      prism.runnit.onData((e) => {
        if (e.runId !== runRef.current) return
        outBuffer.current = (outBuffer.current + e.data).slice(-300_000)
        outListeners.current.forEach((fn) => fn(e.data))
      }),
      prism.runnit.onExit((e) => {
        if (e.runId !== runRef.current) return
        runRef.current = null
        setRun(null)
        setLast({ code: e.code, ms: e.ms })
      }),
      prism.term.onExit((e) => setTerms((l) => l.map((t) => (t.id === e.id ? { ...t, ended: true } : t)))),
      prism.runnit.onChanged((e) => {
        if (e.id !== id) return
        const dirs = new Set(e.paths.map(parentOf))
        dirs.forEach((d) => void loadDir(d))
        // Reload open files that changed on disk (unless the user has unsaved edits).
        for (const p of e.paths) {
          const o = filesRef.current[p]
          if (o && !o.dirty && o.file.kind === 'text') {
            void prism.runnit.read(id, p).then(
              (f) => f.text !== o.saved && setFiles((m) => (m[p] && !m[p].dirty ? { ...m, [p]: { file: f, text: f.text ?? '', dirty: false, saved: f.text ?? '' } } : m)),
              () => undefined
            )
          }
        }
        if (isWebRef.current) setPreviewBust(Date.now())
      })
    ]
    const onMsg = (ev: MessageEvent): void => {
      const d = ev.data as { type?: string; stream?: 'out' | 'err'; text?: string }
      if (d?.type === 'runnit-console') setConsoleLines((l) => [...l.slice(-500), { stream: d.stream ?? 'out', text: d.text ?? '' }])
    }
    window.addEventListener('message', onMsg)
    return () => {
      offs.forEach((o) => o())
      window.removeEventListener('message', onMsg)
      void prism.runnit.unwatch(id)
      // Save anything still waiting.
      for (const [p, o] of Object.entries(filesRef.current)) if (o.dirty) void prism.runnit.write(id, p, o.text)
    }
  }, [id])
  const isWebRef = useRef(isWeb)
  isWebRef.current = isWeb

  useEffect(() => keep('runnit.panel', panelOpen), [panelOpen])
  useEffect(() => keep('runnit.panelH', panelH), [panelH])
  useEffect(() => {
    if (isWeb && panel === 'output' && !run && !last) setPanel('preview')
  }, [isWeb])

  // ----- saving -----
  const saveNow = useCallback(
    async (path: string) => {
      clearTimeout(saveTimers.current[path])
      const o = filesRef.current[path]
      if (!o || !o.dirty) return
      try {
        await prism.runnit.write(id, path, o.text)
        setFiles((m) => (m[path] ? { ...m, [path]: { ...m[path], dirty: m[path].text !== o.text, saved: o.text } } : m))
        if (isWebRef.current) setPreviewBust(Date.now())
      } catch (e) {
        toast(clean(e))
      }
    },
    [id]
  )
  const edit = (path: string, text: string): void => {
    setFiles((m) => (m[path] ? { ...m, [path]: { ...m[path], text, dirty: text !== m[path].saved } } : m))
    clearTimeout(saveTimers.current[path])
    saveTimers.current[path] = setTimeout(() => void saveNow(path), 700)
  }
  const saveAll = async (): Promise<void> => {
    for (const [p, o] of Object.entries(filesRef.current)) if (o.dirty) await saveNow(p)
  }

  // ----- running -----
  const start = async (file?: string): Promise<void> => {
    if (!meta) return
    await saveAll()
    const target = file ?? meta.main
    if (!meta.command && (meta.language === 'web' || /\.html?$/i.test(target))) {
      setConsoleLines([])
      setPreviewBust(Date.now())
      setPanelOpen(true)
      setPanel('preview')
      return
    }
    if (run) await prism.runnit.stop(run.id)
    setPanelOpen(true)
    setPanel('output')
    outBuffer.current = ''
    setOutputKey((k) => k + 1)
    setLast(null)
    try {
      const size = outTerm.current?.size() ?? { cols: 100, rows: 20 }
      const rid = await prism.runnit.run(id, target, size.cols, size.rows)
      runRef.current = rid
      setRun({ id: rid, started: Date.now() })
      requestAnimationFrame(() => outTerm.current?.focus())
    } catch (e) {
      const msg = `\x1b[31m${clean(e)}\x1b[0m\r\n`
      outBuffer.current = msg
      setOutputKey((k) => k + 1)
      setLast({ code: 1, ms: 0 })
    }
  }
  const stop = (): void => {
    if (run) void prism.runnit.stop(run.id)
  }

  // ----- terminals -----
  const newTerminal = async (shellId?: string): Promise<void> => {
    setPanelOpen(true)
    try {
      const tid = await prism.term.open(id, shellId, 100, 20)
      const sh = shellList.find((s) => s.id === shellId) ?? shellList[0]
      setTerms((l) => [...l, { id: tid, title: sh?.name ?? 'Terminal', buffer: '' }])
      setPanel(`term:${tid}`)
    } catch (e) {
      toast(clean(e))
    }
  }
  const closeTerminal = (tid: string): void => {
    void prism.term.kill(tid)
    setTerms((l) => l.filter((t) => t.id !== tid))
    if (panel === `term:${tid}`) setPanel('output')
  }

  // ----- file operations -----
  const refreshAll = (): void => {
    for (const d of Object.keys(tree)) void loadDir(d)
  }
  const dirFor = (entry: ProjectEntry | null): string => (!entry ? '' : entry.dir ? entry.path : parentOf(entry.path))
  const createIn = async (dir: string, kind: 'file' | 'folder', name: string): Promise<void> => {
    const clean2 = name.trim().replace(/\\/g, '/').replace(/^\/+/, '')
    if (!clean2) return
    const path = dir ? `${dir}/${clean2}` : clean2
    try {
      if (kind === 'folder') await prism.runnit.mkdir(id, path)
      else {
        await prism.runnit.write(id, path, '')
        void openFile(path)
      }
      setExpanded((s) => new Set(s).add(dir))
      void loadDir(parentOf(path))
      if (dir) void loadDir(dir)
    } catch (e) {
      toast(clean(e))
    }
  }
  const renameTo = async (from: string, name: string): Promise<void> => {
    const to = parentOf(from) ? `${parentOf(from)}/${name.trim()}` : name.trim()
    if (!name.trim() || to === from) return
    try {
      await prism.runnit.rename(id, from, to)
      // Keep open tabs pointing at the right files.
      const move = (p: string): string => (p === from ? to : p.startsWith(`${from}/`) ? to + p.slice(from.length) : p)
      setTabs((t) => t.map(move))
      setActive((a) => move(a))
      setFiles((m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [move(k), { ...v, file: { ...v.file, path: move(k) } }])))
      if (meta && (meta.main === from || meta.main.startsWith(`${from}/`))) setMeta(await prism.runnit.saveMeta(id, { main: move(meta.main) }))
      void loadDir(parentOf(from))
      void loadDir(parentOf(to))
    } catch (e) {
      toast(clean(e))
    }
  }
  const moveInto = async (from: string, dir: string): Promise<void> => {
    if (from === dir || dir.startsWith(`${from}/`) || parentOf(from) === dir) return
    const to = dir ? `${dir}/${nameOf(from)}` : nameOf(from)
    try {
      await prism.runnit.rename(id, from, to)
      const move = (p: string): string => (p === from ? to : p.startsWith(`${from}/`) ? to + p.slice(from.length) : p)
      setTabs((t) => t.map(move))
      setActive((a) => move(a))
      setFiles((m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [move(k), v])))
      void loadDir(parentOf(from))
      void loadDir(dir)
      setExpanded((s) => new Set(s).add(dir))
    } catch (e) {
      toast(clean(e))
    }
  }
  const remove = async (entry: ProjectEntry): Promise<void> => {
    if (!confirm(`Move ${entry.path}${entry.dir ? ' and everything in it' : ''} to the Recycle Bin?`)) return
    try {
      await prism.runnit.remove(id, entry.path)
      const gone = (p: string): boolean => p === entry.path || p.startsWith(`${entry.path}/`)
      setTabs((t) => t.filter((p) => !gone(p)))
      setActive((a) => (gone(a) ? '' : a))
      setFiles((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !gone(k))))
      void loadDir(parentOf(entry.path))
    } catch (e) {
      toast(clean(e))
    }
  }
  const upload = async (dir: string, folder: boolean): Promise<void> => {
    try {
      const added = await prism.runnit.upload(id, dir, folder)
      if (added.length) {
        setExpanded((s) => new Set(s).add(dir))
        void loadDir(dir)
        toast(`Added ${added.length === 1 ? nameOf(added[0]) : `${added.length} items`}`)
      }
    } catch (e) {
      toast(clean(e))
    }
  }
  const dropFiles = async (dir: string, list: FileList): Promise<void> => {
    try {
      const added = await prism.runnit.drop(id, dir, [...list])
      setExpanded((s) => new Set(s).add(dir))
      void loadDir(dir)
      if (added.length) toast(`Added ${added.length === 1 ? nameOf(added[0]) : `${added.length} items`}`)
    } catch (e) {
      toast(clean(e))
    }
  }
  const download = async (path?: string): Promise<void> => {
    try {
      const out = await prism.runnit.download(id, path)
      if (out) toast(`Saved to ${out}`)
    } catch (e) {
      toast(clean(e))
    }
  }
  const closeTab = (path: string): void => {
    void saveNow(path)
    setTabs((t) => {
      const i = t.indexOf(path)
      const next = t.filter((p) => p !== path)
      if (active === path) setActive(next[Math.max(0, i - 1)] ?? '')
      return next
    })
  }

  // Keyboard: F5 runs, Ctrl+` toggles the terminal panel, Ctrl+Shift+I the AI panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'F5') {
        e.preventDefault()
        void start()
      } else if (e.ctrlKey && e.key === '`') {
        e.preventDefault()
        setPanelOpen((o) => !o)
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'i') {
        e.preventDefault()
        onDock(`In my Runnit project "${meta?.title ?? ''}"${active ? ` (I have ${active} open)` : ''}: `)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const lang = useMemo(() => langs?.find((l) => l.id === meta?.language), [langs, meta?.language])
  const suggest = useCallback(
    (before: string, after: string) => prism.runnit.complete({ file: active, before, after, language: lang?.name, project: id }),
    [active, lang?.name, id]
  )
  const cancelSuggest = useCallback(() => void prism.runnit.cancelComplete(), [])

  if (meta === undefined) return <div className="runnit" />
  if (meta === null) return <div className="page"><p className="muted">This project was deleted or moved.</p></div>

  const cur = active ? files[active] : undefined
  const runnable = (p: string): boolean => Boolean(langs?.some((l) => l.ext === extOf(p))) || /\.(mjs|cjs|mts|pyw|cc|cxx|cmd|htm|kts|exs)$/i.test(p)

  // ----- the tree -----
  const renderDir = (dir: string, depth: number): React.ReactNode => {
    const list = tree[dir]
    if (!list) return depth > 0 ? <li className="rn-tree-loading" style={{ paddingLeft: 12 + depth * 14 }}>Loading…</li> : null
    return (
      <>
        {creating && creating.dir === dir && (
          <li style={{ paddingLeft: 10 + depth * 14 }}>
            <NameInput
              placeholder={creating.kind === 'file' ? 'name.ext' : 'folder name'}
              onDone={(v) => {
                setCreating(null)
                if (v) void createIn(dir, creating.kind, v)
              }}
            />
          </li>
        )}
        {list.map((e) => {
          const open = expanded.has(e.path)
          return (
            <li key={e.path}>
              {renaming === e.path ? (
                <div style={{ paddingLeft: 10 + depth * 14 }}>
                  <NameInput
                    initial={e.name}
                    onDone={(v) => {
                      setRenaming(null)
                      if (v) void renameTo(e.path, v)
                    }}
                  />
                </div>
              ) : (
                <button
                  className={`rn-node${selected === e.path ? ' sel' : ''}${active === e.path ? ' on' : ''}${dropOn === e.path ? ' drop' : ''}${e.heavy ? ' heavy' : ''}`}
                  style={{ paddingLeft: 8 + depth * 14 }}
                  title={e.dir ? e.path : `${e.path} · ${sizeText(e.size)}`}
                  draggable
                  onDragStart={(ev) => ev.dataTransfer.setData('application/x-runnit-path', e.path)}
                  onDragOver={(ev) => {
                    if (!e.dir) return
                    ev.preventDefault()
                    setDropOn(e.path)
                  }}
                  onDragLeave={() => setDropOn((d) => (d === e.path ? null : d))}
                  onDrop={(ev) => {
                    if (!e.dir) return
                    ev.preventDefault()
                    ev.stopPropagation()
                    setDropOn(null)
                    const inner = ev.dataTransfer.getData('application/x-runnit-path')
                    if (inner) void moveInto(inner, e.path)
                    else if (ev.dataTransfer.files.length) void dropFiles(e.path, ev.dataTransfer.files)
                  }}
                  onClick={() => {
                    setSelected(e.path)
                    if (e.dir) {
                      setExpanded((s) => {
                        const n = new Set(s)
                        if (n.has(e.path)) n.delete(e.path)
                        else {
                          n.add(e.path)
                          void loadDir(e.path)
                        }
                        return n
                      })
                    } else void openFile(e.path)
                  }}
                  onContextMenu={(ev) => {
                    ev.preventDefault()
                    setSelected(e.path)
                    setMenu({ x: ev.clientX, y: ev.clientY, entry: e })
                  }}
                  onKeyDown={(ev) => {
                    if (ev.key === 'F2') setRenaming(e.path)
                    if (ev.key === 'Delete') void remove(e)
                  }}
                >
                  {e.dir ? (open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />) : <span className="rn-twisty" />}
                  {e.dir ? <FolderIcon size={14} /> : <FileIcon size={14} />}
                  <span className="rn-node-name">{e.name}</span>
                  {e.path === meta.main && !meta.command && <small className="rn-main">main</small>}
                  {files[e.path]?.dirty && <span className="rn-dirty" aria-label="Unsaved" />}
                </button>
              )}
              {e.dir && open && <ul>{renderDir(e.path, depth + 1)}</ul>}
            </li>
          )
        })}
        {list.length === 0 && depth === 0 && !creating && <li className="rn-tree-empty">Empty. Add a file, or drop files here.</li>}
      </>
    )
  }

  const menuItems = (entry: ProjectEntry | null): { label: string; run: () => void; danger?: boolean; sep?: boolean }[] => {
    const dir = dirFor(entry)
    const items: { label: string; run: () => void; danger?: boolean; sep?: boolean }[] = [
      { label: 'New file', run: () => (setExpanded((s) => new Set(s).add(dir)), setCreating({ dir, kind: 'file' })) },
      { label: 'New folder', run: () => (setExpanded((s) => new Set(s).add(dir)), setCreating({ dir, kind: 'folder' })) },
      { label: 'Upload files…', run: () => void upload(dir, false) },
      { label: 'Upload a folder…', run: () => void upload(dir, true) }
    ]
    if (entry) {
      items.push({ label: '', run: () => undefined, sep: true })
      if (!entry.dir && runnable(entry.path)) items.push({ label: 'Run this file', run: () => void start(entry.path) })
      if (!entry.dir && entry.path !== meta.main) items.push({ label: 'Make it the main file', run: () => void prism.runnit.saveMeta(id, { main: entry.path }).then(setMeta) })
      if (!entry.dir && extOf(entry.path) === 'zip') items.push({ label: 'Extract here', run: () => void prism.runnit.unzip(id, entry.path).then(() => loadDir(parentOf(entry.path)), (e) => toast(clean(e))) })
      items.push({ label: 'Rename', run: () => setRenaming(entry.path) })
      items.push({ label: entry.dir ? 'Download as .zip' : 'Download', run: () => void download(entry.path) })
      items.push({ label: 'Show in File Explorer', run: () => void prism.runnit.reveal(id, entry.path) })
      items.push({ label: 'Copy path', run: () => void navigator.clipboard.writeText(entry.path) })
      items.push({ label: 'Ask Claude about this', run: () => onAsk(`In my Runnit project "${meta?.title ?? ''}" (id ${id}), explain ${entry.path}${entry.dir ? ' (folder)' : ''}.`) })
      items.push({ label: '', run: () => undefined, sep: true })
      items.push({ label: 'Delete', danger: true, run: () => void remove(entry) })
    } else {
      items.push({ label: '', run: () => undefined, sep: true })
      items.push({ label: 'Download project as .zip', run: () => void download() })
      items.push({ label: 'Open project folder', run: () => void prism.runnit.reveal(id) })
    }
    return items
  }

  const viewer = (o: Open): React.ReactNode => {
    const f = o.file
    const url = fileUrl(id, f.path, previewBust)
    if (f.kind === 'text')
      return (
        <CodeEditor
          key={f.path}
          file={f.path}
          value={o.text}
          onChange={(v) => edit(f.path, v)}
          onRun={() => void start(runnable(f.path) ? f.path : undefined)}
          onSave={() => void saveNow(f.path)}
          suggest={suggest}
          suggestOn={suggestOn}
          cancelSuggest={cancelSuggest}
          handle={(h) => (editorRef.current = h)}
        />
      )
    if (f.mime.startsWith('image/')) return <div className="rn-view rn-view-img"><img src={url} alt={nameOf(f.path)} /></div>
    if (f.mime.startsWith('video/')) return <div className="rn-view"><video src={url} controls /></div>
    if (f.mime.startsWith('audio/')) return <div className="rn-view"><audio src={url} controls /></div>
    if (f.mime === 'application/pdf') return <iframe className="rn-view-frame" title={nameOf(f.path)} src={url} />
    return (
      <div className="rn-view rn-view-other">
        <FileIcon size={32} />
        <strong>{nameOf(f.path)}</strong>
        <span className="muted">{f.note ?? `${f.mime || 'Binary file'} · ${sizeText(f.size)}`}</span>
        <div className="row">
          <button className="ghost small" onClick={() => void download(f.path)}><DownloadIcon size={13} /> Download</button>
          <button className="ghost small" onClick={() => void prism.runnit.reveal(id, f.path)}>Show in File Explorer</button>
        </div>
      </div>
    )
  }

  return (
    <div className="runnit" onClick={() => menu && setMenu(null)}>
      <header className="rn-bar">
        <button className="icon-button" aria-label="Briefcase" title="Briefcase" onClick={() => go('prism://briefcase')}><BriefcaseIcon size={17} /></button>
        <button className="icon-button" aria-label="All projects" title="All projects" onClick={() => go('prism://runnit')}><CodeIcon size={17} /></button>
        <input
          className="pres-title"
          value={meta.title}
          aria-label="Project name"
          onChange={(e) => setMeta({ ...meta, title: e.target.value })}
          onBlur={() => void prism.runnit.saveMeta(id, { title: meta.title })}
        />
        <span className={`rn-badge${lang && !lang.available && !meta.command ? ' missing' : ''}`} title={meta.command ? `Run command: ${meta.command}` : lang?.available ? lang.tool : 'Not installed on this computer'}>
          {meta.command ? 'Custom command' : (lang?.name ?? meta.language)}
          {lang && !lang.available && !meta.command && ' · not installed'}
        </span>
        <span className="pres-status muted">{Object.values(files).some((f) => f.dirty) ? 'Saving…' : 'Saved'}</span>
        <span className="spacer" />
        <label className="rn-suggest" title="Grey suggestions while you type. Tab accepts, Ctrl+Right takes one word, Esc dismisses, Alt+\ asks on demand. Also in Settings → Apps.">
          <input type="checkbox" checked={suggestOn} onChange={(e) => setSuggestOn(e.target.checked)} /> AI suggestions
        </label>
        <button className="icon-button" aria-label="Project settings" title="Project settings" aria-expanded={settings} onClick={(e) => (e.stopPropagation(), setSettings((s) => !s))}><GearIcon size={16} /></button>
        <button className={`icon-button${panelOpen ? ' on' : ''}`} aria-label="Terminal and output (Ctrl+`)" title="Terminal and output (Ctrl+`)" onClick={() => setPanelOpen((o) => !o)}><TerminalIcon size={16} /></button>
        <ClaudeButton
          onDock={onDock}
          onAsk={onAsk}
          scope={() => (editorRef.current?.selection().trim() ? `On the selected code in ${nameOf(active)}` : active ? `On ${nameOf(active)}` : 'On the project')}
          actions={(
            [
              ['Explain', 'explain'],
              ['Find and fix bugs', 'review for bugs and fix the real ones in'],
              ['Refactor', 'refactor, clearer and simpler without changing what it does,'],
              ['Add comments', 'add brief, useful comments to'],
              ['Write tests', 'write tests for, and run them,']
            ] as const
          ).map(([label, how]) => ({
            label,
            prompt: () => {
              const sel = editorRef.current?.selection().trim() ?? ''
              const what = sel ? `this code from ${active}:\n\`\`\`\n${sel.slice(0, 6000)}\n\`\`\`` : active || 'the project'
              return `In my Runnit project "${meta.title}" (project id ${id}), ${how} ${what}. Use the runnit_* tools to read and change the files.`
            }
          }))}
          seed={`In my Runnit project "${meta.title}" (project id ${id})${active ? `, I have ${active} open` : ''}: `}
        />
        {run ? (
          <button className="ghost small danger" onClick={stop}><StopIcon size={12} /> Stop</button>
        ) : (
          <button className="primary small" onClick={() => void start()} title="Run (F5)"><PlayIcon size={12} /> {isWeb ? 'Preview' : 'Run'}</button>
        )}
      </header>

      {settings && (
        <ProjectSettings
          meta={meta}
          langs={langs ?? []}
          onClose={() => setSettings(false)}
          onSave={(m) => void prism.runnit.saveMeta(id, m).then((x) => (setMeta(x), setSettings(false), toast('Saved')))}
        />
      )}

      <div className="rn-body">
        <aside
          className={`rn-files${dropOn === '' ? ' drop' : ''}`}
          aria-label="Files"
          onDragOver={(e) => {
            e.preventDefault()
            if (dropOn === null) setDropOn('')
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropOn(null)
          }}
          onDrop={(e) => {
            e.preventDefault()
            setDropOn(null)
            const inner = e.dataTransfer.getData('application/x-runnit-path')
            if (inner) void moveInto(inner, '')
            else if (e.dataTransfer.files.length) void dropFiles('', e.dataTransfer.files)
          }}
          onContextMenu={(e) => {
            if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('rn-tree')) return
            e.preventDefault()
            setMenu({ x: e.clientX, y: e.clientY, entry: null })
          }}
        >
          <div className="rn-files-head">
            <span>Explorer</span>
            <span className="spacer" />
            <button className="icon-button small" aria-label="New file" title="New file" onClick={() => setCreating({ dir: dirFor(tree && selected ? findEntry(tree, selected) : null), kind: 'file' })}><FilePlusIcon size={14} /></button>
            <button className="icon-button small" aria-label="New folder" title="New folder" onClick={() => setCreating({ dir: dirFor(selected ? findEntry(tree, selected) : null), kind: 'folder' })}><FolderPlusIcon size={14} /></button>
            <button className="icon-button small" aria-label="Upload files" title="Upload files" onClick={() => void upload(dirFor(selected ? findEntry(tree, selected) : null), false)}><UploadIcon size={14} /></button>
            <button className="icon-button small" aria-label="Refresh" title="Refresh" onClick={refreshAll}><ReloadIcon size={13} /></button>
            <button className="icon-button small" aria-label="More" title="More" onClick={(e) => (e.stopPropagation(), setMenu({ x: e.clientX, y: e.clientY, entry: null }))}><DotsIcon size={14} /></button>
          </div>
          <ul className="rn-tree">{renderDir('', 0)}</ul>
          <p className="rn-drop-hint">Drop files or folders here to add them</p>
        </aside>

        <main className="rn-main-area">
          <div className="rn-tabs" role="tablist" aria-label="Open files">
            {tabs.map((p) => (
              <div key={p} className={`rn-tab${p === active ? ' on' : ''}`} role="tab" aria-selected={p === active} title={p}>
                <button className="rn-tab-name" onClick={() => setActive(p)} onAuxClick={(e) => e.button === 1 && closeTab(p)}>
                  {nameOf(p)}
                  {files[p]?.dirty && <span className="rn-dirty" aria-label="Unsaved" />}
                </button>
                <button className="icon-button small" aria-label={`Close ${nameOf(p)}`} onClick={() => closeTab(p)}><CloseIcon size={11} /></button>
              </div>
            ))}
          </div>
          <div className="rn-editor">
            {cur ? viewer(cur) : (
              <div className="rn-empty">
                <CodeIcon size={28} />
                <p>Open a file from the Explorer, or press <kbd>F5</kbd> to run the project.</p>
                <p className="muted">Ask Claude to build something with the Claude button.</p>
              </div>
            )}
          </div>

          {panelOpen && (
            <section className="rn-console" style={{ height: panelH }}>
              <div
                className="rn-resize"
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize panel"
                onPointerDown={(e) => {
                  const startY = e.clientY
                  const startH = panelH
                  const move = (ev: PointerEvent): void => setPanelH(Math.max(120, Math.min(window.innerHeight - 220, startH + startY - ev.clientY)))
                  const up = (): void => {
                    window.removeEventListener('pointermove', move)
                    window.removeEventListener('pointerup', up)
                  }
                  window.addEventListener('pointermove', move)
                  window.addEventListener('pointerup', up)
                }}
              />
              <div className="rn-console-tabs" role="tablist">
                {isWeb && <button role="tab" aria-selected={panel === 'preview'} className={panel === 'preview' ? 'on' : ''} onClick={() => setPanel('preview')}>Preview</button>}
                <button role="tab" aria-selected={panel === 'output'} className={panel === 'output' ? 'on' : ''} onClick={() => setPanel('output')}>
                  {isWeb ? 'Console' : 'Output'}
                </button>
                {terms.map((t, i) => (
                  <span key={t.id} className={`rn-term-tab${panel === `term:${t.id}` ? ' on' : ''}`}>
                    <button role="tab" aria-selected={panel === `term:${t.id}`} onClick={() => setPanel(`term:${t.id}`)}>
                      <TerminalIcon size={12} /> {t.title}{terms.filter((x) => x.title === t.title).length > 1 ? ` ${i + 1}` : ''}{t.ended ? ' (ended)' : ''}
                    </button>
                    <button className="icon-button small" aria-label={`Close ${t.title}`} onClick={() => closeTerminal(t.id)}><CloseIcon size={10} /></button>
                  </span>
                ))}
                <ShellPicker shells={shellList} onPick={(s) => void newTerminal(s)} />
                <span className="spacer" />
                {run && <span className="rn-running"><span className="run-dot running" /> Running · type here to answer input</span>}
                {last && !run && panel === 'output' && (
                  <span className={`rn-exit${last.code === 0 ? ' ok' : ' bad'}`}>
                    {last.code === 0 ? 'Finished' : last.code === null ? 'Stopped' : `Exit code ${last.code}`}
                    {last.ms ? ` · ${(last.ms / 1000).toFixed(2)} s` : ''}
                  </span>
                )}
                {last && !run && last.code !== 0 && last.code !== null && panel === 'output' && (
                  <button
                    className="ghost small"
                    onClick={() => onAsk(`In my Runnit project "${meta.title}" (id ${id}), the last run of ${active || 'the project'} failed. Find the cause and fix it, then run it again to check. The end of the output:\n\`\`\`\n${outBuffer.current.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').slice(-3000)}\n\`\`\``)}
                  >
                    <SparkIcon size={12} /> Fix with Claude
                  </button>
                )}
                <button className="icon-button small" aria-label="Hide panel" onClick={() => setPanelOpen(false)}><ChevronDownIcon size={13} /></button>
              </div>
              <div className="rn-panel-body">
                {isWeb && panel === 'output' && (
                  <pre className="rn-out">
                    {consoleLines.length === 0 && <span className="muted">console.log output from the preview shows here.</span>}
                    {consoleLines.map((l, i) => (
                      <span key={i} className={`rn-${l.stream}`}>{l.text + '\n'}</span>
                    ))}
                  </pre>
                )}
                {!isWeb && (
                  <XTerm
                    key={`out-${outputKey}`}
                    ref={outTerm}
                    label="Program output"
                    visible={panel === 'output'}
                    initial={outBuffer.current || '\x1b[2mPress Run (F5). Output shows here, and you can type when the program asks for input.\x1b[0m\r\n'}
                    subscribe={(w) => {
                      outListeners.current.add(w)
                      return () => outListeners.current.delete(w)
                    }}
                    onInput={(d) => runRef.current && void prism.runnit.input(runRef.current, d)}
                    onResize={(c, r) => runRef.current && void prism.runnit.resizeRun(runRef.current, c, r)}
                  />
                )}
                {terms.map((t) => (
                  <XTerm
                    key={t.id}
                    label={`${t.title} terminal`}
                    visible={panel === `term:${t.id}`}
                    initial={t.buffer}
                    subscribe={(w) => prism.term.onData((e) => e.id === t.id && w(e.data))}
                    onInput={(d) => void prism.term.write(t.id, d)}
                    onResize={(c, r) => void prism.term.resize(t.id, c, r)}
                  />
                ))}
                {isWeb && panel === 'preview' && (
                  <iframe className="rn-preview" title="Preview" sandbox="allow-scripts allow-forms allow-modals allow-popups" src={fileUrl(id, meta.main, previewBust)} />
                )}
              </div>
            </section>
          )}
        </main>

      </div>

      {menu && (
        <div className="rn-menu" role="menu" style={{ left: Math.min(menu.x, window.innerWidth - 220), top: Math.min(menu.y, window.innerHeight - 340) }} onClick={(e) => e.stopPropagation()}>
          {menuItems(menu.entry).map((m, i) =>
            m.sep ? (
              <hr key={i} />
            ) : (
              <button
                key={i}
                role="menuitem"
                className={m.danger ? 'danger' : ''}
                onClick={() => {
                  setMenu(null)
                  m.run()
                }}
              >
                {m.label}
              </button>
            )
          )}
        </div>
      )}

      {lang && !lang.available && !meta.command && meta.language !== 'web' && (
        <div className="rn-hint" role="status">
          {lang.name} isn't installed on this computer.{' '}
          {lang.install && <button className="link" onClick={() => void prism.tabs.create(lang.install!.split(' ')[0])}>Get it</button>}{' '}
          <button className="link" onClick={() => void prism.runnit.languages(true).then((l) => (setLangs(l), toast(l.find((x) => x.id === meta.language)?.available ? `${lang.name} found` : 'Still not found')))}>
            Check again
          </button>
        </div>
      )}
    </div>
  )
}

function findEntry(tree: Record<string, ProjectEntry[]>, path: string): ProjectEntry | null {
  return tree[parentOf(path)]?.find((e) => e.path === path) ?? null
}

function NameInput({ initial = '', placeholder, onDone }: { initial?: string; placeholder?: string; onDone: (v: string) => void }) {
  const [v, setV] = useState(initial)
  const done = useRef(false)
  const finish = (val: string): void => {
    if (done.current) return
    done.current = true
    onDone(val)
  }
  return (
    <input
      className="rn-name-input"
      autoFocus
      value={v}
      placeholder={placeholder}
      aria-label={placeholder ?? 'Name'}
      onFocus={(e) => {
        const dot = initial.lastIndexOf('.')
        e.currentTarget.setSelectionRange(0, dot > 0 ? dot : initial.length)
      }}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => finish(v.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(v.trim())
        if (e.key === 'Escape') finish('')
      }}
    />
  )
}

function ShellPicker({ shells, onPick }: { shells: TerminalShell[]; onPick: (id?: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <span className="rn-shell-picker">
      <button className="icon-button small" aria-label="New terminal" title="New terminal" onClick={() => onPick(shells[0]?.id)}><PlusIcon size={12} /></button>
      {shells.length > 1 && (
        <button className="icon-button small" aria-label="Pick a shell" title="Pick a shell" aria-expanded={open} onClick={(e) => (e.stopPropagation(), setOpen((o) => !o))}>
          <ChevronDownIcon size={11} />
        </button>
      )}
      {open && (
        <span className="rn-menu rn-shell-menu" role="menu" onMouseLeave={() => setOpen(false)}>
          {shells.map((s) => (
            <button key={s.id} role="menuitem" onClick={() => (setOpen(false), onPick(s.id))}>{s.name}</button>
          ))}
        </span>
      )}
    </span>
  )
}

function ProjectSettings({ meta, langs, onClose, onSave }: { meta: ProjectMeta; langs: RunnitLanguage[]; onClose: () => void; onSave: (m: Partial<ProjectMeta>) => void }) {
  const [main, setMain] = useState(meta.main)
  const [command, setCommand] = useState(meta.command ?? '')
  const [language, setLanguage] = useState(meta.language)
  return (
    <form
      className="rn-settings card"
      onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault()
        onSave({ main, command, language })
      }}
    >
      <h3>Project settings</h3>
      <label>
        <span>Main file</span>
        <input value={main} onChange={(e) => setMain(e.target.value)} placeholder="main.py" />
        <small className="muted">What Run starts.</small>
      </label>
      <label>
        <span>Run command</span>
        <input value={command} onChange={(e) => setCommand(e.target.value)} placeholder="Optional, e.g. npm start, python -m app, cargo run" />
        <small className="muted">When set, Run uses this command in the project folder instead of the main file.</small>
      </label>
      <label>
        <span>Language</span>
        <select value={language} onChange={(e) => setLanguage(e.target.value)}>
          {langs.map((l) => (
            <option key={l.id} value={l.id}>{l.name}{l.available ? '' : ' (not installed)'}</option>
          ))}
        </select>
      </label>
      <div className="row">
        <button className="primary small" type="submit">Save</button>
        <button className="ghost small" type="button" onClick={onClose}>Cancel</button>
      </div>
    </form>
  )
}
