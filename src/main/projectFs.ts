import { shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { unzipSync, zipSync, type Zippable } from 'fflate'
import type { ProjectEntry, ProjectFile } from '@shared/types'
import { mimeFor } from './library'

/** Folders that are generated or huge: listed, but never walked unless opened. */
export const HEAVY = new Set(['node_modules', '.git', '__pycache__', '.venv', 'venv', 'target', 'bin', 'obj', 'dist', 'build', '.runnit', '.next', '.gradle', '.idea', '.vs'])
/** Largest file the editor opens as text. */
const MAX_TEXT = 2 * 1024 * 1024
/** Extensions that are text even though they may look odd. Anything else is sniffed. */
const TEXTY = /\.(txt|md|markdown|json|jsonc|ya?ml|toml|ini|cfg|conf|env|csv|tsv|xml|svg|html?|css|scss|sass|less|[cm]?[jt]sx?|py|pyw|rb|php|java|kt|kts|scala|groovy|go|rs|c|h|cc|cpp|cxx|hpp|hh|cs|fs|fsx|vb|swift|dart|r|jl|hs|lhs|ml|mli|ex|exs|erl|clj|cljs|edn|lua|pl|pm|sh|bash|zsh|ps1|psm1|bat|cmd|sql|zig|nim|d|f90|f95|f|pas|pp|asm|s|v|sv|vhd|tex|bib|gitignore|dockerfile|makefile|gradle|properties|lock|log|rst|adoc|vue|svelte|astro|graphql|gql|proto|tf|hcl|cmake|mk)$/i

/** A path inside the project, or an error. Blocks "..", absolute paths and drive letters. */
export function inside(root: string, rel: string): string {
  const clean = String(rel ?? '').replace(/\\/g, '/').replace(/^\/+/, '')
  const abs = path.resolve(root, clean)
  const r = path.relative(root, abs)
  if (r.startsWith('..') || path.isAbsolute(r)) throw new Error('That path is outside the project.')
  return abs
}

const relOf = (root: string, abs: string): string => path.relative(root, abs).split(path.sep).join('/')

export function list(root: string, rel = ''): ProjectEntry[] {
  const dir = inside(root, rel)
  if (!fs.existsSync(dir)) return []
  const out: ProjectEntry[] = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    // Prism's own files: the project settings and Runnit's build folder.
    if (!rel && (e.name === 'project.json' || e.name === '.runnit')) continue
    const abs = path.join(dir, e.name)
    let size = 0
    let modified = 0
    try {
      const st = fs.statSync(abs)
      size = st.size
      modified = st.mtimeMs
    } catch {
      continue
    }
    out.push({ name: e.name, path: relOf(root, abs), dir: e.isDirectory(), size: e.isDirectory() ? 0 : size, modified, heavy: e.isDirectory() && HEAVY.has(e.name) })
  }
  return out.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a.dir ? -1 : 1))
}

/** Every file path, for search and Claude (heavy folders skipped). */
export function walk(root: string, limit = 5000): string[] {
  const out: string[] = []
  const go = (rel: string): void => {
    for (const e of list(root, rel)) {
      if (out.length >= limit) return
      if (e.dir) {
        if (!e.heavy) go(e.path)
      } else out.push(e.path)
    }
  }
  go('')
  return out
}

function looksBinary(buf: Buffer): boolean {
  const n = Math.min(buf.length, 8000)
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true
  return false
}

export function read(root: string, rel: string): ProjectFile {
  const abs = inside(root, rel)
  const st = fs.statSync(abs)
  const mime = mimeFor(abs)
  if (st.isDirectory()) throw new Error('That is a folder.')
  if (st.size > MAX_TEXT && !TEXTY.test(abs)) return { path: rel, kind: 'binary', size: st.size, mime }
  if (st.size > MAX_TEXT) return { path: rel, kind: 'binary', size: st.size, mime, note: 'Too large to edit here (over 2 MB).' }
  const buf = fs.readFileSync(abs)
  if (/^(image|video|audio)\//.test(mime) && !/svg/.test(mime)) return { path: rel, kind: 'binary', size: st.size, mime }
  if (mime === 'application/pdf' || (!TEXTY.test(abs) && looksBinary(buf))) return { path: rel, kind: 'binary', size: st.size, mime }
  return { path: rel, kind: 'text', text: buf.toString('utf8'), size: st.size, mime }
}

export function write(root: string, rel: string, text: string): void {
  const abs = inside(root, rel)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, text)
}

