import { safeStorage } from 'electron'
import fs from 'node:fs'

/**
 * Small secrets the user pastes into Settings (VirusTotal and Brave Search API keys), encrypted
 * with Electron's safeStorage (Windows DPAPI: only this Windows user can read them) in app data.
 * settings.json, which the renderer, sync and the user's own folder can see, keeps an empty value.
 */
export class Secrets {
  private cache?: Record<string, string>

  constructor(private file: string) {}

  private load(): Record<string, string> {
    if (this.cache) return this.cache
    try {
      this.cache = fs.existsSync(this.file) && safeStorage.isEncryptionAvailable() ? (JSON.parse(safeStorage.decryptString(fs.readFileSync(this.file))) as Record<string, string>) : {}
    } catch {
      this.cache = {}
    }
    return this.cache
  }

  get(name: string): string {
    return this.load()[name] ?? ''
  }

  has(name: string): boolean {
    return Boolean(this.get(name))
  }

  /** Saves a secret; an empty value removes it. Throws when the computer can't encrypt. */
  set(name: string, value: string): void {
    const next = { ...this.load() }
    if (value) next[name] = value
    else delete next[name]
    if (!safeStorage.isEncryptionAvailable()) throw new Error("Windows can't encrypt the key right now, so Prism didn't save it.")
    fs.writeFileSync(this.file, safeStorage.encryptString(JSON.stringify(next)), { mode: 0o600 })
    this.cache = next
  }
}
