import type { MailAddress, MailBody, MailMessage } from '@shared/types'

export type Box = 'inbox' | 'sent' | 'spam' | 'trash' | 'starred'

export interface Outgoing {
  to: MailAddress[]
  cc?: MailAddress[]
  bcc?: MailAddress[]
  subject: string
  html: string
  text: string
  inReplyTo?: string
  references?: string
  threadId?: string
}

export interface Change {
  read?: boolean
  starred?: boolean
  archive?: boolean
  trash?: boolean
  spam?: boolean
  /** Back to the inbox (from archive or spam). */
  inbox?: boolean
}

/** What SmartBox needs from any mail account. */
export interface MailProvider {
  readonly kind: 'gmail' | 'imap'
  address(): Promise<{ address: string; name?: string }>
  /** Newest first. `query` searches (Gmail syntax for Gmail, words for IMAP). */
  list(box: Box, max: number, query?: string): Promise<MailMessage[]>
  /**
   * The next page of older mail in a box: emails older than `oldest` (ms), when SmartBox already
   * has `known` of that box. Newest first; empty when there's nothing older.
   */
  older?(box: Box, oldest: number, known: number, max: number): Promise<MailMessage[]>
  /** Fresh metadata for messages already known (labels, read state). */
  refresh?(ids: string[]): Promise<MailMessage[]>
  body(id: string): Promise<MailBody>
  attachment(id: string, attachmentId: string): Promise<Buffer>
  change(id: string, c: Change): Promise<void>
  send(m: Outgoing): Promise<void>
  close?(): Promise<void>
}

/** "Ada Lovelace <ada@example.com>, bob@x.org" → addresses. */
export function parseAddresses(s: string | undefined): MailAddress[] {
  if (!s) return []
  const out: MailAddress[] = []
  // Split on commas that aren't inside quotes.
  for (const part of s.match(/(?:"[^"]*"|[^,])+/g) ?? []) {
    const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(part)
    if (m) out.push({ name: m[1].trim(), email: m[2].trim().toLowerCase() })
    else if (part.trim()) out.push({ name: '', email: part.trim().toLowerCase() })
  }
  return out
}

export const formatAddress = (a: MailAddress): string => (a.name ? `"${a.name.replace(/"/g, '')}" <${a.email}>` : a.email)

/** RFC 2047 for non-ASCII header text. */
const headerText = (s: string): string => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`)

/** A complete RFC 822 message (text + HTML alternatives). */
export function buildMime(from: string, m: Outgoing): string {
  const boundary = `prism_${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
  const lines = [
    `From: ${from}`,
    `To: ${m.to.map(formatAddress).join(', ')}`,
    ...(m.cc?.length ? [`Cc: ${m.cc.map(formatAddress).join(', ')}`] : []),
    ...(m.bcc?.length ? [`Bcc: ${m.bcc.map(formatAddress).join(', ')}`] : []),
    `Subject: ${headerText(m.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    'MIME-Version: 1.0',
    ...(m.inReplyTo ? [`In-Reply-To: ${m.inReplyTo}`, `References: ${[m.references, m.inReplyTo].filter(Boolean).join(' ')}`] : []),
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(m.text, 'utf8').toString('base64').replace(/.{76}/g, '$&\r\n'),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(m.html, 'utf8').toString('base64').replace(/.{76}/g, '$&\r\n'),
    `--${boundary}--`,
    ''
  ]
  return lines.join('\r\n')
}
