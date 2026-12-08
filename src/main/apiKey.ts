import { safeStorage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

/**
 * The user's Anthropic API key, encrypted with the OS keychain (DPAPI on Windows) and stored
 * as .api-key in the Prism folder. It's handed to Claude Code as ANTHROPIC_API_KEY and is
 * never sent to the renderer; the UI only sees the last four characters.
 */
export class ApiKeyStore {
  private cached?: string | null

  constructor(private dir: string) {}

  private get file(): string {
    return path.join(this.dir, '.api-key')
  }

  get(): string | undefined {
    if (this.cached !== undefined) return this.cached ?? undefined
    this.cached = null
    try {
      if (fs.existsSync(this.file) && safeStorage.isEncryptionAvailable()) {
        this.cached = safeStorage.decryptString(fs.readFileSync(this.file)) || null
      }
    } catch {
      this.cached = null // unreadable (e.g. copied from another PC): treat as not set
    }
    return this.cached ?? undefined
  }

  set(key: string): void {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is not available on this computer.')
    fs.writeFileSync(this.file, safeStorage.encryptString(key), { mode: 0o600 })
    this.cached = key
  }

  clear(): void {
    fs.rmSync(this.file, { force: true })
    this.cached = null
  }

  /** e.g. "…a1B2", for display. */
  hint(): string | undefined {
    const key = this.get()
    return key ? `…${key.slice(-4)}` : undefined
  }
}

export function validateApiKey(key: string): string | null {
  if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key)) {
    return 'That doesn\'t look like an Anthropic API key. Keys start with "sk-ant-".'
  }
  return null
}
