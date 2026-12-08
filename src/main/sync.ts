import { safeStorage } from 'electron'
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { ConfigStore } from './config'
import type { GoogleOAuth } from './googleOAuth'
import type { PasswordVault } from './passwords'

const FILE = 'prism-sync.bin'
/** Folders in the Prism folder that sync whole (small text files only). */
const FOLDERS = ['workflows', 'flows', 'skills', 'widgets', 'presets']
const SETTINGS_SECRETS = ['google', 'shields', 'search2'] as const

interface Bundle {
  time: number
  device: string
  files: Record<string, string>
  passwords?: { origin: string; username: string; password: string }[]
}

/**
 * Sync between computers through the user's own Google Drive, in Prism's private app folder.
 * Everything is encrypted on this computer first (AES-256-GCM, key from a passphrase with
 * scrypt), so Google only ever stores an unreadable blob. The passphrase never leaves the device.
 */
export class Sync {
  constructor(
    private keyFile: string,
    private config: ConfigStore,
    private google: GoogleOAuth,
    private vault: PasswordVault
  ) {}

  get hasPassphrase(): boolean {
    return fs.existsSync(this.keyFile)
  }

  setPassphrase(p: string): void {
    if (p.length < 8) throw new Error('Use at least 8 characters.')
    fs.writeFileSync(this.keyFile, safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(p) : Buffer.from(p))
  }

  private passphrase(): string {
    if (!this.hasPassphrase) throw new Error('Set a sync passphrase first.')
    const raw = fs.readFileSync(this.keyFile)
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString()
  }

  private seal(data: Buffer): Buffer {
    const salt = randomBytes(16)
    const iv = randomBytes(12)
    const key = scryptSync(this.passphrase(), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
    const c = createCipheriv('aes-256-gcm', key, iv)
    const body = Buffer.concat([c.update(data), c.final()])
    return Buffer.concat([Buffer.from('PRS1'), salt, iv, c.getAuthTag(), body])
  }

  private open(blob: Buffer): Buffer {
    if (blob.subarray(0, 4).toString() !== 'PRS1') throw new Error('The synced data is not from Prism.')
    const salt = blob.subarray(4, 20)
    const iv = blob.subarray(20, 32)
    const tag = blob.subarray(32, 48)
    const key = scryptSync(this.passphrase(), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
    const d = createDecipheriv('aes-256-gcm', key, iv)
    d.setAuthTag(tag)
    try {
      return Buffer.concat([d.update(blob.subarray(48)), d.final()])
    } catch {
      throw new Error('Wrong passphrase: use the one you set on your other computer.')
    }
  }

  private collect(includePasswords: boolean): Bundle {
    const dir = this.config.dir
    const files: Record<string, string> = {}
    for (const f of ['layout.json', 'profile.json', 'bookmarks.json', 'theme.json']) {
      const p = path.join(dir, f)
      if (fs.existsSync(p)) files[f] = fs.readFileSync(p, 'utf8')
    }
    // Settings without this computer's keys and secrets.
    const settings = { ...this.config.settings } as Record<string, unknown>
    for (const k of SETTINGS_SECRETS) delete settings[k]
    delete settings.sync
    files['settings.json'] = JSON.stringify(settings)
    for (const folder of FOLDERS) {
      const walk = (rel: string): void => {
        const abs = path.join(dir, rel)
        if (!fs.existsSync(abs)) return
        for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
          if (e.name.startsWith('.')) continue
          const r = path.join(rel, e.name)
          if (e.isDirectory()) walk(r)
          else if (fs.statSync(path.join(dir, r)).size < 512 * 1024) files[r.replace(/\\/g, '/')] = fs.readFileSync(path.join(dir, r), 'utf8')
        }
      }
      walk(folder)
    }
    const bundle: Bundle = { time: Date.now(), device: process.env.COMPUTERNAME ?? 'this computer', files }
    if (includePasswords && this.vault.available) {
      bundle.passwords = this.vault.list().flatMap((l) => {
        const pw = this.vault.reveal(l.id)
        return pw ? [{ origin: l.origin, username: l.username, password: pw }] : []
      })
    }
    return bundle
  }

  private apply(b: Bundle): void {
    const dir = this.config.dir
    for (const [rel, text] of Object.entries(b.files)) {
      if (rel.includes('..') || path.isAbsolute(rel)) continue
      if (rel === 'settings.json') {
        this.config.updateSettings(JSON.parse(text))
        continue
      }
      const abs = path.join(dir, rel)
      fs.mkdirSync(path.dirname(abs), { recursive: true })
      fs.writeFileSync(abs, text)
    }
    for (const p of b.passwords ?? []) this.vault.upsert(p.origin, p.username, p.password)
    this.config.reload()
  }

  /** Pull what another computer synced if it is newer, then push this computer's state. */
  async now(): Promise<{ pulled: boolean; time: number }> {
    const { lastSync = 0, includePasswords } = this.config.settings.sync
    const remote = await this.google.appData(FILE)
    let pulled = false
    if (remote) {
      const b = JSON.parse(this.open(remote.data).toString('utf8')) as Bundle
      if (b.time > lastSync) {
        this.apply(b)
        pulled = true
      }
    }
    const blob = this.seal(Buffer.from(JSON.stringify(this.collect(includePasswords))))
    await this.google.writeAppData(FILE, blob, remote?.id)
    const time = Date.now()
    this.config.updateSettings({ sync: { ...this.config.settings.sync, lastSync: time } })
    return { pulled, time }
  }
}
