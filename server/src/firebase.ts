/**
 * Production storage and auth: Firestore and Firebase Auth through the Admin SDK. On Cloud Run the
 * Admin SDK uses the service's own identity (no key file); locally, Application Default Credentials.
 *
 * Firestore layout (clients never read or write it directly; see firestore.rules):
 *   users/{uid}                 account, subscription (webhooks only), purchased credits, settings
 *   users/{uid}/usage/{YYYY-MM}    { creditsUsed }              (written by the AI gateway)
 *   users/{uid}/daily/{YYYY-MM-DD} { day, credits }
 *   users/{uid}/ledger/{id}        one entry per AI request: model, tokens, credits, never text
 *   users/{uid}/topups/{YYYY-MM}   automatic top-ups this month: amount, last attempt, problem
 *   users/{uid}/notices/{key}      alerts already sent (usage at 80 % / 100 %)
 *   mail/{id}                      emails for the "Trigger Email" extension (only with ALERT_EMAILS=1)
 *   stats/daily-{YYYY-MM-DD}/shards/{n}  { credits }        all users, for the global budget
 *   stripeEvents/{key}             credit grants already applied (one per Checkout session / refund)
 *   config/plans                   overrides for plans.ts defaults
 *   config/ai                      kill switch, disabled models, prices, global daily budget
 */
import { getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore'
import type { Auth, Caller } from './app.ts'
import { DEFAULT_AI_CONFIG, DEFAULT_SETTINGS, dayOf, emptyTopUp, nextTopUp, overflow, periodOf, type AiConfig, type LedgerEntry, type Mail, type Store, type Subscription, type TopUpState, type Usage, type UserRecord } from './store.ts'

/** The global daily counter is split over this many documents, so busy days don't contend on one. */
const SHARDS = 10

function app() {
  return getApps()[0] ?? initializeApp()
}

export class FirebaseAuth implements Auth {
  private auth = getAuth(app())

  async verify(token: string): Promise<Caller> {
    // checkRevoked: also rejects disabled users and sessions ended by "Sign out everywhere".
    const t = await this.auth.verifyIdToken(token, true)
    return { uid: t.uid, email: t.email ?? '', emailVerified: t.email_verified === true, authTime: t.auth_time }
  }

  async revokeSessions(uid: string): Promise<void> {
    await this.auth.revokeRefreshTokens(uid)
  }

  async deleteUser(uid: string): Promise<void> {
    await this.auth.deleteUser(uid).catch((err: { code?: string }) => {
      if (err?.code !== 'auth/user-not-found') throw err
    })
  }
}

export class FirestoreStore implements Store {
  private db: Firestore = getFirestore(app())

  private user(uid: string) {
    return this.db.collection('users').doc(uid)
  }

  async getUser(uid: string): Promise<UserRecord | null> {
    const snap = await this.user(uid).get()
    return snap.exists ? fromDoc(uid, snap.data()!) : null
  }

  async createUser(rec: UserRecord): Promise<UserRecord> {
    const ref = this.user(rec.uid)
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref)
      if (snap.exists) return fromDoc(rec.uid, snap.data()!)
      const { uid: _uid, ...data } = rec
      tx.create(ref, data)
      return rec
    })
  }

  async updateUser(uid: string, patch: Partial<Pick<UserRecord, 'email' | 'emailVerified' | 'settings'>>): Promise<void> {
    await this.user(uid).update({ ...patch, updatedAt: Date.now() })
  }

  async getPlanOverrides(): Promise<unknown> {
    const snap = await this.db.collection('config').doc('plans').get()
    return snap.exists ? snap.data() : {}
  }

  async getUsage(uid: string, period: string): Promise<Usage> {
    const snap = await this.user(uid).collection('usage').doc(period).get()
    const used = snap.exists ? Number(snap.get('creditsUsed') ?? 0) : 0
    return { period, creditsUsed: Number.isFinite(used) ? used : 0 }
  }

  async deleteUser(uid: string): Promise<void> {
    await this.db.recursiveDelete(this.user(uid))
  }

  async getAiConfig(): Promise<AiConfig> {
    const snap = await this.db.collection('config').doc('ai').get()
    const d = snap.exists ? snap.data()! : {}
    return {
      // Anything but an explicit false keeps AI on, so a typo can't switch it off by accident…
      enabled: d.enabled !== false,
      message: typeof d.message === 'string' ? d.message.slice(0, 300) : DEFAULT_AI_CONFIG.message,
      disabledModels: Array.isArray(d.disabledModels) ? d.disabledModels.filter((m: unknown) => typeof m === 'string') : [],
      prices: d.prices ?? {},
      globalDailyCredits: typeof d.globalDailyCredits === 'number' && d.globalDailyCredits > 0 ? d.globalDailyCredits : 0
    }
  }

  async getDailyCredits(uid: string, day: string): Promise<number> {
    const snap = await this.user(uid).collection('daily').doc(day).get()
    return num(snap.get('credits'))
  }

  async getGlobalDailyCredits(day: string): Promise<number> {
    const shards = await this.db.collection('stats').doc(`daily-${day}`).collection('shards').get()
    return shards.docs.reduce((sum, d) => sum + num(d.get('credits')), 0)
  }

  async recordUsage(uid: string, entry: LedgerEntry, includedCredits: number): Promise<{ usedBefore: number }> {
    const ref = this.user(uid)
    const usageRef = ref.collection('usage').doc(periodOf(entry.at))
    const { id, ...data } = entry
    const usedBefore = await this.db.runTransaction(async (tx) => {
      const before = num((await tx.get(usageRef)).get('creditsUsed'))
      const fromPurchased = overflow(before, entry.credits, includedCredits)
      tx.set(usageRef, { creditsUsed: before + entry.credits }, { merge: true })
      if (fromPurchased > 0) tx.set(ref, { purchasedCredits: FieldValue.increment(-fromPurchased) }, { merge: true })
      tx.set(ref.collection('daily').doc(dayOf(entry.at)), { day: dayOf(entry.at), credits: FieldValue.increment(entry.credits) }, { merge: true })
      tx.create(ref.collection('ledger').doc(id), data)
      return before
    })
    const shard = Math.floor(Math.random() * SHARDS)
    await this.db.collection('stats').doc(`daily-${dayOf(entry.at)}`).collection('shards').doc(String(shard)).set({ credits: FieldValue.increment(entry.credits) }, { merge: true })
    return { usedBefore }
  }

  async getTopUp(uid: string, period: string): Promise<TopUpState> {
    return topUpOf(period, (await this.user(uid).collection('topups').doc(period).get()).data())
  }

  async reserveTopUp(uid: string, period: string, amountUsd: number, capUsd: number, now: number): Promise<boolean> {
    const ref = this.user(uid).collection('topups').doc(period)
    return this.db.runTransaction(async (tx) => {
      const next = nextTopUp(topUpOf(period, (await tx.get(ref)).data()), amountUsd, capUsd, now)
      if (next) tx.set(ref, next)
      return Boolean(next)
    })
  }

  async finishTopUp(uid: string, period: string, result: { ok: true } | { ok: false; amountUsd: number; problem: string }, now: number): Promise<void> {
    const ref = this.user(uid).collection('topups').doc(period)
    await this.db.runTransaction(async (tx) => {
      const t = topUpOf(period, (await tx.get(ref)).data())
      tx.set(ref, result.ok ? { ...t, failedAt: 0, problem: '' } : { ...t, spentUsd: Math.max(0, t.spentUsd - result.amountUsd), failedAt: now, problem: result.problem.slice(0, 300) })
    })
  }

  async once(uid: string, key: string): Promise<boolean> {
    try {
      await this.user(uid).collection('notices').doc(key).create({ at: Date.now() })
      return true
    } catch (err) {
      if ((err as { code?: number }).code === 6) return false // ALREADY_EXISTS
      throw err
    }
  }

  async queueMail(mail: Mail): Promise<void> {
    // expireAt: a TTL policy on `mail` removes sent messages (they hold an email address).
    await this.db.collection('mail').add({ to: mail.to, message: { subject: mail.subject, text: mail.text }, expireAt: new Date(Date.now() + 30 * 86_400_000) })
  }

  async listLedger(uid: string, limit: number): Promise<LedgerEntry[]> {
    const q = await this.user(uid).collection('ledger').orderBy('at', 'desc').limit(limit).get()
    return q.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LedgerEntry, 'id'>) }))
  }

  async listDaily(uid: string, days: number): Promise<{ day: string; credits: number }[]> {
    const q = await this.user(uid).collection('daily').orderBy('day', 'desc').limit(days).get()
    return q.docs.map((d) => ({ day: d.id, credits: num(d.get('credits')) }))
  }

  async grantCredits(uid: string, credits: number, key: string): Promise<boolean> {
    const keyRef = this.db.collection('stripeEvents').doc(key.replace(/\//g, '_'))
    const ref = this.user(uid)
    return this.db.runTransaction(async (tx) => {
      const [done, user] = await Promise.all([tx.get(keyRef), tx.get(ref)])
      if (done.exists || !user.exists) return false
      // expireAt: a Firestore TTL policy on this field clears old keys after Stripe stops retrying.
      tx.create(keyRef, { at: Date.now(), expireAt: new Date(Date.now() + 45 * 86_400_000) })
      tx.update(ref, { purchasedCredits: FieldValue.increment(credits), updatedAt: Date.now() })
      return true
    })
  }

  async setSubscription(uid: string, sub: Subscription): Promise<void> {
    await this.user(uid).set({ subscription: sub, updatedAt: Date.now() }, { merge: true })
  }

  async setStripeCustomer(uid: string, customerId: string): Promise<void> {
    await this.user(uid).set({ stripeCustomerId: customerId, updatedAt: Date.now() }, { merge: true })
  }

  async findUidByStripeCustomer(customerId: string): Promise<string | null> {
    const q = await this.db.collection('users').where('stripeCustomerId', '==', customerId).limit(1).get()
    return q.empty ? null : q.docs[0].id
  }


  async exportUser(uid: string): Promise<Record<string, unknown>> {
    const [user, usage, daily, ledger, topups] = await Promise.all([
      this.getUser(uid),
      this.user(uid).collection('usage').get(),
      this.user(uid).collection('daily').get(),
      this.user(uid).collection('ledger').orderBy('at', 'desc').limit(5000).get(),
      this.user(uid).collection('topups').get()
    ])
    return {
      user,
      topups: topups.docs.map((d) => d.data()),
      usage: usage.docs.map((d) => ({ period: d.id, ...d.data() })),
      daily: daily.docs.map((d) => d.data()),
      ledger: ledger.docs.map((d) => ({ id: d.id, ...d.data() }))
    }
  }
}

/** A stored document as a full record, filling anything missing with safe defaults. */
function fromDoc(uid: string, d: FirebaseFirestore.DocumentData): UserRecord {
  return {
    uid,
    email: String(d.email ?? ''),
    emailVerified: d.emailVerified === true,
    createdAt: Number(d.createdAt ?? 0),
    updatedAt: Number(d.updatedAt ?? 0),
    subscription: {
      status: d.subscription?.status ?? 'none',
      plan: d.subscription?.plan ?? 'free',
      currentPeriodEnd: d.subscription?.currentPeriodEnd ?? null,
      cancelAtPeriodEnd: d.subscription?.cancelAtPeriodEnd === true,
      ...(typeof d.subscription?.stripeSubscriptionId === 'string' ? { stripeSubscriptionId: d.subscription.stripeSubscriptionId } : {})
    },
    purchasedCredits: num(d.purchasedCredits),
    ...(typeof d.stripeCustomerId === 'string' ? { stripeCustomerId: d.stripeCustomerId } : {}),
    settings: { ...DEFAULT_SETTINGS, ...(d.settings ?? {}) }
  }
}

function topUpOf(period: string, d: FirebaseFirestore.DocumentData | undefined): TopUpState {
  const t = emptyTopUp(period)
  if (!d) return t
  return { period, spentUsd: num(d.spentUsd), lastAttemptAt: num(d.lastAttemptAt), failedAt: num(d.failedAt), problem: typeof d.problem === 'string' ? d.problem : t.problem }
}

function num(v: unknown): number {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}
