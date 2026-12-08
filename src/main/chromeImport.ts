import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ChromeProfile } from '@shared/types'

const root = (): string => path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'), 'Google', 'Chrome', 'User Data')

/**
 * Moving from Chrome. Bookmarks and history are read straight from the Chrome profile on this
 * computer (only when the user asks). Passwords are not decrypted from Chrome's store; the user
 * exports them from Chrome as a CSV file and Prism imports that.
 */
export function chromeProfiles(): ChromeProfile[] {
  try {
    const state = JSON.parse(fs.readFileSync(path.join(root(), 'Local State'), 'utf8')) as {
      profile?: { info_cache?: Record<string, { name?: string; user_name?: string; gaia_name?: string }> }
    }
    return Object.entries(state.profile?.info_cache ?? {})
      .filter(([dir]) => fs.existsSync(path.join(root(), dir)))
      .map(([dir, p]) => {
        // Some Chrome versions store the avatar inline in these fields; keep only plain text.
        const plain = (v?: string): string | undefined => v?.split(/data:|https?:\/\//)[0].replace(/\s+/g, ' ').trim().slice(0, 60) || undefined
        return { dir, name: plain(p.name) || dir, email: plain(p.user_name), person: plain(p.gaia_name) }
      })
      .sort((a, b) => (a.dir === 'Default' ? -1 : b.dir === 'Default' ? 1 : a.name.localeCompare(b.name)))
  } catch {
    return []
  }
}

const safeDir = (dir: string): string => {
  if (!/^(Default|Profile \d+|Guest Profile)$/.test(dir)) throw new Error('Unknown Chrome profile')
  return path.join(root(), dir)
}

interface ChromeNode {
  type: 'url' | 'folder'
  name: string
  url?: string
  children?: ChromeNode[]
}

/** Bookmarks from Chrome's bar first, then its other folders. Folders are flattened. */
export function chromeBookmarks(dir: string, limit = 300): { title: string; url: string }[] {
  const data = JSON.parse(fs.readFileSync(path.join(safeDir(dir), 'Bookmarks'), 'utf8')) as {
    roots: Record<string, ChromeNode>
  }
  const out: { title: string; url: string }[] = []
  const walk = (n: ChromeNode): void => {
    if (out.length >= limit) return
    if (n.type === 'url' && n.url && /^https?:/.test(n.url)) out.push({ title: n.name || n.url, url: n.url })
    for (const c of n.children ?? []) walk(c)
  }
  for (const key of ['bookmark_bar', 'other', 'synced']) if (data.roots[key]) walk(data.roots[key])
  return out
}

/** Recent history. Chrome keeps the file locked while it runs, so a copy is read. */
export function chromeHistory(dir: string, limit = 5000): { url: string; title: string; time: number }[] {
  const src = path.join(safeDir(dir), 'History')
  const copy = path.join(os.tmpdir(), `prism-chrome-history-${Date.now()}.db`)
  fs.copyFileSync(src, copy)
  try {
    const require = createRequire(import.meta.url)
    const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite')
    const db = new DatabaseSync(copy, { readOnly: true })
    const rows = db
      .prepare('SELECT url, title, last_visit_time AS t FROM urls WHERE hidden = 0 ORDER BY last_visit_time DESC LIMIT ?')
      .all(limit) as { url: string; title: string; t: number | bigint }[]
    db.close()
    // Chrome counts microseconds since 1601-01-01.
    return rows
      .filter((r) => /^https?:/.test(r.url))
      .map((r) => ({ url: r.url, title: r.title || r.url, time: Math.round(Number(r.t) / 1000 - 11644473600000) }))
      .reverse()
  } finally {
    fs.rmSync(copy, { force: true })
  }
}

/** Chrome's "Export passwords" CSV: name,url,username,password[,note]. */
export function parsePasswordCsv(text: string): { origin: string; username: string; password: string }[] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell || row.length) rows.push([...row, cell])
  const head = (rows.shift() ?? []).map((h) => h.trim().toLowerCase())
  const iu = head.indexOf('url')
  const in_ = head.indexOf('username')
  const ip = head.indexOf('password')
  if (iu < 0 || ip < 0) throw new Error("This doesn't look like a password file exported from Chrome.")
  const out: { origin: string; username: string; password: string }[] = []
  for (const r of rows) {
    try {
      const origin = new URL(r[iu]).origin
      if (/^https?:/.test(origin) && r[ip]) out.push({ origin, username: in_ >= 0 ? r[in_] : '', password: r[ip] })
    } catch {
      /* rows for apps (android://…) and blank lines are skipped */
    }
  }
  return out
}
