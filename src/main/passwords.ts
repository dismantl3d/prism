import { createHash, randomInt, randomUUID } from 'node:crypto'
import { safeStorage } from 'electron'
import fs from 'node:fs'
import type { AddressEntry, LoginInfo, PasswordHealth } from '@shared/types'

interface Login {
  id: string
  origin: string
  username: string
  password: string
  created: number
  lastUsed?: number
}

interface Vault {
  logins: Login[]
  never: string[]
  addresses: AddressEntry[]
}

/**
 * Saved passwords and addresses, encrypted with Windows' DPAPI (safeStorage) in Prism's app data.
 * Passwords never go to Claude, to Claude's browser, to modules or to the external MCP server;
 * the shell only gets them when the user asks to see or copy one, and pages only get the login
 * saved for their own site, when the user picks it.
 */
export class PasswordVault {
  private vault: Vault = { logins: [], never: [], addresses: [] }
  private loaded = false

  constructor(private file: string) {}

  get available(): boolean {
    return safeStorage.isEncryptionAvailable()
  }

  private load(): Vault {
    if (this.loaded) return this.vault
    this.loaded = true
    try {
      if (fs.existsSync(this.file) && this.available) {
        this.vault = { logins: [], never: [], addresses: [], ...JSON.parse(safeStorage.decryptString(fs.readFileSync(this.file))) }
      }
    } catch {
      // Unreadable (for example copied from another PC): start empty rather than fail.
      this.vault = { logins: [], never: [], addresses: [] }
    }
    return this.vault
  }

  private save(): void {
    if (!this.available) throw new Error("Windows can't encrypt passwords on this account, so Prism won't store them.")
    fs.writeFileSync(this.file, safeStorage.encryptString(JSON.stringify(this.vault)))
  }

  list(): LoginInfo[] {
    return this.load()
      .logins.map(({ password: _p, ...info }) => info)
      .sort((a, b) => a.origin.localeCompare(b.origin))
  }

  reveal(id: string): string | undefined {
    return this.load().logins.find((l) => l.id === id)?.password
  }

  forOrigin(origin: string): { id: string; username: string }[] {
    return this.load()
      .logins.filter((l) => l.origin === origin)
      .sort((a, b) => (b.lastUsed ?? b.created) - (a.lastUsed ?? a.created))
      .map((l) => ({ id: l.id, username: l.username }))
  }

  /** The login to fill, only when it belongs to the asking page's own site. */
  loginFor(id: string, origin: string): { username: string; password: string } | undefined {
    const l = this.load().logins.find((x) => x.id === id && x.origin === origin)
    if (!l) return undefined
    l.lastUsed = Date.now()
    this.save()
    return { username: l.username, password: l.password }
  }

  /** What to offer after a sign-in form is sent: nothing, save, or update. */
  check(origin: string, username: string, password: string): 'skip' | 'save' | 'update' {
    const v = this.load()
    if (v.never.includes(origin)) return 'skip'
    const same = v.logins.find((l) => l.origin === origin && l.username === username)
    if (!same) return 'save'
    return same.password === password ? 'skip' : 'update'
  }

  upsert(origin: string, username: string, password: string): void {
    const v = this.load()
    const same = v.logins.find((l) => l.origin === origin && l.username === username)
    if (same) same.password = password
    else v.logins.push({ id: randomUUID(), origin, username, password, created: Date.now() })
    this.save()
  }

  update(id: string, patch: { username?: string; password?: string }): void {
    const l = this.load().logins.find((x) => x.id === id)
    if (!l) return
    if (patch.username !== undefined) l.username = patch.username
    if (patch.password) l.password = patch.password
    this.save()
  }

  remove(id: string): void {
    this.vault = { ...this.load(), logins: this.load().logins.filter((l) => l.id !== id) }
    this.save()
  }

  never(origin: string): void {
    const v = this.load()
    if (!v.never.includes(origin)) v.never.push(origin)
    this.save()
  }

  neverList(): string[] {
    return [...this.load().never]
  }

  allowAgain(origin: string): void {
    const v = this.load()
    v.never = v.never.filter((o) => o !== origin)
    this.save()
  }

  /** A strong random password: 20 characters from letters, digits and symbols, easy to type. */
  static generate(): string {
    const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '-_.!@#$%']
    const all = sets.join('')
    const chars = sets.map((s) => s[randomInt(s.length)])
    while (chars.length < 20) chars.push(all[randomInt(all.length)])
    for (let i = chars.length - 1; i > 0; i--) {
      const j = randomInt(i + 1)
      ;[chars[i], chars[j]] = [chars[j], chars[i]]
    }
    return chars.join('')
  }

  /** Weak and reused passwords, checked on this computer. */
  health(): PasswordHealth {
    const logins = this.load().logins
    const weak = logins
      .filter((l) => l.password.length < 10 || /^(password|qwerty|letmein|welcome|admin|123456)/i.test(l.password) || !/[^a-z]/i.test(l.password) || !/[a-z]/i.test(l.password))
      .map((l) => l.id)
    const groups = new Map<string, string[]>()
    for (const l of logins) groups.set(l.password, [...(groups.get(l.password) ?? []), l.id])
    return { weak, reused: [...groups.values()].filter((g) => g.length > 1) }
  }

  /**
   * Which saved passwords appear in known data breaches (Have I Been Pwned). Only the first five
   * characters of each password's SHA-1 hash leave this computer; the password itself never does.
   */
  async leaked(): Promise<string[]> {
    const out: string[] = []
    for (const l of this.load().logins) {
      const hash = createHash('sha1').update(l.password).digest('hex').toUpperCase()
      const res = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, { headers: { 'Add-Padding': 'true' } })
      if (!res.ok) throw new Error(`The leak check service returned ${res.status}`)
      const body = await res.text()
      if (body.split('\n').some((line) => line.startsWith(hash.slice(5)) && !line.endsWith(':0'))) out.push(l.id)
    }
    return out
  }

  addresses(): AddressEntry[] {
    return this.load().addresses
  }

  saveAddress(a: AddressEntry): AddressEntry {
    const v = this.load()
    const entry = { ...a, id: a.id || randomUUID() }
    const i = v.addresses.findIndex((x) => x.id === entry.id)
    if (i >= 0) v.addresses[i] = entry
    else v.addresses.push(entry)
    this.save()
    return entry
  }

  removeAddress(id: string): void {
    const v = this.load()
    v.addresses = v.addresses.filter((a) => a.id !== id)
    this.save()
  }
}
