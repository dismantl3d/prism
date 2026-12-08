import { ImapFlow, type FetchMessageObject, type MailboxObject } from 'imapflow'
import { simpleParser } from 'mailparser'
import nodemailer from 'nodemailer'
import type { MailAddress, MailBody, MailMessage } from '@shared/types'
import { buildMime, formatAddress, type Box, type Change, type MailProvider, type Outgoing } from './provider'

export interface ImapSettings {
  name?: string
  address: string
  user: string
  pass: string
  imapHost: string
  imapPort: number
  smtpHost: string
  smtpPort: number
}

/** Settings for well-known providers (all need an app password, not the normal one). */
export const IMAP_PRESETS: Record<string, Omit<ImapSettings, 'address' | 'user' | 'pass' | 'name'> & { label: string; help: string }> = {
  outlook: { label: 'Outlook / Hotmail', imapHost: 'outlook.office365.com', imapPort: 993, smtpHost: 'smtp-mail.outlook.com', smtpPort: 587, help: 'https://support.microsoft.com/account-billing/how-to-get-and-use-app-passwords-5896ed9b-4263-e681-128a-a6f2979a7944' },
  yahoo: { label: 'Yahoo Mail', imapHost: 'imap.mail.yahoo.com', imapPort: 993, smtpHost: 'smtp.mail.yahoo.com', smtpPort: 465, help: 'https://help.yahoo.com/kb/SLN15241.html' },
  icloud: { label: 'iCloud Mail', imapHost: 'imap.mail.me.com', imapPort: 993, smtpHost: 'smtp.mail.me.com', smtpPort: 587, help: 'https://support.apple.com/102654' },
  gmail: { label: 'Gmail (app password)', imapHost: 'imap.gmail.com', imapPort: 993, smtpHost: 'smtp.gmail.com', smtpPort: 465, help: 'https://support.google.com/accounts/answer/185833' },
  other: { label: 'Other', imapHost: '', imapPort: 993, smtpHost: '', smtpPort: 587, help: '' }
}

const SPECIAL: Record<Box, string> = { inbox: '\\Inbox', sent: '\\Sent', spam: '\\Junk', trash: '\\Trash', starred: '\\Flagged' }

const addr = (list?: { name?: string; address?: string }[]): MailAddress[] => (list ?? []).map((a) => ({ name: a.name ?? '', email: (a.address ?? '').toLowerCase() }))

/** Any IMAP account: read with IMAP, send with SMTP. Ids are "<mailbox>|<uid>". */
export class ImapProvider implements MailProvider {
  readonly kind = 'imap' as const
  private client?: ImapFlow
  private connecting?: Promise<ImapFlow>
  private paths = new Map<Box, string>()

  constructor(private s: ImapSettings) {}

  private async imap(): Promise<ImapFlow> {
    if (this.client?.usable) return this.client
    this.connecting ??= (async () => {
      const c = new ImapFlow({ host: this.s.imapHost, port: this.s.imapPort, secure: this.s.imapPort === 993, auth: { user: this.s.user, pass: this.s.pass }, logger: false })
      c.on('error', () => (this.client = undefined))
      await c.connect()
      for (const m of await c.list()) {
        for (const [box, flag] of Object.entries(SPECIAL) as [Box, string][]) if (m.specialUse === flag) this.paths.set(box, m.path)
        if (!this.paths.has('archived' as Box) && (m.specialUse === '\\Archive' || /^archive$/i.test(m.name))) this.paths.set('archived' as Box, m.path)
      }
      this.paths.set('inbox', 'INBOX')
      this.client = c
      return c
    })().finally(() => (this.connecting = undefined))
    return this.connecting
  }

  async address(): Promise<{ address: string; name?: string }> {
    await this.imap()
    return { address: this.s.address, name: this.s.name }
  }

  private toMessage(path: string, box: MailMessage['box'], m: FetchMessageObject, snippet: string): MailMessage {
    const env = m.envelope
    const headers = m.headers?.toString('utf8') ?? ''
    return {
      id: `${path}|${m.uid}`,
      threadId: env?.messageId ?? `${path}|${m.uid}`,
      from: addr(env?.from)[0] ?? { name: '', email: '' },
      to: addr(env?.to),
      cc: addr(env?.cc),
      replyTo: addr(env?.replyTo)[0],
      subject: env?.subject ?? '(no subject)',
      snippet,
      date: (m.internalDate instanceof Date ? m.internalDate : new Date(m.internalDate ?? Date.now())).getTime(),
      unread: !m.flags?.has('\\Seen'),
      starred: Boolean(m.flags?.has('\\Flagged')),
      box,
      hasAttachments: /attachment/i.test(JSON.stringify(m.bodyStructure ?? {})),
      bulk: /^list-unsubscribe:/im.test(headers),
      messageId: env?.messageId,
      references: /^references:\s*(.+)$/im.exec(headers)?.[1]
    }
  }

