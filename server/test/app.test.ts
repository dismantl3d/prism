import assert from 'node:assert/strict'
import http from 'node:http'
import { after, before, beforeEach, describe, it } from 'node:test'
import { createApp } from '../src/app.ts'
import { devAuth, devToken } from '../src/devAuth.ts'
import { effectivePlan } from '../src/entitlements.ts'
import { setLogLevel } from '../src/log.ts'
import { resolvePlans } from '../src/plans.ts'
import { MemoryStore, newUser, periodOf } from '../src/store.ts'

setLogLevel('error')

let store: MemoryStore
let auth: ReturnType<typeof devAuth>
let base = ''
let server: http.Server

before(async () => {
  server = http.createServer((req, res) => handler(req, res))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
after(() => server.close())

let handler: ReturnType<typeof createApp>
beforeEach(() => {
  store = new MemoryStore()
  auth = devAuth()
  handler = createApp({ store, auth, plansTtlMs: 0 })
})

async function call(method: string, path: string, opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...opts.headers
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
  })
  return { status: res.status, body: (await res.json()) as any }
}

describe('public routes', () => {
  it('health check', async () => {
    assert.deepEqual((await call('GET', '/healthz')).body, { ok: true })
  })

  it('lists plans without Stripe ids', async () => {
    const r = await call('GET', '/v1/plans')
    assert.equal(r.status, 200)
    assert.deepEqual(r.body.plans.map((p: any) => p.id), ['free', 'pro'])
    assert.equal(r.body.plans[1].priceMonthlyUsd, 16.99)
    assert.ok(!('stripePriceMonthly' in r.body.plans[1]))
  })

  it('applies plan overrides from config, ignoring bad values', async () => {
    store.planOverrides = { pro: { monthlyCredits: 1000, priceMonthlyUsd: 'free!', limits: { requestsPerMinute: -5 } }, evil: { monthlyCredits: 1e9 } }
    const pro = (await call('GET', '/v1/plans')).body.plans[1]
    assert.equal(pro.monthlyCredits, 1000)
    assert.equal(pro.priceMonthlyUsd, 16.99)
    assert.equal(pro.limits.requestsPerMinute, 60)
    assert.equal((await call('GET', '/v1/plans')).body.plans.length, 2)
  })

  it('404 and 405', async () => {
    assert.equal((await call('GET', '/nope')).status, 404)
    assert.equal((await call('POST', '/v1/plans', { body: {} })).status, 405)
  })

  it('rejects browser requests (Origin header)', async () => {
    const r = await call('GET', '/v1/plans', { headers: { origin: 'https://evil.example' } })
    assert.equal(r.status, 403)
  })
})

describe('authentication', () => {
  it('requires a token', async () => {
    const r = await call('GET', '/v1/me')
    assert.equal(r.status, 401)
    assert.equal(r.body.error.code, 'unauthenticated')
  })

  it('rejects a bad token', async () => {
    assert.equal((await call('GET', '/v1/me', { token: 'not-a-real-token-at-all-xyz' })).status, 401)
  })

  it('rejects tokens after sign-out everywhere', async () => {
    const token = devToken({ uid: 'u1' })
    assert.equal((await call('POST', '/v1/me/sign-out-everywhere', { token })).status, 200)
    assert.equal((await call('GET', '/v1/me', { token })).status, 401)
  })
})

describe('/v1/me', () => {
  it('creates the account on first call, on the Free plan', async () => {
    const r = await call('GET', '/v1/me', { token: devToken({ uid: 'u1', email: 'a@b.test' }) })
    assert.equal(r.status, 200)
    assert.equal(r.body.account.email, 'a@b.test')
    assert.equal(r.body.entitlement.plan.id, 'free')
    assert.equal(r.body.entitlement.usage.creditsIncluded, 40)
    assert.equal(r.body.entitlement.usage.creditsRemaining, 40)
    assert.equal(r.body.settings.autoTopUp, false)
    assert.equal(store.users.size, 1)
  })

  it('keeps email and verification in step with the token', async () => {
    await call('GET', '/v1/me', { token: devToken({ uid: 'u1', email: 'a@b.test', emailVerified: false }) })
    const r = await call('GET', '/v1/me', { token: devToken({ uid: 'u1', email: 'a@b.test', emailVerified: true }) })
    assert.equal(r.body.account.emailVerified, true)
    assert.equal(store.users.get('u1')!.emailVerified, true)
  })

  it('reports usage and purchased credits', async () => {
    await store.createUser({ ...newUser('u1', 'a@b.test', true), purchasedCredits: 100 })
    store.usage.set(`u1/${periodOf(Date.now())}`, 55.5)
    const u = (await call('GET', '/v1/me', { token: devToken({ uid: 'u1', email: 'a@b.test' }) })).body.entitlement.usage
    assert.equal(u.creditsUsed, 55.5)
    assert.equal(u.creditsRemaining, 100) // included allowance used up, packs remain
  })

  it("only shows each user's own data", async () => {
    await call('PATCH', '/v1/me/settings', { token: devToken({ uid: 'u1' }), body: { usageAlerts: false } })
    const other = await call('GET', '/v1/me', { token: devToken({ uid: 'u2' }) })
    assert.equal(other.body.account.uid, 'u2')
    assert.equal(other.body.settings.usageAlerts, true)
  })
})

