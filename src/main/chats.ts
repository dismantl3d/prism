import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { ChatInfo, ChatMode } from '@shared/types'

interface ChatIndexEntry extends ChatInfo {
  /** The Agent SDK session to resume for this chat. */
  sessionId?: string
}

/**
 * The dock's chats. Each chat is its own Claude session (resumed when you switch back) plus the
 * messages Prism shows for it.
 */
export class ChatStore {
  private index: ChatIndexEntry[] = []

  constructor(private dir: string) {
    fs.mkdirSync(dir, { recursive: true })
    try {
      this.index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'))
    } catch {
      this.index = []
    }
  }

  list(): ChatInfo[] {
    return [...this.index]
      .sort((a, b) => b.updated - a.updated)
      .map(({ sessionId: _s, ...info }) => info)
  }

  get(id: string): ChatIndexEntry | undefined {
    return this.index.find((c) => c.id === id)
  }

  create(mode: ChatMode = 'chat', folder?: string): ChatIndexEntry {
    const chat: ChatIndexEntry = { id: randomUUID(), title: mode === 'learn' ? 'New lesson' : 'New chat', mode, updated: Date.now(), ...(folder ? { folder: folder.slice(0, 40) } : {}) }
    this.index.push(chat)
    this.saveIndex()
    return chat
  }

  update(id: string, patch: Partial<ChatIndexEntry>): void {
    const chat = this.get(id)
    if (!chat) return
    Object.assign(chat, patch, { updated: patch.updated ?? Date.now() })
    this.saveIndex()
  }

  messages(id: string): unknown[] {
    try {
      return JSON.parse(fs.readFileSync(this.file(id), 'utf8'))
    } catch {
      return []
    }
  }

  saveMessages(id: string, messages: unknown[]): void {
    if (!this.get(id)) return
    fs.writeFileSync(this.file(id), JSON.stringify(messages))
  }

  remove(id: string): void {
    this.index = this.index.filter((c) => c.id !== id)
    fs.rmSync(this.file(id), { force: true })
    this.saveIndex()
  }

  private file(id: string): string {
    if (!/^[\w-]+$/.test(id)) throw new Error('Bad chat id')
    return path.join(this.dir, `${id}.json`)
  }

  private saveIndex(): void {
    fs.writeFileSync(path.join(this.dir, 'index.json'), JSON.stringify(this.index))
  }
}
