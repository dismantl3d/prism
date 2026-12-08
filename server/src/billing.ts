/**
 * Billing with Stripe: Checkout for Pro (monthly or yearly) and credit packs, the Customer Portal
 * for changing or cancelling, and webhooks that keep each account's subscription and purchased
 * credits in step. Only the webhooks write billing state; the app never reports a payment itself.
 *
 * All prices are recurring subscriptions or one-off credit packs. There are no lifetime plans.
 *
 * Automatic top-up (off unless the user turns it on and sets a monthly cap): when credits run low,
 * the smallest pack is bought with the card on file, through a Stripe invoice (so Stripe Tax and
 * receipts work as for any purchase), never past the user's cap for the month.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Caller } from './app.ts'
import { effectivePlan } from './entitlements.ts'
import { ApiError, send } from './http.ts'
import { log, uidHash } from './log.ts'
import type { Plan, PlanId } from './plans.ts'
import { periodOf, type Store, type Subscription, type SubscriptionStatus, type UserRecord } from './store.ts'
import { Stripe, StripeError, verifyWebhook } from './stripe.ts'

export interface Pack {
  id: string
  credits: number
  priceUsd: number
  stripePrice: string
}

export const DEFAULT_PACKS: Pack[] = [
  { id: 'small', credits: 600, priceUsd: 10, stripePrice: '' },
  { id: 'large', credits: 1600, priceUsd: 25, stripePrice: '' }
]

/** Packs from `config/plans.packs` (by id, same rules as plans: known fields, right types). */
export function resolvePacks(overrides: unknown, env: Record<string, string | undefined> = {}): Pack[] {
  const o = typeof overrides === 'object' && overrides !== null ? (overrides as { packs?: unknown }).packs : undefined
  const list = Array.isArray(o) ? o : []
  return DEFAULT_PACKS.map((d) => {
    const over = (list.find((p) => typeof p === 'object' && p !== null && (p as Pack).id === d.id) ?? {}) as Partial<Pack>
    const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback)
    return {
      id: d.id,
      credits: num(over.credits, d.credits),
      priceUsd: num(over.priceUsd, d.priceUsd),
      stripePrice: typeof over.stripePrice === 'string' && over.stripePrice ? over.stripePrice : env[`STRIPE_PRICE_PACK_${d.id.toUpperCase()}`] || d.stripePrice
    }
  })
}

export const publicPack = (p: Pack) => ({ id: p.id, credits: p.credits, priceUsd: p.priceUsd })

/** Automatic top-up starts when the user has fewer credits than this left. */
export const TOPUP_BELOW = 50

/** The pack automatic top-ups buy: the cheapest one on sale. */
export const topUpPack = (packs: Pack[]): Pack | undefined => packs.filter((p) => p.stripePrice).sort((a, b) => a.priceUsd - b.priceUsd)[0]

export interface BillingDeps {
  store: Store
  plans: () => Promise<Record<PlanId, Plan>>
  packs: () => Promise<Pack[]>
  account: (caller: Caller) => Promise<UserRecord>
  /** null when Stripe isn't set up: billing routes answer "not available". */
  stripe: Stripe | null
  webhookSecret: string
  /** This server's public https URL, for Checkout's return pages. */
  publicUrl: string
  automaticTax: boolean
  now: () => number
}

const STATUS: Record<string, SubscriptionStatus> = {
  active: 'active',
  trialing: 'trialing',
  past_due: 'past_due',
  unpaid: 'past_due',
  canceled: 'canceled',
  incomplete_expired: 'canceled',
  paused: 'canceled',
  incomplete: 'none'
}

type StripeSub = {
  id: string
  status: string
  customer: string
  cancel_at_period_end?: boolean
  cancel_at?: number | null
  current_period_end?: number
  metadata?: Record<string, string>
  items?: { data?: { current_period_end?: number; price?: { id?: string } }[] }
}

