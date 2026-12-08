import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Attachment } from '@shared/types'

const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp'
}
const MAX_INLINE_TEXT = 60_000
const MAX_TOTAL_INLINE = 160_000
const MAX_IMAGE = 5 * 1024 * 1024
const MAX_PDF = 20 * 1024 * 1024
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'out', 'build', '.next', '__pycache__', '.venv', 'venv', 'target'])

interface Entry extends Attachment {
  path?: string
  dataUrl?: string
}

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
  | { type: 'document'; source: { type: 'base64'; media_type: 'application/pdf'; data: string } }

/**
 * Files, folders and screenshots the user attached in the dock. Claude gets small text files
 * inline, images and PDFs as content, and folders as a file list it can read from with
 * read_attachment. Nothing outside what the user attached is readable.
 */
export class Attachments {
  private entries = new Map<string, Entry>()

  addPaths(paths: string[]): Attachment[] {
    const out: Attachment[] = []
    for (const p of paths) {
      let st: fs.Stats
      try {
        st = fs.statSync(p)
      } catch {
        continue
      }
      const ext = path.extname(p).toLowerCase()
      const e: Entry = {
        id: randomUUID(),
        name: path.basename(p),
        path: p,
        kind: st.isDirectory() ? 'folder' : IMAGE_TYPES[ext] ? 'image' : ext === '.pdf' ? 'pdf' : 'file',
        size: st.isDirectory() ? undefined : st.size
      }
      if (e.kind === 'folder') e.files = walk(p, 2000).length
      if (e.kind === 'image' && st.size <= MAX_IMAGE) {
        e.thumb = `data:${IMAGE_TYPES[ext]};base64,${fs.readFileSync(p).toString('base64')}`
      }
      this.entries.set(e.id, e)
      out.push(publicInfo(e))
    }
    return out
  }

  addImage(dataUrl: string, name: string): Attachment {
    const e: Entry = { id: randomUUID(), name, kind: 'image', dataUrl, thumb: dataUrl, size: Math.round((dataUrl.length * 3) / 4) }
    this.entries.set(e.id, e)
    return publicInfo(e)
  }

  forget(id: string): void {
    this.entries.delete(id)
  }

  /** Content blocks for a dock message that carries these attachments. */
  blocks(ids: string[]): ContentBlock[] {
    const blocks: ContentBlock[] = []
    let inlined = 0
    for (const id of ids) {
      const e = this.entries.get(id)
      if (!e) continue
      if (e.kind === 'image') {
        const data = e.dataUrl ?? (e.path ? `data:${IMAGE_TYPES[path.extname(e.path).toLowerCase()]};base64,${fs.readFileSync(e.path).toString('base64')}` : '')
        const m = /^data:([^;]+);base64,(.*)$/.exec(data)
        if (m && m[2].length * 0.75 <= MAX_IMAGE) {
          blocks.push({ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } })
          blocks.push({ type: 'text', text: `[Attached image: ${e.name}]` })
        } else blocks.push({ type: 'text', text: `[Attached image ${e.name} is too large to send]` })
      } else if (e.kind === 'pdf' && e.path) {
        if ((e.size ?? 0) <= MAX_PDF) {
          blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: fs.readFileSync(e.path).toString('base64') } })
          blocks.push({ type: 'text', text: `[Attached PDF: ${e.name}]` })
        } else blocks.push({ type: 'text', text: `[Attached PDF ${e.name} is over 20 MB; ask the user for a smaller one]` })
      } else if (e.kind === 'file' && e.path) {
        const body = readText(e.path, MAX_INLINE_TEXT)
        if (body !== null && inlined + body.length <= MAX_TOTAL_INLINE) {
          inlined += body.length
          blocks.push({ type: 'text', text: `<attachment name="${e.name}">\n${body}\n</attachment>` })
        } else {
          blocks.push({
            type: 'text',
            text: `[Attached file ${e.name} (${e.size} bytes)${body === null ? ', not a text file' : ''}. Read it with read_attachment path "${e.path}".]`
          })
        }
      } else if (e.kind === 'folder' && e.path) {
        const files = walk(e.path, 400)
        blocks.push({
          type: 'text',
          text:
            `<attachment name="${e.name}" kind="folder" path="${e.path}">\n` +
            files.map((f) => `${path.relative(e.path!, f.path).replace(/\\/g, '/')} (${f.size} B)`).join('\n') +
            (files.length >= 400 ? '\n[...more files not listed]' : '') +
            `\n</attachment>\nRead files from this folder with read_attachment (pass the full path).`
        })
      }
    }
    return blocks
  }

  /** read_attachment: only files the user attached, or files inside a folder they attached. */
  read(p: string, maxChars = 40_000): string {
    const full = path.resolve(p)
    const allowed = [...this.entries.values()].some((e) => {
      if (!e.path) return false
      const root = path.resolve(e.path)
      return e.kind === 'folder' ? full.startsWith(root + path.sep) : full === root
    })
    if (!allowed) throw new Error('That file is not one the user attached. Only attached files and folders can be read.')
    const st = fs.statSync(full)
    if (st.isDirectory()) {
      return walk(full, 300)
        .map((f) => `${path.relative(full, f.path).replace(/\\/g, '/')} (${f.size} B)`)
        .join('\n')
    }
    const body = readText(full, maxChars)
    if (body === null) return `${path.basename(full)} is a binary file (${st.size} bytes); it can't be read as text.`
    return body + (st.size > maxChars ? `\n[...truncated at ${maxChars} characters]` : '')
  }
}

function publicInfo(e: Entry): Attachment {
  return { id: e.id, name: e.name, kind: e.kind, size: e.size, thumb: e.thumb, files: e.files }
}

function readText(file: string, max: number): string | null {
  const fd = fs.openSync(file, 'r')
  try {
    const buf = Buffer.alloc(Math.min(max * 2, fs.fstatSync(fd).size))
    fs.readSync(fd, buf, 0, buf.length, 0)
    if (buf.subarray(0, 8000).includes(0)) return null
    return buf.toString('utf8').slice(0, max)
  } finally {
    fs.closeSync(fd)
  }
}

function walk(root: string, limit: number): { path: string; size: number }[] {
  const out: { path: string; size: number }[] = []
  const stack = [root]
  while (stack.length && out.length < limit) {
    const dir = stack.pop()!
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const ent of entries) {
      if (out.length >= limit) break
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) {
        if (!SKIP_DIRS.has(ent.name) && !ent.name.startsWith('.')) stack.push(full)
      } else if (ent.isFile()) {
        try {
          out.push({ path: full, size: fs.statSync(full).size })
        } catch {
          /* unreadable */
        }
      }
    }
  }
  return out
}