describe('settings', () => {
  const token = devToken({ uid: 'u1' })
  it('updates known settings', async () => {
    const r = await call('PATCH', '/v1/me/settings', { token, body: { monthlySpendCapUsd: 20.456, productEmails: true } })
    assert.equal(r.status, 200)
    assert.equal(r.body.settings.monthlySpendCapUsd, 20.46)
    assert.equal(store.users.get('u1')!.settings.productEmails, true)
  })
  it('rejects unknown settings, wrong types and out-of-range caps', async () => {
    assert.equal((await call('PATCH', '/v1/me/settings', { token, body: { plan: 'pro' } })).status, 400)
    assert.equal((await call('PATCH', '/v1/me/settings', { token, body: { autoTopUp: 'yes' } })).status, 400)
    assert.equal((await call('PATCH', '/v1/me/settings', { token, body: { monthlySpendCapUsd: 5000 } })).status, 400)
  })
  it('cannot change the plan or credits through settings', async () => {
    await call('PATCH', '/v1/me/settings', { token, body: { subscription: { plan: 'pro', status: 'active' } } })
    assert.equal(store.users.get('u1')!.subscription.status, 'none')
  })
  it('rejects non-JSON and oversized bodies', async () => {
    const res = await fetch(base + '/v1/me/settings', { method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'text/plain' }, body: 'x' })
    assert.equal(res.status, 415)
    assert.equal((await call('PATCH', '/v1/me/settings', { token, body: { pad: 'x'.repeat(20_000) } })).status, 413)
  })
})

describe('export and delete', () => {
  it('exports the user’s data', async () => {
    const r = await call('GET', '/v1/me/export', { token: devToken({ uid: 'u1', email: 'a@b.test' }) })
    assert.equal(r.status, 200)
    assert.equal(r.body.user.email, 'a@b.test')
  })

  it('needs a recent sign-in to delete', async () => {
    const stale = devToken({ uid: 'u1', authTime: Math.floor(Date.now() / 1000) - 3600 })
    await call('GET', '/v1/me', { token: stale })
    const r = await call('DELETE', '/v1/me', { token: stale })
    assert.equal(r.status, 403)
    assert.equal(r.body.error.code, 'reauth_required')
    assert.ok(store.users.has('u1'))
  })

  it('deletes data and the sign-in', async () => {
    const token = devToken({ uid: 'u1' })
    await call('GET', '/v1/me', { token })
    store.usage.set(`u1/${periodOf(Date.now())}`, 3)
    assert.equal((await call('DELETE', '/v1/me', { token })).status, 200)
    assert.equal(store.users.size, 0)
    assert.equal(store.usage.size, 0)
    assert.ok(auth.deleted.has('u1'))
    assert.equal((await call('GET', '/v1/me', { token })).status, 401)
  })
})

describe('rate limits', () => {
  it('limits each user to 60 requests a minute', async () => {
    const token = devToken({ uid: 'u1' })
    for (let i = 0; i < 60; i++) assert.equal((await call('GET', '/v1/me', { token })).status, 200)
    const r = await call('GET', '/v1/me', { token })
    assert.equal(r.status, 429)
    assert.equal(r.body.error.code, 'rate_limited')
  })
})

describe('effective plan', () => {
  const plans = resolvePlans({})
  const day = 86400_000
  const now = Date.UTC(2027, 0, 15)
  const sub = (status: any, end: number | null) => ({ ...newUser('u', 'e', true), subscription: { status, plan: 'pro' as const, currentPeriodEnd: end, cancelAtPeriodEnd: false } })
  it('follows subscription status', () => {
    assert.equal(effectivePlan(sub('active', now + day), now), 'pro')
    assert.equal(effectivePlan(sub('none', null), now), 'free')
    assert.equal(effectivePlan(sub('canceled', now + day), now), 'pro') // paid until period end
    assert.equal(effectivePlan(sub('canceled', now - day), now), 'free')
    assert.equal(effectivePlan(sub('past_due', now - 3 * day), now), 'pro') // grace period
    assert.equal(effectivePlan(sub('past_due', now - 8 * day), now), 'free')
    assert.ok(plans.pro.monthlyCredits > plans.free.monthlyCredits)
  })
})