  older(box: Box, _oldest: number, known: number, max: number): Promise<MailMessage[]> {
    return this.list(box, max, '', known)
  }

  async list(box: Box, max: number, query = '', skip = 0): Promise<MailMessage[]> {
    const c = await this.imap()
    const path = box === 'starred' ? 'INBOX' : this.paths.get(box)
    if (!path) return []
    const lock = await c.getMailboxLock(path)
    try {
      const mb = c.mailbox as MailboxObject
      let range: string | number[]
      if (query || box === 'starred') {
        const uids = (await c.search(query ? { or: [{ subject: query }, { from: query }, { body: query }] } : { flagged: true }, { uid: true })) || []
        range = uids.slice(-max)
        if (!range.length) return []
      } else {
        const last = mb.exists - skip
        if (last < 1) return []
        range = `${Math.max(1, last - max + 1)}:${skip ? last : '*'}`
      }
      const out: MailMessage[] = []
      for await (const m of c.fetch(range, { uid: true, envelope: true, flags: true, internalDate: true, bodyStructure: true, headers: ['list-unsubscribe', 'references'], source: { maxLength: 6000 } }, { uid: typeof range !== 'string' })) {
        let snippet = ''
        try {
          const parsed = await simpleParser(m.source ?? Buffer.alloc(0))
          snippet = (parsed.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)
        } catch {
          /* partial source: no snippet */
        }
        out.push(this.toMessage(path, box === 'starred' ? 'inbox' : (box as MailMessage['box']), m, snippet))
      }
      return out.sort((a, b) => b.date - a.date)
    } finally {
      lock.release()
    }
  }

  private split(id: string): { path: string; uid: string } {
    const i = id.lastIndexOf('|')
    return { path: id.slice(0, i), uid: id.slice(i + 1) }
  }

  private cache = new Map<string, Map<string, Buffer>>()

  async body(id: string): Promise<MailBody> {
    const c = await this.imap()
    const { path, uid } = this.split(id)
    const lock = await c.getMailboxLock(path)
    try {
      const m = await c.fetchOne(uid, { source: true }, { uid: true })
      if (!m || !m.source) throw new Error('That message is gone.')
      const p = await simpleParser(m.source)
      const files = new Map<string, Buffer>()
      const attachments = p.attachments.map((a, i) => {
        const aid = String(i)
        files.set(aid, a.content)
        return { id: aid, name: a.filename ?? `attachment-${i + 1}`, mime: a.contentType, size: a.size }
      })
      this.cache.set(id, files)
      return { id, html: typeof p.html === 'string' ? p.html : undefined, text: p.text, attachments }
    } finally {
      lock.release()
    }
  }

  async attachment(id: string, attachmentId: string): Promise<Buffer> {
    if (!this.cache.has(id)) await this.body(id)
    const b = this.cache.get(id)?.get(attachmentId)
    if (!b) throw new Error('That attachment is gone.')
    return b
  }

  async change(id: string, ch: Change): Promise<void> {
    const c = await this.imap()
    const { path, uid } = this.split(id)
    const lock = await c.getMailboxLock(path)
    try {
      if (ch.read === true) await c.messageFlagsAdd(uid, ['\\Seen'], { uid: true })
      if (ch.read === false) await c.messageFlagsRemove(uid, ['\\Seen'], { uid: true })
      if (ch.starred === true) await c.messageFlagsAdd(uid, ['\\Flagged'], { uid: true })
      if (ch.starred === false) await c.messageFlagsRemove(uid, ['\\Flagged'], { uid: true })
      const dest = ch.trash ? this.paths.get('trash') : ch.spam ? this.paths.get('spam') : ch.archive ? this.paths.get('archived' as Box) : ch.inbox ? 'INBOX' : undefined
      if ((ch.trash || ch.spam || ch.archive || ch.inbox) && !dest) throw new Error('This account has no folder for that.')
      if (dest) await c.messageMove(uid, dest, { uid: true })
    } finally {
      lock.release()
    }
  }

  async send(m: Outgoing): Promise<void> {
    const t = nodemailer.createTransport({ host: this.s.smtpHost, port: this.s.smtpPort, secure: this.s.smtpPort === 465, auth: { user: this.s.user, pass: this.s.pass } })
    const from = formatAddress({ name: this.s.name ?? '', email: this.s.address })
    await t.sendMail({ envelope: { from: this.s.address, to: [...m.to, ...(m.cc ?? []), ...(m.bcc ?? [])].map((a) => a.email) }, raw: buildMime(from, m) })
    // Keep a copy in Sent (most servers don't do it for SMTP).
    const sent = this.paths.get('sent')
    if (sent) await (await this.imap()).append(sent, buildMime(from, m), ['\\Seen']).catch(() => {})
  }

  async close(): Promise<void> {
    await this.client?.logout().catch(() => {})
    this.client = undefined
  }
}
