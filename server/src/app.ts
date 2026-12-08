import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { createAlerts } from './alerts.ts'
import { entitlement } from './entitlements.ts'
import { createBilling, publicPack, resolvePacks, returnPage, type Pack } from './billing.ts'
import { createGateway, type Upstream } from './gateway.ts'
import { ApiError, bearer, clientIp, readJson, send, sendError } from './http.ts'
import { log, uidHash } from './log.ts'
import { PLAN_IDS, publicPlan, resolvePlans, type Plan, type PlanId } from './plans.ts'
import { RateLimiter } from './rateLimit.ts'
import { newUser, periodOf, type Store, type UserSettings } from './store.ts'
import type { Stripe } from './stripe.ts'

/** Who a verified token belongs to. */
export interface Caller {
  uid: string
  email: string
  emailVerified: boolean
  /** When the user last entered their password or signed in with Google (seconds since epoch). */
  authTime: number
}

/** Firebase Auth in production (firestore.ts); a fake in tests. */
export interface Auth {
  /** Verifies an ID token, including that it wasn't revoked and the user isn't disabled. */
  verify(token: string): Promise<Caller>
  /** Ends every session: refresh tokens stop working, ID tokens are rejected from now on. */
  revokeSessions(uid: string): Promise<void>
  deleteUser(uid: string): Promise<void>
}

export interface AppOptions {
  store: Store
  auth: Auth
  /** Plans cache lifetime. */
  plansTtlMs?: number
  /** Where AI requests go; null turns the gateway off. */
  upstream?: () => Upstream | null
  fetch?: typeof fetch
  now?: () => number
  /** Stripe; leave out to turn billing off. */
  billing?: { stripe: Stripe | null; webhookSecret: string; publicUrl: string; automaticTax?: boolean }
  /** STRIPE_PRICE_* defaults for price ids not set in config/plans. */
  env?: Record<string, string | undefined>
  /** Queue usage-alert emails for the Firebase "Trigger Email" extension (ALERT_EMAILS=1). */
  alertEmails?: boolean
}

/** Deleting an account needs a sign-in this recent, so a stolen session can't do it. */
export const RECENT_AUTH_SECONDS = 5 * 60

type Handler = (ctx: { req: IncomingMessage; res: ServerResponse; caller?: Caller }) => Promise<void>

/** Routes with their own rate limits (the AI gateway). */
const OWN_LIMITS = new Set(['POST /v1/messages', 'POST /v1/messages/count_tokens', 'POST /stripe/webhook'])

