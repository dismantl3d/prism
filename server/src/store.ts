import type { PlanId } from './plans.ts'
import type { TokenUsage } from './pricing.ts'

/** What the user can change about their account on the server. Everything else is local to Prism. */
export interface UserSettings {
  /** Email/in-app alerts at 80 % and 100 % of the allowance. */
  usageAlerts: boolean
  /** Most the user allows Prism to charge for extra credits in a month (0 = never). */
  monthlySpendCapUsd: number
  /** Buy a credit pack automatically when credits run out (within the cap). Off by default. */
  autoTopUp: boolean
  /** Product news by email. Off by default. */
  productEmails: boolean
}

export const DEFAULT_SETTINGS: UserSettings = { usageAlerts: true, monthlySpendCapUsd: 0, autoTopUp: false, productEmails: false }

export type SubscriptionStatus = 'none' | 'active' | 'trialing' | 'past_due' | 'canceled'

/** Written only by the billing webhooks (phase 6). */
export interface Subscription {
  status: SubscriptionStatus
  plan: PlanId
  /** ms since epoch; null when there is no subscription. */
  currentPeriodEnd: number | null
  cancelAtPeriodEnd: boolean
  /** The Stripe subscription this mirrors. */
  stripeSubscriptionId?: string
}

export interface UserRecord {
  uid: string
  email: string
  emailVerified: boolean
  createdAt: number
  updatedAt: number
  subscription: Subscription
  /** Credits bought in packs and not used yet. */
  purchasedCredits: number
  stripeCustomerId?: string
  settings: UserSettings
}

export interface Usage {
  /** Billing period, YYYY-MM (UTC). */
  period: string
  creditsUsed: number
}

/** The AI switches in `config/ai`. */
export interface AiConfig {
  /** false stops every AI request at once (the emergency switch). */
  enabled: boolean
  /** Shown to users while AI is off. */
  message: string
  /** Models switched off for everyone. */
  disabledModels: string[]
  /** Price overrides per model (pricing.ts). */
  prices: unknown
  /** Most credits all users together may use in one UTC day; 0 = no limit. */
  globalDailyCredits: number
}

export const DEFAULT_AI_CONFIG: AiConfig = { enabled: true, message: '', disabledModels: [], prices: {}, globalDailyCredits: 0 }

/** One AI request, as stored in users/{uid}/ledger. No prompt or answer text is ever stored. */
export interface LedgerEntry {
  id: string
  at: number
  model: string
  usage: TokenUsage
  credits: number
  /** Which part of Prism asked (dock, search bar, workflow…), from the app; informational only. */
  surface: string
  status: 'ok' | 'error' | 'cancelled'
}

/** Auto top-up for one month (users/{uid}/topups/{YYYY-MM}). */
export interface TopUpState {
  period: string
  /** Charged (or being charged) for automatic top-ups this month, in US dollars. */
  spentUsd: number
  lastAttemptAt: number
  /** When the last attempt failed (0: it didn't); no new attempt for a day after a failure. */
  failedAt: number
  /** Why the last attempt failed, in words for the user; empty when it worked. */
  problem: string
}

export const emptyTopUp = (period: string): TopUpState => ({ period, spentUsd: 0, lastAttemptAt: 0, failedAt: 0, problem: '' })

/** Most often an automatic top-up is tried: once per 10 minutes, and once a day after a failure. */
export const TOPUP_RETRY_MS = 10 * 60_000
export const TOPUP_FAILED_RETRY_MS = 24 * 3600_000

/** Whether a top-up of `amountUsd` may start now, and the state if it does. */
export function nextTopUp(t: TopUpState, amountUsd: number, capUsd: number, now: number): TopUpState | null {
  if (t.spentUsd + amountUsd > capUsd + 1e-9) return null
  if (now - t.lastAttemptAt < TOPUP_RETRY_MS) return null
  if (t.failedAt && now - t.failedAt < TOPUP_FAILED_RETRY_MS) return null
  return { ...t, spentUsd: Math.round((t.spentUsd + amountUsd) * 100) / 100, lastAttemptAt: now }
}

/** An email for the Firebase "Trigger Email" extension, which sends documents of its collection. */
export interface Mail {
  to: string
  subject: string
  text: string
}

