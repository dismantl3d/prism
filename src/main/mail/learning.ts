import type { MailLearned, MailMessage, MailTriage } from '@shared/types'

/**
 * SmartBox learns how the user really treats each kind of email. For every email it remembers a
 * few facts (when it was opened, answered, archived unread, or its action marked done), groups
 * them by kind of email, sender's domain and sender, and turns the pattern into a score change:
 * "deadline" emails from a newsletter domain the user never opens drop; a teacher's emails the
 * user always answers within the hour rise. Claude reviews the numbers and explains each change.
 */

export interface Behavior {
  id: string
  /** When the email arrived. */
  at: number
  kind: string
  sender: string
  domain: string
  from: string
  /** The score SmartBox gave it at the time (before learning). */
  score: number
  openedAt?: number
  repliedAt?: number
  /** Archived, deleted or reported without being opened. */
  dropped?: boolean
  /** Its action was marked done in the Action Center. */
  doneAt?: number
}

export interface KeyStats {
  key: string
  n: number
  /** Different senders in the group: a whole kind or domain changes only on wide evidence. */
  senders: number
  avgScore: number
  opened: number
  replied: number
  ignored: number
  done: number
  /** Median hours from arrival to opening, for the opened ones. */
  openHours: number | null
}

const DAY = 86400_000
const median = (xs: number[]): number | null => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

/** Keys an email's learned adjustments live under. */
export function keysFor(m: { from: { email: string } }, kind: string): string[] {
  const email = m.from.email.toLowerCase()
  const domain = email.split('@')[1] ?? ''
  return [`kind:${kind}`, ...(domain ? [`domain:${domain}`] : []), `from:${email}`]
}

/** Totals per key, from emails old enough to judge (at least two days). */
export function stats(behavior: Behavior[], now = Date.now()): KeyStats[] {
  const groups = new Map<string, Behavior[]>()
  for (const b of behavior) {
    if (now - b.at < 2 * DAY) continue
    for (const k of [`kind:${b.kind}`, `domain:${b.domain}`, `from:${b.from}`]) {
      if (!groups.has(k)) groups.set(k, [])
      groups.get(k)!.push(b)
    }
  }
  const out: KeyStats[] = []
  for (const [key, list] of groups) {
    const min = key.startsWith('kind:') ? 5 : 4
    if (list.length < min) continue
    const opened = list.filter((b) => b.openedAt)
    out.push({
      key,
      n: list.length,
      senders: new Set(list.map((b) => b.from)).size,
      avgScore: Math.round(list.reduce((s, b) => s + b.score, 0) / list.length),
      opened: opened.length / list.length,
      replied: list.filter((b) => b.repliedAt).length / list.length,
      ignored: list.filter((b) => b.dropped || (!b.openedAt && now - b.at > 3 * DAY)).length / list.length,
      done: list.filter((b) => b.doneAt).length / list.length,
      openHours: median(opened.map((b) => (b.openedAt! - b.at) / 3600_000))
    })
  }
  return out.sort((a, b) => b.n - a.n)
}

/** Without Claude: plain rules over the same numbers. */
export function heuristic(st: KeyStats[]): MailLearned {
  const out: MailLearned = {}
  for (const s of st) {
    // One sender's habits say nothing about every "deadline" email: kinds need 3+ senders, domains 2+.
    if ((s.key.startsWith('kind:') && s.senders < 3) || (s.key.startsWith('domain:') && s.senders < 2)) continue
    let delta = 0
    let why = ''
    if (s.avgScore >= 45 && s.ignored >= 0.6) {
      delta = -Math.round(10 + 25 * (s.ignored - 0.6) / 0.4)
      why = `You leave ${Math.round(s.ignored * 100)}% of these unopened or archive them unread`
    } else if (s.avgScore >= 45 && s.openHours !== null && s.openHours > 48 && s.replied < 0.2) {
      delta = -10
      why = `You usually open these after ${Math.round(s.openHours / 24)} days and rarely answer`
    } else if (s.avgScore < 60 && (s.replied >= 0.5 || s.done >= 0.5) && s.openHours !== null && s.openHours < 4) {
      delta = Math.round(8 + 12 * Math.max(s.replied, s.done))
      why = `You act on ${Math.round(Math.max(s.replied, s.done) * 100)}% of these, usually within ${Math.max(1, Math.round(s.openHours))} h`
    }
    if (delta) out[s.key] = { delta, why, n: s.n }
  }
  return out
}

/** The prompt that asks Claude to turn the numbers into score changes, with reasons. */
export function learnPrompt(st: KeyStats[], current: MailLearned): string {
  const rows = st
    .slice(0, 60)
    .map((s) => `${s.key} | n=${s.n}, ${s.senders} sender(s) | avg score ${s.avgScore} | opened ${Math.round(s.opened * 100)}% | replied ${Math.round(s.replied * 100)}% | done ${Math.round(s.done * 100)}% | ignored ${Math.round(s.ignored * 100)}% | median hours to open ${s.openHours === null ? '-' : s.openHours.toFixed(1)}`)
    .join('\n')
  return (
    `SmartBox scores each email 0-100 for how much it needs the user (80+ critical, 60+ high). Below is how the user actually handled past emails, grouped by kind (kind:), sender domain (domain:) and sender (from:).\n` +
    `Current learned changes: ${JSON.stringify(current)}\n\n${rows}\n\n` +
    'Decide score changes so future emails of each group rank the way this user really treats them: lower groups they ignore or open late despite high scores; raise groups they answer or act on fast despite low scores. ' +
    'Keep changes between -35 and +25, skip groups where the evidence is weak or the score already fits, and prefer the most specific group (from: over domain: over kind:). Never raise anything that looks like marketing. ' +
    'Reply with JSON only: [{"key": "...", "delta": number, "why": "under 90 characters, addressed to the user, e.g. You rarely open these; you answer these within an hour"}].'
  )
}

/** Learned changes for one email (sender beats domain beats kind; they don't add up). */
export function adjustment(learned: MailLearned | undefined, m: MailMessage, kind: string): { delta: number; why: string } | null {
  if (!learned) return null
  for (const k of keysFor(m, kind).reverse()) {
    const a = learned[k]
    if (a && a.delta) return { delta: a.delta, why: a.why }
  }
  return null
}

/** Apply what SmartBox learned to a triage result (never to spam or phishing). */
export function applyLearned(t: MailTriage, m: MailMessage, learned: MailLearned | undefined): MailTriage {
  // Start from the score before any earlier learning, so changes never pile up.
  const base = t.score - (t.learned ?? 0)
  const reasons = t.reasons.filter((r) => !r.startsWith('Learned from your habits'))
  const a = t.phishing || t.kind === 'spam' || t.filtered ? null : adjustment(learned, m, t.kind)
  const delta = a?.delta ?? 0
  const score = Math.max(0, Math.min(100, Math.round(base + delta)))
  const level = score >= 80 ? 'critical' : score >= 60 ? 'high' : score >= 35 ? 'medium' : score >= 15 ? 'low' : 'none'
  return {
    ...t,
    score,
    level,
    learned: score - base || undefined,
    reasons: a ? [`Learned from your habits: ${a.why} (${delta > 0 ? '+' : ''}${delta})`, ...reasons].slice(0, 5) : reasons
  }
}