export function createApp(opts: AppOptions): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const { store, auth } = opts
  const now = opts.now ?? Date.now
  const perUser = new RateLimiter(60, 60_000)
  const perIp = new RateLimiter(120, 60_000)
  let plansCache: { at: number; plans: Record<PlanId, Plan>; packs: Pack[] } | undefined
  const env = opts.env ?? {}

  async function load(): Promise<NonNullable<typeof plansCache>> {
    if (plansCache && now() - plansCache.at < (opts.plansTtlMs ?? 60_000)) return plansCache
    let overrides: Record<string, unknown> = {}
    try {
      const o = await store.getPlanOverrides()
      if (typeof o === 'object' && o) overrides = o as Record<string, unknown>
    } catch (err) {
      log('error', `plan config unreadable: ${(err as Error).message}`) // fall back to the defaults
    }
    // Stripe price ids may come from the deploy's environment; config/plans wins when it sets them.
    const pro = { stripePriceMonthly: env.STRIPE_PRICE_PRO_MONTHLY || undefined, stripePriceYearly: env.STRIPE_PRICE_PRO_YEARLY || undefined, ...(overrides.pro as object) }
    plansCache = { at: now(), plans: resolvePlans({ ...overrides, pro }), packs: resolvePacks(overrides, env) }
    return plansCache
  }
  const plans = async (): Promise<Record<PlanId, Plan>> => (await load()).plans
  const packs = async (): Promise<Pack[]> => (await load()).packs

  /** The caller's record, created on first sight and kept in step with their token. */
  async function account(caller: Caller) {
    let user = await store.getUser(caller.uid)
    if (!user) {
      user = await store.createUser(newUser(caller.uid, caller.email, caller.emailVerified, now()))
      log('info', 'account created', { event: 'account.created', uidHash: uidHash(caller.uid) })
    } else if (user.email !== caller.email || user.emailVerified !== caller.emailVerified) {
      await store.updateUser(caller.uid, { email: caller.email, emailVerified: caller.emailVerified })
      user = { ...user, email: caller.email, emailVerified: caller.emailVerified }
    }
    return user
  }

  const billing = createBilling({
    store,
    plans,
    packs,
    account,
    stripe: opts.billing?.stripe ?? null,
    webhookSecret: opts.billing?.webhookSecret ?? '',
    publicUrl: (opts.billing?.publicUrl ?? '').replace(/\/+$/, ''),
    automaticTax: Boolean(opts.billing?.automaticTax),
    now
  })
  const alerts = createAlerts({ store, mail: Boolean(opts.alertEmails), now })
  const gateway = createGateway({
    store,
    plans,
    account,
    upstream: opts.upstream ?? (() => null),
    now,
    fetch: opts.fetch,
    afterCharge: async (user, plan, usedBefore, credits, remaining) => {
      await Promise.all([alerts(user, plan, usedBefore, credits), billing.autoTopUp(user, plan, remaining)])
    }
  })
  const billingInfo = async () => ({ available: billing.available(), packs: (await packs()).filter((p) => p.stripePrice).map(publicPack) })

  const routes: Record<string, { auth: boolean; run: Handler }> = {
    'POST /v1/messages': { auth: true, run: ({ req, res, caller }) => gateway(req, res, caller!, false) },
    'POST /v1/messages/count_tokens': { auth: true, run: ({ req, res, caller }) => gateway(req, res, caller!, true) },

    'GET /v1/usage': {
      auth: true,
      run: async ({ res, caller }) => {
        await account(caller!)
        const [recent, daily] = await Promise.all([store.listLedger(caller!.uid, 50), store.listDaily(caller!.uid, 31)])
        send(res, 200, {
          daily: daily.map((d) => ({ day: d.day, credits: round3(d.credits) })),
          recent: recent.map((e) => ({ at: e.at, model: e.model, surface: e.surface, credits: round3(e.credits), inputTokens: e.usage.input + e.usage.cacheRead + e.usage.cacheWrite5m + e.usage.cacheWrite1h, outputTokens: e.usage.output, status: e.status }))
        })
      }
    },

    'GET /healthz': { auth: false, run: async ({ res }) => send(res, 200, { ok: true }) },

    'POST /v1/billing/checkout': {
      auth: true,
      run: async ({ req, res, caller }) => send(res, 200, await billing.checkout(caller!, await readJson(req)))
    },
    'POST /v1/billing/portal': { auth: true, run: async ({ res, caller }) => send(res, 200, await billing.portal(caller!)) },
    'POST /stripe/webhook': { auth: false, run: ({ req, res }) => billing.webhook(req, res) },
    'GET /billing/return': {
      auth: false,
      run: async ({ req, res }) => returnPage(res, new URL(req.url ?? '/', 'http://x').searchParams.get('done') ?? '')
    },

    'GET /v1/plans': {
      auth: false,
      run: async ({ res }) => {
        const p = await plans()
        send(res, 200, { plans: PLAN_IDS.map((id) => publicPlan(p[id])), billing: await billingInfo() })
      }
    },

    'GET /v1/me': {
      auth: true,
      run: async ({ res, caller }) => {
        const user = await account(caller!)
        const usage = await store.getUsage(user.uid, periodOf(now()))
        send(res, 200, {
          account: { uid: user.uid, email: user.email, emailVerified: user.emailVerified, createdAt: user.createdAt },
          entitlement: entitlement(user, await plans(), usage, now()),
          settings: user.settings,
          billing: { ...(await billingInfo()), customer: Boolean(user.stripeCustomerId), topUp: await billing.topUpInfo(user) }
        })
      }
    },

    'PATCH /v1/me/settings': {
      auth: true,
      run: async ({ req, res, caller }) => {
        const user = await account(caller!)
        const settings = { ...user.settings, ...validSettings(await readJson(req)) }
        await store.updateUser(user.uid, { settings })
        send(res, 200, { settings })
      }
    },

    'GET /v1/me/export': {
      auth: true,
      run: async ({ res, caller }) => {
        await account(caller!)
        send(res, 200, { exportedAt: new Date(now()).toISOString(), ...(await store.exportUser(caller!.uid)) })
      }
    },

    'POST /v1/me/sign-out-everywhere': {
      auth: true,
      run: async ({ res, caller }) => {
        await auth.revokeSessions(caller!.uid)
        log('info', 'sessions revoked', { event: 'account.revoked', uidHash: uidHash(caller!.uid) })
        send(res, 200, { ok: true })
      }
    },

    'DELETE /v1/me': {
      auth: true,
      run: async ({ res, caller }) => {
        if (now() / 1000 - caller!.authTime > RECENT_AUTH_SECONDS) {
          throw new ApiError(403, 'reauth_required', 'For your security, sign in again, then delete your account.')
        }
        // Stop billing first: deleting the Stripe customer cancels any subscription at once.
        try {
          await billing.forget(await store.getUser(caller!.uid))
        } catch (err) {
          log('error', `could not delete Stripe customer: ${(err as Error).message}`, { event: 'billing.forget_failed', uidHash: uidHash(caller!.uid) })
          throw new ApiError(503, 'billing_busy', "We couldn't cancel your subscription just now, so nothing was deleted. Try again in a few minutes.")
        }
        await store.deleteUser(caller!.uid)
        await auth.deleteUser(caller!.uid)
        log('info', 'account deleted', { event: 'account.deleted', uidHash: uidHash(caller!.uid) })
        send(res, 200, { ok: true })
      }
    }
  }

  return async (req, res) => {
    const started = now()
    const requestId = randomUUID()
    const path = (req.url ?? '/').split('?')[0]
    const key = `${req.method} ${path}`
    let status = 500
    let caller: Caller | undefined
    try {
      // Only the Prism app (and its main process, which sends no Origin) talks to this API.
      if (req.headers.origin) throw new ApiError(403, 'forbidden', 'Browsers cannot call the Prism API.')
      const route = routes[key]
      if (!route) {
        const known = Object.keys(routes).some((k) => k.endsWith(` ${path}`))
        throw known ? new ApiError(405, 'bad_request', 'Method not allowed.') : new ApiError(404, 'not_found', 'Not found.')
      }
      if (!OWN_LIMITS.has(key) && perIp.hit(clientIp(req)) > 0) throw new ApiError(429, 'rate_limited', 'Too many requests. Wait a minute and try again.')
      if (route.auth) {
        const token = bearer(req)
        if (!token) throw new ApiError(401, 'unauthenticated', 'Sign in to Prism first.')
        try {
          caller = await auth.verify(token)
        } catch {
          throw new ApiError(401, 'unauthenticated', 'Your Prism session ended. Sign in again.')
        }
        if (!OWN_LIMITS.has(key) && perUser.hit(caller.uid) > 0) throw new ApiError(429, 'rate_limited', 'Too many requests. Wait a minute and try again.')
      }
      await route.run({ req, res, caller })
      status = res.statusCode
    } catch (err) {
      const e = err instanceof ApiError ? err : new ApiError(500, 'internal', 'Something went wrong on our side. Try again in a moment.')
      if (!(err instanceof ApiError)) log('error', `unhandled: ${(err as Error)?.stack ?? String(err)}`, { route: key, requestId })
      status = e.status
      if (!res.headersSent) sendError(res, e)
    } finally {
      log(status >= 500 ? 'error' : 'info', 'request', {
        route: key,
        status,
        ms: now() - started,
        requestId,
        ...(caller ? { uidHash: uidHash(caller.uid) } : {})
      })
    }
  }
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000

/** Accepts only known settings with the right types and ranges. */
export function validSettings(body: Record<string, unknown>): Partial<UserSettings> {
  const out: Partial<UserSettings> = {}
  for (const [k, v] of Object.entries(body)) {
    switch (k) {
      case 'usageAlerts':
      case 'autoTopUp':
      case 'productEmails':
        if (typeof v !== 'boolean') throw new ApiError(400, 'bad_request', `${k} must be true or false.`)
        out[k] = v
        break
      case 'monthlySpendCapUsd':
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 500) throw new ApiError(400, 'bad_request', 'The monthly spending cap must be between $0 and $500.')
        out.monthlySpendCapUsd = Math.round(v * 100) / 100
        break
      default:
        throw new ApiError(400, 'bad_request', `Unknown setting: ${k}`)
    }
  }
  return out
}