/** Storage for accounts. FirestoreStore in production, MemoryStore for tests and local runs. */
export interface Store {
  getAiConfig(): Promise<AiConfig>
  /** Credits the user used on a UTC day (YYYY-MM-DD). */
  getDailyCredits(uid: string, day: string): Promise<number>
  /** Credits all users used on a UTC day. */
  getGlobalDailyCredits(day: string): Promise<number>
  /**
   * Charges a request: adds to the period, the day and the global day, takes any part beyond the
   * included allowance from purchased credits, and appends the ledger entry. Atomic per user.
   */
  recordUsage(uid: string, entry: LedgerEntry, includedCredits: number): Promise<{ usedBefore: number }>
  /** Newest first. */
  listLedger(uid: string, limit: number): Promise<LedgerEntry[]>
  /** Credits per day, newest first. */
  listDaily(uid: string, days: number): Promise<{ day: string; credits: number }[]>
  /**
   * Adds bought credits (negative: takes back refunded ones), once per key: false when the key was
   * already used, so a webhook delivered twice can't add twice. Atomic.
   */
  grantCredits(uid: string, credits: number, key: string): Promise<boolean>
  setSubscription(uid: string, sub: Subscription): Promise<void>
  getTopUp(uid: string, period: string): Promise<TopUpState>
  /** Reserves an automatic top-up within the monthly cap (see nextTopUp): false when it may not run. Atomic. */
  reserveTopUp(uid: string, period: string, amountUsd: number, capUsd: number, now: number): Promise<boolean>
  /** Records how a reserved top-up ended; a failed one gives its amount back to the cap. */
  finishTopUp(uid: string, period: string, result: { ok: true } | { ok: false; amountUsd: number; problem: string }, now: number): Promise<void>
  /** true the first time it's called with a key for this user (so each alert goes out once). */
  once(uid: string, key: string): Promise<boolean>
  /** Queues an email for the mail extension. */
  queueMail(mail: Mail): Promise<void>
  setStripeCustomer(uid: string, customerId: string): Promise<void>
  findUidByStripeCustomer(customerId: string): Promise<string | null>
  getUser(uid: string): Promise<UserRecord | null>
  /** Creates the record unless it exists; returns the stored one either way. */
  createUser(rec: UserRecord): Promise<UserRecord>
  updateUser(uid: string, patch: Partial<Pick<UserRecord, 'email' | 'emailVerified' | 'settings'>>): Promise<void>
  getPlanOverrides(): Promise<unknown>
  getUsage(uid: string, period: string): Promise<Usage>
  /** Removes everything stored for the user. */
  deleteUser(uid: string): Promise<void>
  /** Everything stored for the user, for "Download my data". */
  exportUser(uid: string): Promise<Record<string, unknown>>
}

export function newUser(uid: string, email: string, emailVerified: boolean, now = Date.now()): UserRecord {
  return {
    uid,
    email,
    emailVerified,
    createdAt: now,
    updatedAt: now,
    subscription: { status: 'none', plan: 'free', currentPeriodEnd: null, cancelAtPeriodEnd: false },
    purchasedCredits: 0,
    settings: { ...DEFAULT_SETTINGS }
  }
}

export const periodOf = (ms: number): string => new Date(ms).toISOString().slice(0, 7)
export const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

/** How much of a charge comes out of purchased credits, given usage before it. */
export function overflow(usedBefore: number, credits: number, included: number): number {
  return Math.max(0, usedBefore + credits - included) - Math.max(0, usedBefore - included)
}

export class MemoryStore implements Store {
  users = new Map<string, UserRecord>()
  usage = new Map<string, number>()
  daily = new Map<string, number>()
  ledger = new Map<string, LedgerEntry[]>()
  events = new Set<string>()
  topUps = new Map<string, TopUpState>()
  notices = new Set<string>()
  mail: Mail[] = []
  planOverrides: unknown = {}
  aiConfig: Partial<AiConfig> = {}

  async getAiConfig(): Promise<AiConfig> {
    return { ...DEFAULT_AI_CONFIG, ...this.aiConfig }
  }

  async getDailyCredits(uid: string, day: string): Promise<number> {
    return this.daily.get(`${uid}/${day}`) ?? 0
  }

  async getGlobalDailyCredits(day: string): Promise<number> {
    return this.daily.get(`*/${day}`) ?? 0
  }

  async recordUsage(uid: string, entry: LedgerEntry, includedCredits: number): Promise<{ usedBefore: number }> {
    const pk = `${uid}/${periodOf(entry.at)}`
    const before = this.usage.get(pk) ?? 0
    const u = this.users.get(uid)
    if (u) u.purchasedCredits -= overflow(before, entry.credits, includedCredits)
    this.usage.set(pk, before + entry.credits)
    for (const k of [`${uid}/${dayOf(entry.at)}`, `*/${dayOf(entry.at)}`]) this.daily.set(k, (this.daily.get(k) ?? 0) + entry.credits)
    this.ledger.set(uid, [entry, ...(this.ledger.get(uid) ?? [])])
    return { usedBefore: before }
  }

