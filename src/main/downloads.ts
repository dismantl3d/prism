import { app, shell, type Session } from 'electron'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import type { DownloadItem, FileReport } from '@shared/types'

/**
 * Prism's download manager: saves to the Downloads folder, shows progress, and checks each
 * finished file (Defender, signature, real type…) before you open it.
 */
export class Downloads extends EventEmitter {
  private items: DownloadItem[] = []
  private live = new Map<string, Electron.DownloadItem>()
  private watched = new WeakSet<Session>()
  private saveTimer?: NodeJS.Timeout

  constructor(
    private file: string,
    private check: (file: string) => Promise<FileReport>,
    private shouldCheck: () => boolean
  ) {
    super()
    try {
      this.items = (JSON.parse(fs.readFileSync(file, 'utf8')) as DownloadItem[]).map((d) =>
        d.state === 'progressing' ? { ...d, state: 'interrupted' } : d
      )
    } catch {
      this.items = []
    }
  }

  watch(ses: Session): void {
    if (this.watched.has(ses)) return
    this.watched.add(ses)
    ses.on('will-download', (_e, item) => {
      const id = randomUUID()
      const dir = app.getPath('downloads')
      let name = item.getFilename() || 'download'
      const ext = path.extname(name)
      const base = path.basename(name, ext)
      for (let n = 1; fs.existsSync(path.join(dir, name)); n++) name = `${base} (${n})${ext}`
      const target = path.join(dir, name)
      item.setSavePath(target)
      const d: DownloadItem = { id, url: item.getURL(), name, path: target, received: 0, total: item.getTotalBytes(), state: 'progressing', started: Date.now() }
      this.items.unshift(d)
      this.live.set(id, item)
      this.changed(true)
      item.on('updated', (_ev, state) => {
        d.received = item.getReceivedBytes()
        d.total = item.getTotalBytes()
        d.state = state === 'interrupted' ? 'interrupted' : 'progressing'
        this.changed()
      })
      item.once('done', async (_ev, state) => {
        this.live.delete(id)
        d.state = state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted'
        d.received = item.getReceivedBytes()
        this.changed(true)
        if (d.state === 'completed' && this.shouldCheck()) {
          d.checking = true
          this.changed(true)
          try {
            d.report = await this.check(target)
            if (d.report.verdict === 'danger') this.emit('danger', d)
          } catch {
            /* the file was moved or deleted before the check */
          }
          d.checking = false
          this.changed(true)
        }
      })
    })
  }

  list(): DownloadItem[] {
    return this.items
  }

  cancel(id: string): void {
    this.live.get(id)?.cancel()
  }

  open(id: string): string | void {
    const d = this.items.find((x) => x.id === id)
    if (!d || !fs.existsSync(d.path)) return 'The file was moved or deleted.'
    if (d.report?.verdict === 'danger') return 'Prism found this file dangerous, so it won’t open it.'
    void shell.openPath(d.path)
  }

  show(id: string): void {
    const d = this.items.find((x) => x.id === id)
    if (d && fs.existsSync(d.path)) shell.showItemInFolder(d.path)
  }

  remove(id: string, deleteFile: boolean): void {
    const d = this.items.find((x) => x.id === id)
    if (!d) return
    if (deleteFile && fs.existsSync(d.path)) void shell.trashItem(d.path)
    this.items = this.items.filter((x) => x !== d)
    this.changed(true)
  }

  clear(): void {
    this.items = this.items.filter((d) => d.state === 'progressing')
    this.changed(true)
  }

  private changed(persist = false): void {
    this.emit('change', this.items)
    if (!persist) return
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => fs.writeFileSync(this.file, JSON.stringify(this.items.slice(0, 200))), 500)
  }
}
