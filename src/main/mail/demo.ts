import type { MailBody, MailMessage } from '@shared/types'
import type { Box, Change, MailProvider, Outgoing } from './provider'

/**
 * A pretend mailbox for testing SmartBox without a real account (PRISM_SMARTBOX_DEMO=1).
 * Never shown to users otherwise.
 */
export class DemoProvider implements MailProvider {
  readonly kind = 'imap' as const
  private msgs: MailMessage[]
  private bodies = new Map<string, string>()
  sent: Outgoing[] = []

  constructor() {
    const now = Date.now()
    const me = { name: 'Alex Rivera', email: 'alex@example.com' }
    const m = (id: string, from: [string, string], subject: string, snippet: string, minsAgo: number, extra: Partial<MailMessage> = {}, body?: string): MailMessage => {
      this.bodies.set(id, body ?? `<p>${snippet}</p>`)
      return { id, threadId: id, from: { name: from[0], email: from[1] }, to: [me], cc: [], subject, snippet, date: now - minsAgo * 60_000, unread: true, starred: false, box: 'inbox', category: 'primary', hasAttachments: false, messageId: `<${id}@demo>`, ...extra }
    }
    this.msgs = [
      m('d1', ['Dr. Priya Shah', 'pshah@university.edu'], 'Lab report: final submission window closes today', 'Reminder: the lab 4 report must be submitted within 2 hours. Late submissions will not be accepted. Please upload to the portal.', 20),
      m('d2', ['Jordan Lee', 'jordan.lee@acme-corp.com'], 'Q3 numbers for tomorrow\'s board deck?', 'Hi Alex, could you send me the updated Q3 revenue table by 5pm today? I need it for the board deck tomorrow morning. Thanks!', 45, {}, '<p>Hi Alex,</p><p>Could you send me the updated Q3 revenue table <b>by 5pm today</b>? I need it for the board deck tomorrow morning.</p><p>Thanks!<br>Jordan</p>'),
      m('d3', ['Internal Revenue Service', 'noreply@irs.gov'], 'Your tax transcript request', 'The transcript you requested is now available in your online account. Sign in to view it.', 180, { bulk: true, category: 'updates' }),
      m('d4', ['PayPal Security', 'service@paypa1-secure-alerts.com'], 'Your account has been suspended', 'We noticed unusual sign-in activity. Verify your account within 24 hours or it will be permanently limited. Click here to confirm your password.', 90, { replyTo: { name: '', email: 'help@mail-verify-center.ru' } }),
      m('d5', ['StyleHub', 'deals@stylehub.com'], '48 hours only: 40% off everything', 'Shop now and save 40% on new arrivals. Free shipping on orders over $50. Unsubscribe.', 300, { bulk: true, category: 'promotions' }),
      m('d6', ['The Morning Tech', 'newsletter@morningtech.io'], 'Your weekly digest: AI chips, new phones', 'This week in tech: a roundup of the stories you missed. Unsubscribe anytime.', 400, { bulk: true, category: 'forums' }),
      m('d7', ['Amazon', 'shipment-tracking@amazon.com'], 'Your order has shipped', 'Your package with 2 items has shipped and will arrive Thursday. Track your package.', 500, { bulk: true, category: 'updates' }),
      m('d8', ['Google', 'no-reply@accounts.google.com'], 'Security alert: new sign-in on Windows', 'Your Google Account was just signed in to from a new Windows device. If this was you, you don\'t need to do anything.', 30, { bulk: true, category: 'updates' }),
      m('d9', ['Sam Okafor', 'sam.okafor@gmail.com'], 'Dinner Saturday?', 'Hey! Are you free for dinner Saturday around 7? Thinking that new Thai place. Let me know?', 150, { category: 'primary' }),
      m('d10', ['Maria Gonzalez', 'mgonzalez@acme-corp.com'], 'Invitation: Design review @ Thu 2pm', 'You have been invited to a meeting: Design review, Thursday 2:00pm - 3:00pm, Teams meeting.', 240, { category: 'updates' }),
      m('d11', ['City of Springfield', 'permits@springfield.gov'], 'Action required: permit renewal due Friday', 'Your residential parking permit expires Friday. Renew online before the deadline to avoid a fine.', 600, { category: 'updates' }),
      m('d12', ['Win Big Today', 'prizes@lucky-winner-claims.top'], 'You have won a $1000 gift card!', 'Congratulations! Claim your reward now by confirming your details and paying a small processing fee.', 120, { category: 'promotions', bulk: true }),
      m('d13', ['Coursera', 'no-reply@coursera.org'], 'Your weekly learning goal', 'You\'re 2 lessons away from your weekly goal. Keep going!', 700, { bulk: true, category: 'promotions' }),
      m('d14', ['Jordan Lee', 'jordan.lee@acme-corp.com'], 'Re: team offsite', 'Sounds good, I booked the room. No action needed on your side.', 1500, { unread: false })
    ]
  }