export function mkdir(root: string, rel: string): void {
  fs.mkdirSync(inside(root, rel), { recursive: true })
}

export function rename(root: string, from: string, to: string): void {
  const a = inside(root, from)
  const b = inside(root, to)
  if (fs.existsSync(b)) throw new Error(`${to} already exists.`)
  fs.mkdirSync(path.dirname(b), { recursive: true })
  fs.renameSync(a, b)
}

/** Moves to the Recycle Bin, so a mistake can be undone there. */
export async function remove(root: string, rel: string): Promise<void> {
  const abs = inside(root, rel)
  if (abs === path.resolve(root)) throw new Error("Can't delete the whole project here.")
  await shell.trashItem(abs).catch(() => fs.rmSync(abs, { recursive: true, force: true }))
}

/** Copies files and folders from the computer into the project (a name that exists gets " (2)"). */
export function importPaths(root: string, destRel: string, sources: string[]): string[] {
  const dest = inside(root, destRel)
  fs.mkdirSync(dest, { recursive: true })
  const added: string[] = []
  for (const src of sources) {
    if (!fs.existsSync(src)) continue
    const base = path.basename(src)
    let target = path.join(dest, base)
    for (let i = 2; fs.existsSync(target); i++) {
      const ext = path.extname(base)
      target = path.join(dest, `${path.basename(base, ext)} (${i})${ext}`)
    }
    fs.cpSync(src, target, { recursive: true, errorOnExist: false })
    added.push(relOf(root, target))
  }
  return added
}

/** Bytes dropped in from the page (drag and drop of files without a path). */
export function importBytes(root: string, destRel: string, name: string, bytes: Uint8Array): string {
  const dest = inside(root, destRel)
  fs.mkdirSync(dest, { recursive: true })
  const clean = path.basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'file'
  let target = path.join(dest, clean)
  for (let i = 2; fs.existsSync(target); i++) {
    const ext = path.extname(clean)
    target = path.join(dest, `${path.basename(clean, ext)} (${i})${ext}`)
  }
  fs.writeFileSync(target, bytes)
  return relOf(root, target)
}

/** A folder (or the whole project) as a .zip. Heavy folders are left out unless they were picked. */
export function zip(root: string, rel = ''): Buffer {
  const base = inside(root, rel)
  const files: Zippable = {}
  let total = 0
  const add = (abs: string, name: string): void => {
    const st = fs.statSync(abs)
    if (st.isDirectory()) {
      for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
        if (e.isDirectory() && HEAVY.has(e.name) && abs !== base) continue
        add(path.join(abs, e.name), name ? `${name}/${e.name}` : e.name)
      }
      return
    }
    total += st.size
    if (total > 500 * 1024 * 1024) throw new Error('That is over 500 MB, too big to zip here.')
    files[name] = [fs.readFileSync(abs), { level: 6 }]
  }
  if (fs.statSync(base).isDirectory()) add(base, '')
  else files[path.basename(base)] = fs.readFileSync(base)
  return Buffer.from(zipSync(files))
}

/** Unpacks a .zip that's in the project into a folder next to it. */
export function unzip(root: string, rel: string): string {
  const abs = inside(root, rel)
  const out = abs.replace(/\.zip$/i, '')
  let target = out
  for (let i = 2; fs.existsSync(target); i++) target = `${out} (${i})`
  const entries = unzipSync(fs.readFileSync(abs))
  for (const [name, data] of Object.entries(entries)) {
    if (name.endsWith('/')) continue
    const dest = path.resolve(target, name)
    if (path.relative(target, dest).startsWith('..')) continue // zip-slip guard
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, data)
  }
  return relOf(root, target)
}

/** Plain-text search across the project's files (Claude's search tool). */
export function search(root: string, query: string, max = 80): { path: string; line: number; text: string }[] {
  const q = query.toLowerCase()
  const hits: { path: string; line: number; text: string }[] = []
  for (const rel of walk(root)) {
    if (hits.length >= max) break
    const abs = path.join(root, rel)
    try {
      if (fs.statSync(abs).size > 1024 * 1024) continue
      const buf = fs.readFileSync(abs)
      if (looksBinary(buf)) continue
      const lines = buf.toString('utf8').split(/\r?\n/)
      lines.forEach((l, i) => {
        if (hits.length < max && l.toLowerCase().includes(q)) hits.push({ path: rel, line: i + 1, text: l.trim().slice(0, 200) })
      })
    } catch {
      // unreadable file: skip
    }
  }
  return hits
}
