import { Notification, shell } from 'electron'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import type { AlertEvent } from '@shared/types'

/**
 * Alerts from price trackers, workflows and security checks: shown in Prism, as a Windows
 * notification, and on the user's phone through ntfy (a free push app: subscribe to the topic
 * in Settings). Nothing is sent to a phone unless a topic is set.
 */
export class Notifier extends EventEmitter {
  private list: AlertEvent[] = []

  constructor(
    private file: string,
    private opts: () => { desktop: boolean; ntfyTopic: string }
  ) {
    super()
    try {
      this.list = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      this.list = []
    }
  }

  recent(): AlertEvent[] {
    return this.list
  }

  clear(): void {
    this.list = []
    fs.writeFileSync(this.file, '[]')
  }

  async send(a: Omit<AlertEvent, 'time'>): Promise<void> {
    const alert: AlertEvent = { ...a, time: Date.now() }
    this.list = [alert, ...this.list].slice(0, 100)
    fs.writeFileSync(this.file, JSON.stringify(this.list))
    this.emit('alert', alert)
    const o = this.opts()
    if (o.desktop && Notification.isSupported()) {
      const n = new Notification({ title: a.title, body: a.body, silent: false })
      if (a.url) n.on('click', () => this.emit('open', a.url))
      n.show()
    }
    if (o.ntfyTopic.trim()) await this.phone(a, o.ntfyTopic.trim()).catch((err) => console.error('[notify] phone:', (err as Error).message))
  }

  /** ntfy.sh: plain HTTPS POST to a topic; the ntfy app on the phone shows it. */
  async phone(a: { title: string; body: string; url?: string }, topic: string): Promise<void> {
    const headers: Record<string, string> = { Title: a.title.replace(/[^\x20-\x7e]/g, ''), Tags: 'prism' }
    if (a.url) headers.Click = a.url
    const res = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, { method: 'POST', body: a.body, headers })
    if (!res.ok) throw new Error(`ntfy returned ${res.status}`)
  }

  /** For the "Send a test" button in Settings. */
  test(topic: string): Promise<void> {
    if (!topic.trim()) return Promise.reject(new Error('Add a topic first.'))
    return this.phone({ title: 'Prism is connected', body: 'Price drops and workflow alerts will show up here.' }, topic.trim())
  }

  openUrl(url: string): void {
    void shell.openExternal(url)
  }
}