  async address(): Promise<{ address: string; name: string }> {
    return { address: 'alex@example.com', name: 'Alex Rivera' }
  }
  async list(box: Box, max: number, query = ''): Promise<MailMessage[]> {
    let l = this.msgs.filter((m) => (box === 'starred' ? m.starred : box === 'sent' ? m.box === 'sent' : m.box === box))
    if (query) l = this.msgs.filter((m) => `${m.subject} ${m.snippet} ${m.from.name} ${m.from.email}`.toLowerCase().includes(query.toLowerCase()))
    return l.slice(0, max).map((m) => ({ ...m }))
  }
  /** A long history of older mail, so the background loading can be tried. */
  async older(box: Box, oldest: number, known: number, max: number): Promise<MailMessage[]> {
    if (box !== 'inbox' || known >= 400) return []
    const senders = [['Campus News', 'news@university.edu'], ['Jordan Lee', 'jordan.lee@gmail.com'], ['GitHub', 'noreply@github.com'], ['Library', 'library@university.edu']]
    return Array.from({ length: Math.min(max, 400 - known) }, (_, i) => {
      const [name, email] = senders[(known + i) % senders.length]
      const n = known + i
      return { id: `old${n}`, threadId: `old${n}`, from: { name, email }, to: [{ name: 'Alex Rivera', email: 'alex@example.com' }], cc: [], subject: `Older message ${n}`, snippet: 'From earlier in the year.', date: oldest - (i + 1) * 3600_000 * 7, unread: false, starred: false, box: 'inbox' as const, hasAttachments: false }
    })
  }
  async body(id: string): Promise<MailBody> {
    return { id, html: this.bodies.get(id) ?? '<p>(empty)</p>', attachments: id === 'd2' ? [{ id: 'a1', name: 'Q3-draft.csv', mime: 'text/csv', size: 120 }] : [] }
  }
  async attachment(): Promise<Buffer> {
    return Buffer.from('quarter,revenue\nQ1,120\nQ2,135\nQ3,150\n')
  }
  async change(id: string, c: Change): Promise<void> {
    const m = this.msgs.find((x) => x.id === id)
    if (!m) return
    if (c.read !== undefined) m.unread = !c.read
    if (c.starred !== undefined) m.starred = c.starred
    if (c.archive) m.box = 'archived'
    if (c.trash) m.box = 'trash'
    if (c.spam) m.box = 'spam'
    if (c.inbox) m.box = 'inbox'
  }
  async send(o: Outgoing): Promise<void> {
    this.sent.push(o)
    this.msgs.unshift({ id: `s${this.sent.length}`, threadId: `s${this.sent.length}`, from: { name: 'Alex Rivera', email: 'alex@example.com' }, to: o.to, cc: o.cc ?? [], subject: o.subject, snippet: o.text.slice(0, 140), date: Date.now(), unread: false, starred: false, box: 'sent', hasAttachments: false })
  }
}