export function createBilling(d: BillingDeps) {
  const available = (): boolean => Boolean(d.stripe && d.webhookSecret && d.publicUrl)
  const stripe = (): Stripe => {
    if (!d.stripe || !available()) throw new ApiError(503, 'billing_unavailable', 'Payments are not available yet. Try again later.')
    return d.stripe
  }

  /** The user's Stripe customer, created the first time they buy something. */
  async function customerFor(user: UserRecord): Promise<string> {
    if (user.stripeCustomerId) return user.stripeCustomerId
    const c = await stripe().call<{ id: string }>('POST', '/v1/customers', { email: user.email, metadata: { uid: user.uid } })
    await d.store.setStripeCustomer(user.uid, c.id)
    return c.id
  }

  const returnUrl = (what: string): string => `${d.publicUrl}/billing/return?done=${what}`

  async function checkout(caller: Caller, body: Record<string, unknown>): Promise<{ url: string }> {
    if (!caller.emailVerified) throw new ApiError(403, 'email_unverified', 'Verify your email before buying anything.')
    const user = await d.account(caller)
    const s = stripe()
    if (body.kind === 'subscription') {
      const interval = body.interval === 'year' ? 'year' : 'month'
      const pro = (await d.plans()).pro
      const price = interval === 'year' ? pro.stripePriceYearly : pro.stripePriceMonthly
      if (!price) throw new ApiError(503, 'billing_unavailable', 'Pro is not on sale yet. Try again later.')
      const sub = user.subscription
      if ((sub.status === 'active' || sub.status === 'trialing' || sub.status === 'past_due') && sub.plan === 'pro') {
        throw new ApiError(409, 'already_subscribed', 'You already have Pro. Use "Manage subscription" to change it.')
      }
      const session = await s.call<{ url: string }>('POST', '/v1/checkout/sessions', {
        mode: 'subscription',
        customer: await customerFor(user),
        client_reference_id: user.uid,
        line_items: [{ price, quantity: 1 }],
        subscription_data: { metadata: { uid: user.uid, plan: 'pro' } },
        metadata: { uid: user.uid, kind: 'subscription' },
        allow_promotion_codes: true,
        ...(d.automaticTax ? { automatic_tax: { enabled: true }, customer_update: { address: 'auto' } } : {}),
        success_url: returnUrl('pro'),
        cancel_url: returnUrl('cancelled')
      })
      log('info', 'checkout started', { event: 'billing.checkout', uidHash: uidHash(user.uid) })
      return { url: session.url }
    }
    if (body.kind === 'credits') {
      const plan = (await d.plans())[effectivePlan(user, d.now())]
      if (!plan.features.buyCredits) throw new ApiError(403, 'not_in_plan', "Your plan can't buy extra credits.")
      const pack = (await d.packs()).find((p) => p.id === body.pack)
      if (!pack) throw new ApiError(400, 'bad_request', 'Unknown credit pack.')
      if (!pack.stripePrice) throw new ApiError(503, 'billing_unavailable', 'Credit packs are not on sale yet. Try again later.')
      const meta = { uid: user.uid, kind: 'credits', pack: pack.id, credits: String(pack.credits) }
      const session = await s.call<{ url: string }>('POST', '/v1/checkout/sessions', {
        mode: 'payment',
        customer: await customerFor(user),
        client_reference_id: user.uid,
        line_items: [{ price: pack.stripePrice, quantity: 1 }],
        metadata: meta,
        // With automatic top-up on, keep the card for it (Checkout tells the buyer it's saved).
        payment_intent_data: { metadata: meta, ...(user.settings.autoTopUp ? { setup_future_usage: 'off_session' } : {}) },
        ...(d.automaticTax ? { automatic_tax: { enabled: true }, customer_update: { address: 'auto' } } : {}),
        success_url: returnUrl('credits'),
        cancel_url: returnUrl('cancelled')
      })
      log('info', 'checkout started', { event: 'billing.checkout_credits', uidHash: uidHash(user.uid) })
      return { url: session.url }
    }
    throw new ApiError(400, 'bad_request', 'Choose a plan or a credit pack.')
  }

  async function portal(caller: Caller): Promise<{ url: string }> {
    const user = await d.account(caller)
    if (!user.stripeCustomerId) throw new ApiError(409, 'no_billing', "You haven't bought anything yet.")
    const session = await stripe().call<{ url: string }>('POST', '/v1/billing_portal/sessions', { customer: user.stripeCustomerId, return_url: returnUrl('manage') })
    return { url: session.url }
  }

  /** The card to charge for a top-up: the customer's default, the subscription's, or the newest saved one. */
  async function cardFor(user: UserRecord): Promise<string | null> {
    const s = stripe()
    const id = (v: unknown): string | null => (typeof v === 'string' ? v : typeof v === 'object' && v && typeof (v as { id?: unknown }).id === 'string' ? (v as { id: string }).id : null)
    const c = await s.call<{ invoice_settings?: { default_payment_method?: unknown } }>('GET', `/v1/customers/${encodeURIComponent(user.stripeCustomerId!)}`)
    const fromCustomer = id(c.invoice_settings?.default_payment_method)
    if (fromCustomer) return fromCustomer
    if (user.subscription.stripeSubscriptionId) {
      const sub = await s.call<{ default_payment_method?: unknown }>('GET', `/v1/subscriptions/${encodeURIComponent(user.subscription.stripeSubscriptionId)}`).catch(() => null)
      const fromSub = id(sub?.default_payment_method)
      if (fromSub) return fromSub
    }
    const list = await s.call<{ data?: { id: string }[] }>('GET', `/v1/customers/${encodeURIComponent(user.stripeCustomerId!)}/payment_methods?limit=1`)
    return list.data?.[0]?.id ?? null
  }

  /**
   * Called after each charged AI request. Buys the smallest pack when credits run low, if the user
   * turned automatic top-up on and it fits within their monthly cap. At most one attempt every
   * 10 minutes, and one a day after a failure (a declined card isn't retried all day).
   */
  async function autoTopUp(user: UserRecord, plan: Plan, remaining: number): Promise<void> {
    if (!user.settings.autoTopUp || !user.stripeCustomerId || !available() || !plan.features.buyCredits) return
    if (remaining >= TOPUP_BELOW) return
    const pack = topUpPack(await d.packs())
    if (!pack || pack.priceUsd > user.settings.monthlySpendCapUsd) return
    const period = periodOf(d.now())
    if (!(await d.store.reserveTopUp(user.uid, period, pack.priceUsd, user.settings.monthlySpendCapUsd, d.now()))) return
    const s = stripe()
    const meta = { uid: user.uid, kind: 'topup', pack: pack.id, credits: String(pack.credits) }
    let invoiceId = ''
    try {
      const card = await cardFor(user)
      if (!card) throw new TopUpProblem('There is no saved card. Buy a credit pack once (the card is saved for top-ups), or add one in "Manage subscription".')
      const inv = await s.call<{ id: string }>('POST', '/v1/invoices', {
        customer: user.stripeCustomerId,
        collection_method: 'charge_automatically',
        auto_advance: false,
        pending_invoice_items_behavior: 'exclude',
        description: 'Prism credits: automatic top-up',
        metadata: meta,
        ...(d.automaticTax ? { automatic_tax: { enabled: true } } : {})
      })
      invoiceId = inv.id
      await s.call('POST', '/v1/invoiceitems', {
        customer: user.stripeCustomerId,
        invoice: inv.id,
        amount: Math.round(pack.priceUsd * 100),
        currency: 'usd',
        description: `${pack.credits} Prism credits (automatic top-up)`,
        metadata: meta
      })
      await s.call('POST', `/v1/invoices/${encodeURIComponent(inv.id)}/finalize`, { auto_advance: false })
      const paid = await s.call<{ status?: string }>('POST', `/v1/invoices/${encodeURIComponent(inv.id)}/pay`, { payment_method: card, off_session: true })
      if (paid.status !== 'paid') throw new TopUpProblem('Your bank needs you to confirm the payment. Buy credits in Prism instead.')
      // The invoice.paid webhook grants the same credits under the same key: whichever comes first wins.
      await d.store.grantCredits(user.uid, pack.credits, `invoice:${inv.id}`)
      await d.store.finishTopUp(user.uid, period, { ok: true }, d.now())
      log('info', 'automatic top-up', { event: 'billing.topup', uidHash: uidHash(user.uid), count: pack.credits })
    } catch (err) {
      const problem =
        err instanceof TopUpProblem
          ? err.message
          : err instanceof StripeError && err.type === 'card_error'
            ? `Your card was declined (${err.message.replace(/\.$/, '')}). Update it in "Manage subscription".`
            : "Automatic top-up didn't work this time. It will try again tomorrow."
      if (invoiceId) await s.call('POST', `/v1/invoices/${encodeURIComponent(invoiceId)}/void`).catch(() => s.call('DELETE', `/v1/invoices/${encodeURIComponent(invoiceId)}`).catch(() => undefined))
      await d.store.finishTopUp(user.uid, period, { ok: false, amountUsd: pack.priceUsd, problem }, d.now())
      log('warn', `automatic top-up failed: ${err instanceof StripeError ? `${err.status} ${err.type}` : (err as Error).message}`, { event: 'billing.topup_failed', uidHash: uidHash(user.uid) })
    }
  }

  /** What /v1/me shows about automatic top-ups this month. */
  async function topUpInfo(user: UserRecord): Promise<{ belowCredits: number; packCredits: number; packPriceUsd: number; spentThisMonthUsd: number; problem: string }> {
    const pack = topUpPack(await d.packs())
    const t = await d.store.getTopUp(user.uid, periodOf(d.now()))
    return { belowCredits: TOPUP_BELOW, packCredits: pack?.credits ?? 0, packPriceUsd: pack?.priceUsd ?? 0, spentThisMonthUsd: t.spentUsd, problem: t.problem }
  }

  /** Credits bought (pack or top-up) behind a payment intent, for refunds. */
  async function creditsBehind(pi: string, charge: Record<string, unknown>): Promise<{ uid: string; credits: number; amount: number } | null> {
    const s = stripe()
    const intent = await s.call<{ metadata?: Record<string, string>; amount?: number }>('GET', `/v1/payment_intents/${encodeURIComponent(pi)}`)
    if (intent.metadata?.kind === 'credits' && intent.metadata.uid) return { uid: intent.metadata.uid, credits: Number(intent.metadata.credits), amount: Number(intent.amount ?? 0) }
    // A top-up was paid through an invoice: its metadata is on the invoice.
    let invoice = typeof charge.invoice === 'string' ? charge.invoice : ''
    if (!invoice) {
      const pays = await s.call<{ data?: { invoice?: unknown }[] }>('GET', `/v1/invoice_payments?payment[type]=payment_intent&payment[payment_intent]=${encodeURIComponent(pi)}&limit=1`).catch(() => null)
      const inv = pays?.data?.[0]?.invoice
      invoice = typeof inv === 'string' ? inv : typeof inv === 'object' && inv ? String((inv as { id?: string }).id ?? '') : ''
    }
    if (!invoice) return null
    const inv = await s.call<{ metadata?: Record<string, string>; total?: number }>('GET', `/v1/invoices/${encodeURIComponent(invoice)}`)
    if (inv.metadata?.kind !== 'topup' || !inv.metadata.uid) return null
    return { uid: inv.metadata.uid, credits: Number(inv.metadata.credits), amount: Number(inv.total ?? 0) }
  }

  /** Brings the account's subscription in line with Stripe's current state of it. */
  async function syncSubscription(subId: string): Promise<void> {
    const sub = await stripe().call<StripeSub>('GET', `/v1/subscriptions/${encodeURIComponent(subId)}`)
    const uid = sub.metadata?.uid || (await d.store.findUidByStripeCustomer(sub.customer))
    if (!uid) {
      log('warn', 'subscription for an unknown customer', { event: 'billing.unknown_customer' })
      return
    }
    const user = await d.store.getUser(uid)
    if (!user) return // account deleted since
    const plans = await d.plans()
    const prices = [plans.pro.stripePriceMonthly, plans.pro.stripePriceYearly].filter(Boolean)
    const priceId = sub.items?.data?.[0]?.price?.id ?? ''
    if (priceId && prices.length && !prices.includes(priceId)) log('warn', 'subscription price is not a known Pro price', { event: 'billing.unknown_price' })
    const end = sub.items?.data?.[0]?.current_period_end ?? sub.current_period_end
    const status = STATUS[sub.status] ?? 'none'
    // A newer subscription can replace an old one; never let the old one's end overwrite it.
    if (user.subscription.stripeSubscriptionId && user.subscription.stripeSubscriptionId !== sub.id && status === 'canceled' && user.subscription.status !== 'canceled') return
    const next: Subscription = {
      status,
      plan: 'pro',
      currentPeriodEnd: end ? end * 1000 : null,
      cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end || sub.cancel_at),
      stripeSubscriptionId: sub.id
    }
    await d.store.setSubscription(uid, next)
    log('info', 'subscription synced', { event: `billing.sub_${status}`, uidHash: uidHash(uid) })
  }

  async function handleEvent(ev: { id: string; type: string; data: { object: Record<string, unknown> } }): Promise<void> {
    const o = ev.data.object
    switch (ev.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        if (o.mode === 'subscription' && typeof o.subscription === 'string') return syncSubscription(o.subscription)
        if (o.mode === 'payment' && o.payment_status === 'paid') {
          const meta = (o.metadata ?? {}) as Record<string, string>
          const credits = Number(meta.credits)
          const uid = meta.uid || (typeof o.customer === 'string' ? await d.store.findUidByStripeCustomer(o.customer) : null)
          if (!uid || !(credits > 0)) {
            log('error', 'paid checkout without credits metadata', { event: 'billing.bad_session' })
            return
          }
          const added = await d.store.grantCredits(uid, credits, `checkout:${String(o.id)}`)
          if (added) log('info', 'credits added', { event: 'billing.credits', uidHash: uidHash(uid), count: credits })
        }
        return
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
      case 'customer.subscription.paused':
      case 'customer.subscription.resumed':
        return syncSubscription(String(o.id))
      case 'invoice.paid':
      case 'invoice.payment_failed': {
        const meta = (o.metadata ?? {}) as Record<string, string>
        if (meta.kind === 'topup') {
          const credits = Number(meta.credits)
          if (ev.type === 'invoice.paid' && meta.uid && credits > 0 && (await d.store.grantCredits(meta.uid, credits, `invoice:${String(o.id)}`))) {
            log('info', 'top-up credits added', { event: 'billing.topup_credits', uidHash: uidHash(meta.uid), count: credits })
          }
          return
        }
        const sub = o.subscription ?? (o.parent as { subscription_details?: { subscription?: string } } | undefined)?.subscription_details?.subscription
        if (typeof sub === 'string') return syncSubscription(sub)
        return
      }
      case 'charge.refunded': {
        // A refunded credit pack takes back the same share of its credits.
        const pi = typeof o.payment_intent === 'string' ? o.payment_intent : null
        if (!pi) return
        const bought = await creditsBehind(pi, o)
        if (!bought || !(bought.credits > 0)) return
        const { uid, credits } = bought
        const share = Math.min(1, Number(o.amount_refunded ?? 0) / Math.max(1, Number(o.amount ?? bought.amount ?? 1)))
        const back = Math.round(credits * share * 100) / 100
        if (back > 0 && (await d.store.grantCredits(uid, -back, `refund:${String(o.id)}:${String(o.amount_refunded)}`))) {
          log('info', 'credits refunded', { event: 'billing.credits_refunded', uidHash: uidHash(uid), count: back })
        }
        return
      }
      default:
        return
    }
  }

  async function webhook(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const chunks: Buffer[] = []
    let size = 0
    for await (const c of req) {
      size += (c as Buffer).length
      if (size > 1024 * 1024) throw new ApiError(413, 'bad_request', 'Too large.')
      chunks.push(c as Buffer)
    }
    const raw = Buffer.concat(chunks)
    if (!available()) throw new ApiError(503, 'billing_unavailable', 'Billing is not set up.')
    const sig = req.headers['stripe-signature']
    if (!verifyWebhook(raw, typeof sig === 'string' ? sig : undefined, d.webhookSecret, Math.floor(d.now() / 1000))) {
      log('warn', 'webhook with a bad signature', { event: 'billing.bad_signature' })
      throw new ApiError(400, 'bad_signature', 'Bad signature.')
    }
    let ev: { id: string; type: string; data: { object: Record<string, unknown> } }
    try {
      ev = JSON.parse(raw.toString('utf8'))
    } catch {
      throw new ApiError(400, 'bad_request', 'Not JSON.')
    }
    try {
      await handleEvent(ev)
    } catch (err) {
      // Stripe retries a failed delivery for days: everything above is safe to run again.
      log('error', `webhook ${ev.type} failed: ${err instanceof StripeError ? `${err.status} ${err.type}` : (err as Error).message}`, { event: 'billing.webhook_failed' })
      throw new ApiError(500, 'internal', 'Webhook failed.', undefined, true)
    }
    send(res, 200, { received: true })
  }

  /** On account deletion: deleting the Stripe customer cancels its subscriptions at once. */
  async function forget(user: UserRecord | null): Promise<void> {
    if (!user?.stripeCustomerId) return
    try {
      await stripe().call('DELETE', `/v1/customers/${encodeURIComponent(user.stripeCustomerId)}`)
    } catch (err) {
      if (err instanceof StripeError && err.status === 404) return
      throw err
    }
  }

  return { available, checkout, portal, webhook, forget, syncSubscription, autoTopUp, topUpInfo }
}

class TopUpProblem extends Error {}

/** Where Checkout and the Customer Portal send people back to: a page that says to return to Prism. */
export function returnPage(res: ServerResponse, done: string): void {
  const text =
    done === 'pro'
      ? 'Welcome to Prism Pro. Your plan is ready in Prism.'
      : done === 'credits'
        ? 'Your credits are on their way and will show in Prism in a moment.'
        : done === 'manage'
          ? 'Your changes are saved.'
          : 'Nothing was charged.'
  const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Prism</title><body style="font:16px system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;color:#1f1f1f"><main style="text-align:center;max-width:520px;padding:24px"><h1 style="font-size:22px">${text}</h1><p>You can close this tab and go back to Prism.</p></main></body>`
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer'
  })
  res.end(html)
}
