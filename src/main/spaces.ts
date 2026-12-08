import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import { session } from 'electron'
import type { Space } from '@shared/types'

const COLORS = ['#1a73e8', '#188038', '#a142f4', '#e37400', '#d93025', '#007b83']

/**
 * Virtual browsers: separate browsers inside Prism, each with its own cookies, sign-ins, storage
 * and cache. Use one for work and one for personal, or a throwaway one that forgets everything
 * when its last tab closes.
 */
export class Spaces {
  private list: Space[] = []

  constructor(private file: string) {
    try {
      this.list = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      this.list = []
    }
  }

  all(): Space[] {
    return this.list
  }

  get(id: string): Space | undefined {
    return this.list.find((s) => s.id === id)
  }

  /** The browser profile behind a virtual browser. Throwaway ones live in memory only. */
  partition(id?: string): string {
    const s = id ? this.get(id) : undefined
    if (!s) return 'persist:prism'
    return s.ephemeral ? `space-tmp-${s.id}` : `persist:space-${s.id}`
  }

  create(name: string, ephemeral: boolean): Space {
    const s: Space = { id: randomBytes(4).toString('hex'), name: name || (ephemeral ? 'Throwaway' : 'Virtual browser'), color: COLORS[this.list.length % COLORS.length], ephemeral }
    this.list.push(s)
    this.save()
    return s
  }

  update(id: string, patch: Partial<Omit<Space, 'id'>>): void {
    const s = this.get(id)
    if (s) Object.assign(s, patch)
    this.save()
  }

  async remove(id: string): Promise<void> {
    const part = this.partition(id)
    this.list = this.list.filter((s) => s.id !== id)
    this.save()
    await session.fromPartition(part).clearStorageData().catch(() => {})
  }

  /** A throwaway browser's last tab closed: forget everything it stored. */
  async forget(id: string): Promise<void> {
    const s = this.get(id)
    if (s?.ephemeral) await session.fromPartition(this.partition(id)).clearStorageData().catch(() => {})
  }

  private save(): void {
    fs.writeFileSync(this.file, JSON.stringify(this.list))
  }
}
