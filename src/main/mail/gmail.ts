import type { MailBody, MailMessage } from '@shared/types'
import type { GoogleOAuth } from '../googleOAuth'
import { buildMime, parseAddresses, type Box, type Change, type MailProvider, type Outgoing } from './provider'

const API = 'https://gmail.googleapis.com/gmail/v1/users/me'
const HEADERS = ['From', 'To', 'Cc', 'Reply-To', 'Subject', 'Date', 'List-Unsubscribe', 'Message-ID', 'References']

interface GPart {
  mimeType?: string
  filename?: string
  headers?: { name: string; value: string }[]
  body?: { data?: string; size?: number; attachmentId?: string }
  parts?: GPart[]
}
interface GMessage {
  id: string
  threadId: string
  labelIds?: string[]
  snippet?: string
  internalDate?: string
  payload?: GPart
}

const b64 = (s: string): Buffer => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
const b64url = (b: Buffer): string => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const decodeEntities = (s: string): string => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')

function toMessage(g: GMessage): MailMessage {
  const h = (name: string): string | undefined => g.payload?.headers?.find((x) => x.name.toLowerCase() === name.toLowerCase())?.value
  const labels = new Set(g.labelIds ?? [])
  const cat = [...labels].find((l) => l.startsWith('CATEGORY_'))?.slice(9).toLowerCase()
  const hasAttachments = (function walk(p?: GPart): boolean {
    if (!p) return false
    if (p.filename && p.body?.attachmentId) return true
    return (p.parts ?? []).some(walk)
  })(g.payload)
  return {
    id: g.id,
    threadId: g.threadId,
    from: parseAddresses(h('From'))[0] ?? { name: '', email: '' },
    to: parseAddresses(h('To')),
    cc: parseAddresses(h('Cc')),
    replyTo: parseAddresses(h('Reply-To'))[0],
    subject: h('Subject') ?? '(no subject)',
    snippet: decodeEntities(g.snippet ?? ''),
    date: Number(g.internalDate) || Date.parse(h('Date') ?? '') || Date.now(),
    unread: labels.has('UNREAD'),
    starred: labels.has('STARRED'),
    box: labels.has('SPAM') ? 'spam' : labels.has('TRASH') ? 'trash' : labels.has('INBOX') ? 'inbox' : labels.has('SENT') ? 'sent' : 'archived',
    category: cat === 'personal' ? 'primary' : (cat as MailMessage['category']),
    important: labels.has('IMPORTANT'),
    hasAttachments,
    bulk: Boolean(h('List-Unsubscribe')),
    messageId: h('Message-ID'),
    references: h('References')
  }
}

/** Gmail through Google's API, with the user's own OAuth connection (gmail.modify permission). */
export class GmailProvider implements MailProvider {
  readonly kind = 'gmail' as const
  constructor(private google: GoogleOAuth) {}

  private get<T>(path: string): Promise<T> {
    return this.google.json<T>(`${API}${path}`, 'Gmail')
  }
  private post<T>(path: string, body: unknown): Promise<T> {
    return this.google.json<T>(`${API}${path}`, 'Gmail', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  }

  async address(): Promise<{ address: string }> {
    const p = await this.get<{ emailAddress: string }>('/profile')
    return { address: p.emailAddress }
  }

  /** Metadata for many messages, eight at a time. */
  private async many(ids: string[]): Promise<MailMessage[]> {
    const out: MailMessage[] = []
    const q = [...ids]
    const work = async (): Promise<void> => {
      for (let id = q.shift(); id; id = q.shift()) {
        try {
          const g = await this.get<GMessage>(`/messages/${id}?format=metadata&${HEADERS.map((x) => `metadataHeaders=${x}`).join('&')}`)
          out.push(toMessage(g))
        } catch {
          /* deleted meanwhile */
        }
      }
    }
    await Promise.all(Array.from({ length: 8 }, work))
    return out.sort((a, b) => b.date - a.date)
  }

  async list(box: Box, max: number, query = ''): Promise<MailMessage[]> {
    const label = { inbox: 'INBOX', sent: 'SENT', spam: 'SPAM', trash: 'TRASH', starred: 'STARRED' }[box]
    const params = new URLSearchParams({ maxResults: String(Math.min(max, 200)) })
    if (query) params.set('q', query)
    else params.set('labelIds', label)
    if (box === 'spam' || box === 'trash') params.set('includeSpamTrash', 'true')
    const r = await this.get<{ messages?: { id: string }[] }>(`/messages?${params}`)
    return this.many((r.messages ?? []).map((m) => m.id))
  }

  async older(box: Box, oldest: number, _known: number, max: number): Promise<MailMessage[]> {
    const where = { inbox: 'in:inbox', sent: 'in:sent', spam: 'in:spam', trash: 'in:trash', starred: 'is:starred' }[box]
    // Gmail's before: takes seconds; the day boundary is fine since ids already known are skipped.
    return this.list(box, max, `${where} before:${Math.floor(oldest / 1000)}`)
  }

  refresh(ids: string[]): Promise<MailMessage[]> {
    return this.many(ids)
  }

  async body(id: string): Promise<MailBody> {
    const g = await this.get<GMessage>(`/messages/${id}?format=full`)
    let html: string | undefined
    let text: string | undefined
    const attachments: MailBody['attachments'] = []
    const walk = (p?: GPart): void => {
      if (!p) return
      if (p.filename && p.body?.attachmentId) attachments.push({ id: p.body.attachmentId, name: p.filename, mime: p.mimeType ?? 'application/octet-stream', size: p.body.size ?? 0 })
      else if (p.mimeType === 'text/html' && p.body?.data && !html) html = b64(p.body.data).toString('utf8')
      else if (p.mimeType === 'text/plain' && p.body?.data && !text) text = b64(p.body.data).toString('utf8')
      for (const c of p.parts ?? []) walk(c)
    }
    walk(g.payload)
    return { id, html, text, attachments }
  }

  async attachment(id: string, attachmentId: string): Promise<Buffer> {
    const r = await this.get<{ data: string }>(`/messages/${id}/attachments/${attachmentId}`)
    return b64(r.data)
  }

  async change(id: string, c: Change): Promise<void> {
    if (c.trash) {
      await this.post(`/messages/${id}/trash`, {})
      return
    }
    const add: string[] = []
    const remove: string[] = []
    if (c.read === true) remove.push('UNREAD')
    if (c.read === false) add.push('UNREAD')
    if (c.starred === true) add.push('STARRED')
    if (c.starred === false) remove.push('STARRED')
    if (c.archive) remove.push('INBOX')
    if (c.spam) add.push('SPAM'), remove.push('INBOX')
    if (c.inbox) add.push('INBOX'), remove.push('SPAM')
    if (add.length || remove.length) await this.post(`/messages/${id}/modify`, { addLabelIds: add, removeLabelIds: remove })
  }

  async send(m: Outgoing): Promise<void> {
    const { address } = await this.address()
    const raw = b64url(Buffer.from(buildMime(address, m), 'utf8'))
    await this.post('/messages/send', { raw, ...(m.threadId ? { threadId: m.threadId } : {}) })
  }
}
