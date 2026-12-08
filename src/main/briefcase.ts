import { shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { DriveFile, FileInfo, FileReport } from '@shared/types'
import type { GoogleOAuth } from './googleOAuth'
import type { Library } from './library'
import { fromGoogleSlides, type GooglePresentation } from './slidesImport'

/** Rows from CSV text (quotes and embedded newlines handled). */
export function csvRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') q = false
      else cell += c
    } else if (c === '"') q = true
    else if (c === ',') {
      row.push(cell)
      cell = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

/** Google file types without a Prism editor (Forms, Drawings…) come over as PDFs. */
const AS_PDF = /application\/vnd\.google-apps\.(drawing|form|jam|site|script)/

export interface TransferResult {
  name: string
  ok: boolean
  kind?: FileInfo['kind']
  id?: string
  skipped?: boolean
  error?: string
}

/**
 * Briefcase: brings Drive files into Prism (as editable Prism files where Prism has an editor),
 * imports files from the computer, and opens them safely.
 */
export class Briefcase {
  constructor(
    private library: Library,
    private google: GoogleOAuth,
    private check: (file: string) => Promise<FileReport>
  ) {}

  /** Copy Drive files into the Briefcase. Already-transferred ones are skipped unless `again`. */
  async transfer(files: DriveFile[], folder: string | undefined, progress: (done: number, total: number, name: string) => void, again = false): Promise<TransferResult[]> {
    const have = this.library.driveIds()
    const out: TransferResult[] = []
    let done = 0
    for (const f of files) {
      progress(done, files.length, f.name)
      const prior = have.get(f.id)
      if (prior && !again) {
        out.push({ name: f.name, ok: true, skipped: true, ...prior })
        done++
        continue
      }
      try {
        let kind: FileInfo['kind']
        let id: string
        if (f.kind === 'doc') {
          const html = await this.google.export(f.id, 'doc')
          const inner = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html
          id = this.library.createDoc(f.name, inner.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, ''))
          kind = 'doc'
        } else if (f.kind === 'sheet') {
          const rows = csvRows(await this.google.export(f.id, 'sheet'))
          id = this.library.createSheet(f.name, rows[0] ?? [], rows.slice(1))
          kind = 'sheet'
        } else if (f.kind === 'slides') {
          const g = (await this.google.slides(f.id)) as GooglePresentation
          const data = await fromGoogleSlides(g, (url) => this.image(url))
          id = this.library.createPresentation(f.name, data)
          kind = 'slides'
        } else if (f.mime && AS_PDF.test(f.mime)) {
          const res = await this.google.request(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}/export?mimeType=application/pdf`, {}, 'Google Drive')
          id = this.library.addFile(`${f.name}.pdf`, Buffer.from(await res.arrayBuffer()), { title: f.name, mime: 'application/pdf', source: 'drive', driveId: f.id, folder })
          kind = 'file'
        } else {
          id = this.library.addFile(f.name, await this.google.download(f.id), { mime: f.mime, source: 'drive', driveId: f.id, folder })
          kind = 'file'
        }
        if (kind !== 'file') {
          this.library.markFromDrive(kind, id, f.id)
          if (folder) this.library.setMeta(kind, id, { folder })
        }
        out.push({ name: f.name, ok: true, kind, id })
      } catch (err) {
        out.push({ name: f.name, ok: false, error: (err as Error).message })
      }
      done++
    }
    progress(done, files.length, '')
    return out
  }

  /** Slides image links expire: fetch each image once and keep it as a data: URL (8 MB max). */
  private async image(url: string): Promise<string | null> {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
      if (!res.ok) return null
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length > 8 * 1024 * 1024) return null
      return `data:${res.headers.get('content-type') ?? 'image/png'};base64,${buf.toString('base64')}`
    } catch {
      return null
    }
  }

  /** Files dropped or picked from the computer. Prism's own kinds stay as files; code goes to Runnit separately. */
  importLocal(paths: string[], folder?: string): TransferResult[] {
    return paths.map((p) => {
      try {
        const st = fs.statSync(p)
        if (!st.isFile()) return { name: path.basename(p), ok: false, error: 'Folders can’t be added yet: add the files inside.' }
        if (st.size > 200 * 1024 * 1024) return { name: path.basename(p), ok: false, error: 'Over 200 MB' }
        const id = this.library.addFile(path.basename(p), fs.readFileSync(p), { source: 'computer', folder })
        return { name: path.basename(p), ok: true, kind: 'file' as const, id }
      } catch (err) {
        return { name: path.basename(p), ok: false, error: (err as Error).message }
      }
    })
  }

  /** Open a brought-in file with its usual app, after Prism's safety check for anything that can run code. */
  async openExternal(id: string): Promise<string | null> {
    const f = this.library.filePath(id)
    if (!f || !fs.existsSync(f.path)) return 'The file is missing.'
    if (/\.(exe|msi|bat|cmd|ps1|vbs|js|jar|scr|com|lnk|hta|docm|xlsm|pptm)$/i.test(f.name)) {
      const r = await this.check(f.path)
      if (r.verdict === 'danger') return `Prism found this file dangerous (${r.findings.find((x) => x.level === 'bad')?.text ?? 'see the file check'}), so it won’t open it.`
    }
    const err = await shell.openPath(f.path)
    return err || null
  }

  show(id: string): void {
    const f = this.library.filePath(id)
    if (f) shell.showItemInFolder(f.path)
  }

  /** Save a copy somewhere else (the Downloads folder by default is the caller's choice). */
  copyTo(id: string, dest: string): void {
    const f = this.library.filePath(id)
    if (!f) throw new Error('The file is missing.')
    fs.copyFileSync(f.path, dest)
  }
}
