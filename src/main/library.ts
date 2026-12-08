import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { ChartSpec, DocData, FileInfo, FileKind, PresentationData, ProjectData, ProjectMeta, SheetData } from '@shared/types'

/** Where each kind lives under files/ in the Prism folder. */
const DIRS: Record<FileKind, string> = {
  sheet: 'sheets',
  doc: 'docs',
  page: 'pages',
  slides: 'presentations',
  project: 'projects',
  file: 'briefcase'
}

interface ItemMeta {
  folder?: string
  starred?: boolean
  source?: FileInfo['source']
}
interface Index {
  folders: string[]
  items: Record<string, ItemMeta>
}
interface FileMeta {
  title: string
  name: string
  mime: string
  size: number
  source?: FileInfo['source']
  driveId?: string
}

/** Clean a project file path: forward slashes, no leading slash, no "..". */
export function safeRel(p: string): string {
  const parts = String(p).replace(/\\/g, '/').split('/').filter((x) => x && x !== '.' && x !== '..')
  if (!parts.length) throw new Error('Bad file name')
  return parts.map((x) => x.replace(/[<>:"|?*\x00-\x1f]/g, '_')).join('/')
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', txt: 'text/plain', md: 'text/markdown',
  csv: 'text/csv', json: 'application/json', html: 'text/html', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
}
export const mimeFor = (name: string): string => MIME[path.extname(name).slice(1).toLowerCase()] ?? 'application/octet-stream'

/**
 * Prism's own documents, kept in the Prism folder under files/ as plain files: sheets and docs
 * (JSON), pages Claude builds (single-file HTML), presentations (JSON), code projects (folders),
 * and files brought into the Briefcase from Drive or the computer. files/briefcase.json holds
 * folders and stars.
 */
export class Library {
  constructor(private root: string) {}

  private dir(kind: FileKind): string {
    const d = path.join(this.root, 'files', DIRS[kind])
    fs.mkdirSync(d, { recursive: true })
    return d
  }

  private checkId(id: string): void {
    if (!/^[a-z0-9-]{4,64}$/i.test(id)) throw new Error('Bad file id')
  }

  /** The JSON or HTML file for single-file kinds; the folder for projects and briefcase files. */
  private file(kind: FileKind, id: string): string {
    this.checkId(id)
    if (kind === 'project' || kind === 'file') return path.join(this.dir(kind), id)
    return path.join(this.dir(kind), kind === 'page' ? `${id}.html` : `${id}.json`)
  }

  // ---------- Briefcase index (folders, stars, sources) ----------

  private indexFile(): string {
    return path.join(this.root, 'files', 'briefcase.json')
  }

  private index(): Index {
    try {
      const j = JSON.parse(fs.readFileSync(this.indexFile(), 'utf8')) as Index
      return { folders: j.folders ?? [], items: j.items ?? {} }
    } catch {
      return { folders: [], items: {} }
    }
  }

  private writeIndex(ix: Index): void {
    fs.mkdirSync(path.dirname(this.indexFile()), { recursive: true })
    fs.writeFileSync(this.indexFile(), JSON.stringify(ix, null, 1))
  }

  setMeta(kind: FileKind, id: string, patch: ItemMeta): void {
    const ix = this.index()
    const key = `${kind}:${id}`
    ix.items[key] = { ...ix.items[key], ...patch }
    if (patch.folder && !ix.folders.includes(patch.folder)) ix.folders.push(patch.folder)
    this.writeIndex(ix)
  }

  folders(): string[] {
    return this.index().folders
  }

  addFolder(name: string): void {
    const n = name.trim().replace(/[\\/]/g, ' ').slice(0, 60)
    if (!n) return
    const ix = this.index()
    if (!ix.folders.includes(n)) ix.folders.push(n)
    this.writeIndex(ix)
  }

  renameFolder(from: string, to: string): void {
    const n = to.trim().replace(/[\\/]/g, ' ').slice(0, 60)
    if (!n) return
    const ix = this.index()
    ix.folders = ix.folders.map((f) => (f === from ? n : f))
    for (const m of Object.values(ix.items)) if (m.folder === from) m.folder = n
    this.writeIndex(ix)
  }

  /** Remove a folder; what was in it moves to the top level. */
  removeFolder(name: string): void {
    const ix = this.index()
    ix.folders = ix.folders.filter((f) => f !== name)
    for (const m of Object.values(ix.items)) if (m.folder === name) delete m.folder
    this.writeIndex(ix)
  }

  // ---------- Listing ----------

  list(): FileInfo[] {
    const ix = this.index()
    const out: FileInfo[] = []
    const add = (info: FileInfo): void => {
      const m = ix.items[`${info.kind}:${info.id}`]
      out.push({ ...info, folder: m?.folder, starred: m?.starred, source: m?.source ?? info.source })
    }
    for (const kind of ['sheet', 'doc', 'page', 'slides'] as FileKind[]) {
      const d = this.dir(kind)
      const ext = kind === 'page' ? '.html' : '.json'
      for (const f of fs.readdirSync(d)) {
        if (!f.endsWith(ext)) continue
        const id = f.slice(0, -ext.length)
        const full = path.join(d, f)
        let title = id
        try {
          if (kind === 'page') title = /<title>([^<]*)<\/title>/i.exec(fs.readFileSync(full, 'utf8'))?.[1] || id
          else title = (JSON.parse(fs.readFileSync(full, 'utf8')) as { title?: string }).title || id
        } catch {
          /* unreadable files still list under their id */
        }
        add({ id, kind, title, updated: fs.statSync(full).mtimeMs })
      }
    }
    for (const id of fs.readdirSync(this.dir('project'))) {
      const meta = this.readJson<Omit<ProjectData, 'files'>>(path.join(this.dir('project'), id, 'project.json'))
      if (!meta) continue
      add({ id, kind: 'project', title: meta.title, language: meta.language, updated: this.newest(path.join(this.dir('project'), id)) })
    }
    for (const id of fs.readdirSync(this.dir('file'))) {
      const meta = this.readJson<FileMeta>(path.join(this.dir('file'), id, 'meta.json'))
      if (!meta) continue
      add({ id, kind: 'file', title: meta.title, mime: meta.mime, size: meta.size, source: meta.source, updated: fs.statSync(path.join(this.dir('file'), id, 'meta.json')).mtimeMs })
    }
    return out.sort((a, b) => b.updated - a.updated)
  }

  private readJson<T>(f: string): T | null {
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8')) as T
    } catch {
      return null
    }
  }

  private newest(dir: string): number {
    let t = 0
    const walk = (d: string): void => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name)
        if (e.isDirectory()) walk(p)
        else t = Math.max(t, fs.statSync(p).mtimeMs)
      }
    }
    try {
      walk(dir)
    } catch {
      /* gone */
    }
    return t
  }

  title(kind: FileKind, id: string): string | undefined {
    try {
      if (kind === 'page') return /<title>([^<]*)<\/title>/i.exec(fs.readFileSync(this.file(kind, id), 'utf8'))?.[1]
      if (kind === 'project') return this.readJson<{ title: string }>(path.join(this.file(kind, id), 'project.json'))?.title
      if (kind === 'file') return this.readJson<FileMeta>(path.join(this.file(kind, id), 'meta.json'))?.title
      return (this.get(kind, id) as { title?: string } | undefined)?.title
    } catch {
      return undefined
    }
  }

  get(kind: 'sheet' | 'doc' | 'slides', id: string): SheetData | DocData | PresentationData | undefined {
    const f = this.file(kind, id)
    if (!fs.existsSync(f)) return undefined
    return JSON.parse(fs.readFileSync(f, 'utf8'))
  }

  save(kind: 'sheet' | 'doc' | 'slides', id: string, data: SheetData | DocData | PresentationData): void {
    fs.writeFileSync(this.file(kind, id), JSON.stringify(data))
  }

  rename(kind: FileKind, id: string, title: string): void {
    const t = title.trim().slice(0, 200)
    if (!t) return
    if (kind === 'page') {
      const f = this.file(kind, id)
      fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/<title>[^<]*<\/title>/i, `<title>${escape(t)}</title>`))
    } else if (kind === 'project') {
      const f = path.join(this.file(kind, id), 'project.json')
      fs.writeFileSync(f, JSON.stringify({ ...this.readJson<object>(f), title: t }, null, 1))
    } else if (kind === 'file') {
      const f = path.join(this.file(kind, id), 'meta.json')
      fs.writeFileSync(f, JSON.stringify({ ...this.readJson<object>(f), title: t }, null, 1))
    } else {
      const data = this.get(kind, id)
      if (data) this.save(kind, id, { ...data, title: t })
    }
  }

  remove(kind: FileKind, id: string): void {
    fs.rmSync(this.file(kind, id), { force: true, recursive: true })
    const ix = this.index()
    delete ix.items[`${kind}:${id}`]
    this.writeIndex(ix)
  }

  newId(): string {
    return `${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`
  }

  createSheet(title: string, header: string[] = [], rows: string[][] = [], charts: Omit<ChartSpec, 'id'>[] = []): string {
    const id = this.newId()
    const cells: SheetData['cells'] = {}
    header.forEach((v, c) => (cells[`0,${c}`] = { v: String(v), s: { b: true, fill: '#eef1f6' } }))
    rows.forEach((row, r) => row.forEach((v, c) => (cells[`${r + 1},${c}`] = { v: v == null ? '' : String(v) })))
    const cols = Math.max(8, header.length, ...rows.map((r) => r.length))
    const sheet: SheetData = {
      title: title || 'Untitled sheet',
      rows: Math.max(30, rows.length + 10),
      cols: Math.min(60, cols + 2),
      colWidths: {},
      rowHeights: {},
      cells,
      merges: [],
      charts: charts.map((c) => ({ ...c, id: this.newId() }))
    }
    // Wider first column when it holds labels.
    if (header.length) sheet.colWidths[0] = 180
    this.save('sheet', id, sheet)
    return id
  }

  createDoc(title: string, html = ''): string {
    const id = this.newId()
    this.save('doc', id, { title: title || 'Untitled doc', html })
    return id
  }

  /** A page Claude built. Served from prism://files/pages/<id>.html with network access blocked. */
  createPage(title: string, html: string): string {
    const id = this.newId()
    let doc = html.trim()
    if (!/<html[\s>]/i.test(doc)) doc = `<!doctype html><html><head><meta charset="utf-8"><title></title></head><body>${doc}</body></html>`
    if (/<title>[^<]*<\/title>/i.test(doc)) doc = doc.replace(/<title>[^<]*<\/title>/i, `<title>${escape(title)}</title>`)
    else doc = doc.replace(/<head[^>]*>/i, (h) => `${h}<title>${escape(title)}</title>`)
    fs.writeFileSync(this.file('page', id), doc)
    return id
  }

  pagePath(id: string): string | undefined {
    try {
      const f = this.file('page', id)
      return fs.existsSync(f) ? f : undefined
    } catch {
      return undefined
    }
  }

  // ---------- Presentations ----------

  createPresentation(title: string, data?: Partial<PresentationData>): string {
    const id = this.newId()
    const theme = data?.theme ?? { font: "'Segoe UI', system-ui, sans-serif", heading: "'Segoe UI Semibold', 'Segoe UI', system-ui, sans-serif", bg: '#ffffff', text: '#1f2328', accent: '#ad521c' }
    const slides = data?.slides?.length
      ? data.slides
      : [
          {
            id: this.newId(),
            elements: [
              { id: this.newId(), type: 'text' as const, x: 80, y: 180, w: 800, h: 110, html: title || 'Untitled presentation', style: { fontSize: 54, bold: true, align: 'center' as const, valign: 'middle' as const } },
              { id: this.newId(), type: 'text' as const, x: 160, y: 300, w: 640, h: 60, html: 'Click to add a subtitle', style: { fontSize: 24, align: 'center' as const, color: '#5f6368' } }
            ]
          }
        ]
    this.save('slides', id, { title: title || 'Untitled presentation', theme, slides })
    return id
  }

  // ---------- Code projects (Runnit) ----------

  projectDir(id: string): string {
    return this.file('project', id)
  }

  createProject(title: string, language: string, files: { path: string; content: string }[], main: string): string {
    const id = this.newId()
    const dir = this.projectDir(id)
    fs.mkdirSync(dir, { recursive: true })
    for (const f of files) {
      const p = path.join(dir, safeRel(f.path))
      fs.mkdirSync(path.dirname(p), { recursive: true })
      fs.writeFileSync(p, f.content)
    }
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ title: title || 'Untitled project', language, main: safeRel(main) }, null, 1))
    return id
  }

  getProject(id: string): ProjectData | undefined {
    const dir = this.projectDir(id)
    const meta = this.readJson<Omit<ProjectData, 'files'>>(path.join(dir, 'project.json'))
    if (!meta) return undefined
    const files: ProjectData['files'] = []
    const walk = (rel: string): void => {
      for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
        const r = rel ? `${rel}/${e.name}` : e.name
        if (e.name === 'project.json' && !rel) continue
        // Build output and dependencies aren't source.
        if (e.isDirectory()) {
          if (!['node_modules', '.git', '__pycache__', 'target', 'bin', 'obj', '.runnit'].includes(e.name)) walk(r)
        } else if (fs.statSync(path.join(dir, r)).size < 512 * 1024) files.push({ path: r, content: fs.readFileSync(path.join(dir, r), 'utf8') })
      }
    }
    walk('')
    return { ...meta, files: files.sort((a, b) => a.path.localeCompare(b.path)) }
  }

  /** A project's settings (project.json) without reading its files. */
  projectMeta(id: string): ProjectMeta | undefined {
    return this.readJson<ProjectMeta>(path.join(this.projectDir(id), 'project.json')) ?? undefined
  }

  saveProjectMeta(id: string, meta: Partial<ProjectMeta>): ProjectMeta {
    const old = this.projectMeta(id)
    if (!old) throw new Error('No such project')
    const next: ProjectMeta = {
      title: String(meta.title ?? old.title).slice(0, 200) || 'Untitled project',
      language: String(meta.language ?? old.language),
      main: meta.main !== undefined ? safeRel(meta.main) : old.main,
      stdin: String(meta.stdin ?? old.stdin ?? ''),
      command: String(meta.command ?? old.command ?? '').slice(0, 500)
    }
    fs.writeFileSync(path.join(this.projectDir(id), 'project.json'), JSON.stringify(next, null, 1))
    return next
  }

  /** Write a project's files; files missing from the list are deleted. */
  saveProject(id: string, data: ProjectData): void {
    const dir = this.projectDir(id)
    if (!fs.existsSync(path.join(dir, 'project.json'))) throw new Error('No such project')
    const keep = new Set(data.files.map((f) => safeRel(f.path)))
    const old = this.getProject(id)
    for (const f of old?.files ?? []) if (!keep.has(f.path)) fs.rmSync(path.join(dir, f.path), { force: true })
    for (const f of data.files) {
      const p = path.join(dir, safeRel(f.path))
      fs.mkdirSync(path.dirname(p), { recursive: true })
      if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== f.content) fs.writeFileSync(p, f.content)
    }
    const prev = this.projectMeta(id)
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ title: data.title, language: data.language, main: safeRel(data.main), stdin: data.stdin ?? '', command: data.command ?? prev?.command ?? '' }, null, 1))
  }

  // ---------- Files brought in (Drive, the computer) ----------

  addFile(name: string, bytes: Buffer, opts: { title?: string; mime?: string; source?: FileInfo['source']; driveId?: string; folder?: string } = {}): string {
    const id = this.newId()
    const dir = path.join(this.dir('file'), id)
    fs.mkdirSync(dir, { recursive: true })
    const clean = path.basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'file'
    fs.writeFileSync(path.join(dir, clean), bytes)
    const meta: FileMeta = { title: opts.title ?? clean, name: clean, mime: opts.mime ?? mimeFor(clean), size: bytes.length, source: opts.source, driveId: opts.driveId }
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1))
    this.setMeta('file', id, { source: opts.source, ...(opts.folder ? { folder: opts.folder } : {}) })
    return id
  }

  /** A brought-in file's location on disk and type. */
  filePath(id: string): { path: string; mime: string; name: string; title: string; size: number } | undefined {
    try {
      const dir = this.file('file', id)
      const meta = this.readJson<FileMeta>(path.join(dir, 'meta.json'))
      if (!meta) return undefined
      return { path: path.join(dir, meta.name), mime: meta.mime, name: meta.name, title: meta.title, size: meta.size }
    } catch {
      return undefined
    }
  }

  /** Files already brought from Drive, by Drive id (so a second transfer doesn't duplicate). */
  driveIds(): Map<string, { kind: FileKind; id: string }> {
    const out = new Map<string, { kind: FileKind; id: string }>()
    for (const id of fs.readdirSync(this.dir('file'))) {
      const m = this.readJson<FileMeta>(path.join(this.dir('file'), id, 'meta.json'))
      if (m?.driveId) out.set(m.driveId, { kind: 'file', id })
    }
    const ix = this.index()
    for (const [key, m] of Object.entries(ix.items)) {
      const driveId = (m as ItemMeta & { driveId?: string }).driveId
      if (driveId) {
        const [kind, id] = key.split(':') as [FileKind, string]
        out.set(driveId, { kind, id })
      }
    }
    return out
  }

  /** Remember which Drive file a Doc, Sheet or Presentation came from. */
  markFromDrive(kind: FileKind, id: string, driveId: string): void {
    const ix = this.index()
    ix.items[`${kind}:${id}`] = { ...ix.items[`${kind}:${id}`], source: 'drive', driveId } as ItemMeta
    this.writeIndex(ix)
  }
}

const escape = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