  async getTopUp(uid: string, period: string): Promise<TopUpState> {
    return { ...(this.topUps.get(`${uid}/${period}`) ?? emptyTopUp(period)) }
  }

  async reserveTopUp(uid: string, period: string, amountUsd: number, capUsd: number, now: number): Promise<boolean> {
    const next = nextTopUp(await this.getTopUp(uid, period), amountUsd, capUsd, now)
    if (next) this.topUps.set(`${uid}/${period}`, next)
    return Boolean(next)
  }

  async finishTopUp(uid: string, period: string, result: { ok: true } | { ok: false; amountUsd: number; problem: string }, now: number): Promise<void> {
    const t = await this.getTopUp(uid, period)
    this.topUps.set(`${uid}/${period}`, result.ok ? { ...t, failedAt: 0, problem: '' } : { ...t, spentUsd: Math.max(0, t.spentUsd - result.amountUsd), failedAt: now, problem: result.problem })
  }

  async once(uid: string, key: string): Promise<boolean> {
    const k = `${uid}/${key}`
    if (this.notices.has(k)) return false
    this.notices.add(k)
    return true
  }

  async queueMail(mail: Mail): Promise<void> {
    this.mail.push(mail)
  }

  async listLedger(uid: string, limit: number): Promise<LedgerEntry[]> {
    return (this.ledger.get(uid) ?? []).slice(0, limit)
  }

  async listDaily(uid: string, days: number): Promise<{ day: string; credits: number }[]> {
    return [...this.daily.entries()]
      .filter(([k]) => k.startsWith(`${uid}/`))
      .map(([k, credits]) => ({ day: k.split('/')[1], credits }))
      .sort((a, b) => b.day.localeCompare(a.day))
      .slice(0, days)
  }

  async grantCredits(uid: string, credits: number, key: string): Promise<boolean> {
    if (this.events.has(key)) return false
    const u = this.users.get(uid)
    if (!u) return false
    this.events.add(key)
    u.purchasedCredits += credits
    return true
  }

  async setSubscription(uid: string, sub: Subscription): Promise<void> {
    const u = this.users.get(uid)
    if (u) u.subscription = { ...sub }
  }

  async setStripeCustomer(uid: string, customerId: string): Promise<void> {
    const u = this.users.get(uid)
    if (u) u.stripeCustomerId = customerId
  }

  async findUidByStripeCustomer(customerId: string): Promise<string | null> {
    for (const u of this.users.values()) if (u.stripeCustomerId === customerId) return u.uid
    return null
  }

  async getUser(uid: string): Promise<UserRecord | null> {
    const u = this.users.get(uid)
    return u ? structuredClone(u) : null
  }

  async createUser(rec: UserRecord): Promise<UserRecord> {
    if (!this.users.has(rec.uid)) this.users.set(rec.uid, structuredClone(rec))
    return structuredClone(this.users.get(rec.uid)!)
  }

  async updateUser(uid: string, patch: Partial<Pick<UserRecord, 'email' | 'emailVerified' | 'settings'>>): Promise<void> {
    const u = this.users.get(uid)
    if (!u) throw new Error('no such user')
    Object.assign(u, structuredClone(patch), { updatedAt: Date.now() })
  }

  async getPlanOverrides(): Promise<unknown> {
    return this.planOverrides
  }

  async getUsage(uid: string, period: string): Promise<Usage> {
    return { period, creditsUsed: this.usage.get(`${uid}/${period}`) ?? 0 }
  }

  async deleteUser(uid: string): Promise<void> {
    this.users.delete(uid)
    this.ledger.delete(uid)
    for (const m of [this.usage, this.daily, this.topUps]) for (const k of [...m.keys()]) if (k.startsWith(`${uid}/`)) m.delete(k)
    for (const k of [...this.notices]) if (k.startsWith(`${uid}/`)) this.notices.delete(k)
  }

  async exportUser(uid: string): Promise<Record<string, unknown>> {
    const usage = [...this.usage.entries()].filter(([k]) => k.startsWith(`${uid}/`)).map(([k, v]) => ({ period: k.split('/')[1], creditsUsed: v }))
    return { user: await this.getUser(uid), usage, ledger: this.ledger.get(uid) ?? [] }
  }
}
