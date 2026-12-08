import assert from 'node:assert/strict'
import http from 'node:http'
import { after, before, beforeEach, describe, it } from 'node:test'
import { createApp } from '../src/app.ts'
import { devAuth, devToken } from '../src/devAuth.ts'
import { setLogLevel } from '../src/log.ts'
import { MemoryStore, newUser } from '../src/store.ts'
import { formEncode, signWebhook, Stripe, verifyWebhook } from '../src/stripe.ts'

setLogLevel('error')

const WHSEC = 'whsec_test_secret'
const env = { STRIPE_PRICE_PRO_MONTHLY: 'price_pro_m', STRIPE_PRICE_PRO_YEARLY: 'price_pro_y', STRIPE_PRICE_PACK_SMALL: 'price_small', STRIPE_PRICE_PACK_LARGE: 'price_large' }

/** A stand-in for api.stripe.com: records calls and answers with canned objects. */
const calls: { method: string; path: string; body: URLSearchParams; auth?: string }[] = []
const subs = new Map<string, Record<string, unknown>>()
const intents = new Map<string, Record<string, unknown>>()
let stripeServer: http.Server
let server: http.Server
let base = ''
let store: MemoryStore
let auth: ReturnType<typeof devAuth>
let handler: ReturnType<typeof createApp>
let stripeUrl = ''
let billingOn = true

before(async () => {
  stripeServer = http.createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    calls.push({ method: req.method!, path: req.url!, body: new URLSearchParams(raw), auth: req.headers.authorization })
    const ok = (o: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(o))
    if (req.url === '/v1/customers' && req.method === 'POST') return ok({ id: `cus_${calls.length}` })
    if (req.url === '/v1/checkout/sessions') return ok({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' })
    if (req.url === '/v1/billing_portal/sessions') return ok({ url: 'https://billing.stripe.com/p/session/1' })
    const sub = /^\/v1\/subscriptions\/(.+)$/.exec(req.url!)
    if (sub) return subs.has(sub[1]) ? ok(subs.get(sub[1])) : res.writeHead(404).end('{"error":{"type":"invalid_request_error","message":"No such subscription"}}')
    const pi = /^\/v1\/payment_intents\/(.+)$/.exec(req.url!)
    if (pi) return ok(intents.get(pi[1]) ?? {})
    if (req.method === 'DELETE' && req.url!.startsWith('/v1/customers/')) return ok({ deleted: true })
    res.writeHead(404).end('{}')
  })
  await new Promise<void>((r) => stripeServer.listen(0, '127.0.0.1', r))
  stripeUrl = `http://127.0.0.1:${(stripeServer.address() as { port: number }).port}`
  server = http.createServer((req, res) => handler(req, res))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
after(() => {
  server.close()
  stripeServer.close()
})

beforeEach(() => {
  calls.length = 0
  subs.clear()
  intents.clear()
  billingOn = true
  store = new MemoryStore()
  auth = devAuth()
  handler = createApp({
    store,
    auth,
    plansTtlMs: 0,
    env,
    billing: billingOn ? { stripe: new Stripe('sk_test_fake', fetch, stripeUrl), webhookSecret: WHSEC, publicUrl: 'https://api.prism.test' } : undefined
  })
})

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
  })
  const text = await res.text()
  let body: any = text
  try {
    body = JSON.parse(text)
  } catch {
    /* html */
  }
  return { status: res.status, body, headers: res.headers }
}

async function hook(event: unknown, sig?: string) {
  const raw = JSON.stringify(event)
  const res = await fetch(base + '/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': sig ?? signWebhook(raw, WHSEC) }, body: raw })
  return res.status
}

const tok = (uid = 'u1', emailVerified = true) => devToken({ uid, emailVerified })
const DAY = 86_400_000

describe('Stripe helpers', () => {
  it('form-encodes nested params', () => {
    assert.deepEqual(formEncode({ mode: 'payment', line_items: [{ price: 'p', quantity: 1 }], metadata: { uid: 'u 1' }, skip: undefined }), [
      'mode=payment',
      'line_items%5B0%5D%5Bprice%5D=p',
      'line_items%5B0%5D%5Bquantity%5D=1',
      'metadata%5Buid%5D=u%201'
    ])
  })

  it('verifies webhook signatures and refuses replays', () => {
    const raw = '{"id":"evt_1"}'
    const now = Math.floor(Date.now() / 1000)
    assert.ok(verifyWebhook(Buffer.from(raw), signWebhook(raw, WHSEC, now), WHSEC, now))
    assert.ok(!verifyWebhook(Buffer.from(raw), signWebhook(raw, 'whsec_other', now), WHSEC, now))
    assert.ok(!verifyWebhook(Buffer.from(raw + ' '), signWebhook(raw, WHSEC, now), WHSEC, now))
    assert.ok(!verifyWebhook(Buffer.from(raw), signWebhook(raw, WHSEC, now - 400), WHSEC, now))
    assert.ok(!verifyWebhook(Buffer.from(raw), undefined, WHSEC, now))
  })
})

describe('billing', () => {
  it('lists packs and says billing is on', async () => {
    const r = await call('GET', '/v1/plans')
    assert.equal(r.body.billing.available, true)
    assert.deepEqual(r.body.billing.packs, [
      { id: 'small', credits: 600, priceUsd: 10 },
      { id: 'large', credits: 1600, priceUsd: 25 }
    ])
    assert.ok(!JSON.stringify(r.body).includes('price_'))
  })

  it('starts a Pro checkout with one Stripe customer per account', async () => {
    const r = await call('POST', '/v1/billing/checkout', { token: tok(), body: { kind: 'subscription', interval: 'year' } })
    assert.equal(r.status, 200)
    assert.equal(r.body.url, 'https://checkout.stripe.com/c/pay/cs_1')
    const session = calls.find((c) => c.path === '/v1/checkout/sessions')!
    assert.equal(session.auth, 'Bearer sk_test_fake')
    assert.equal(session.body.get('mode'), 'subscription')
    assert.equal(session.body.get('line_items[0][price]'), 'price_pro_y')
    assert.equal(session.body.get('subscription_data[metadata][uid]'), 'u1')
    assert.equal(session.body.get('success_url'), 'https://api.prism.test/billing/return?done=pro')
    await call('POST', '/v1/billing/checkout', { token: tok(), body: { kind: 'subscription' } })
    assert.equal(calls.filter((c) => c.path === '/v1/customers').length, 1)
    assert.equal(calls.filter((c) => c.path === '/v1/checkout/sessions')[1].body.get('line_items[0][price]'), 'price_pro_m')
  })

  it('sells credit packs with the credits in the metadata', async () => {
    const r = await call('POST', '/v1/billing/checkout', { token: tok(), body: { kind: 'credits', pack: 'large' } })
    assert.equal(r.status, 200)
    const s = calls.find((c) => c.path === '/v1/checkout/sessions')!.body
    assert.equal(s.get('mode'), 'payment')
    assert.equal(s.get('line_items[0][price]'), 'price_large')
    assert.equal(s.get('payment_intent_data[metadata][credits]'), '1600')
    assert.equal((await call('POST', '/v1/billing/checkout', { token: tok(), body: { kind: 'credits', pack: 'huge' } })).status, 400)
  })

  it('needs a verified email to buy', async () => {
    const r = await call('POST', '/v1/billing/checkout', { token: tok('u1', false), body: { kind: 'subscription' } })
    assert.equal(r.status, 403)
    assert.equal(calls.length, 0)
  })

  it("won't sell Pro twice", async () => {
    await store.createUser({ ...newUser('u1', 'a@x.test', true), subscription: { status: 'active', plan: 'pro', currentPeriodEnd: Date.now() + DAY, cancelAtPeriodEnd: false } })
    assert.equal((await call('POST', '/v1/billing/checkout', { token: tok(), body: { kind: 'subscription' } })).body.error.code, 'already_subscribed')
  })

  it('opens the customer portal once there is a customer', async () => {
    assert.equal((await call('POST', '/v1/billing/portal', { token: tok() })).status, 409)
    await call('POST', '/v1/billing/checkout', { token: tok(), body: { kind: 'subscription' } })
    const r = await call('POST', '/v1/billing/portal', { token: tok() })
    assert.equal(r.body.url, 'https://billing.stripe.com/p/session/1')
  })

  it('refuses unsigned or forged webhooks', async () => {
    const ev = { id: 'evt_x', type: 'checkout.session.completed', data: { object: {} } }
    assert.equal(await hook(ev, 't=1,v1=00'), 400)
    assert.equal(await hook(ev, signWebhook(JSON.stringify(ev), 'whsec_wrong')), 400)
  })

  it('adds paid credits exactly once', async () => {
    await store.createUser(newUser('u1', 'a@x.test', true))
    const ev = {
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_9', mode: 'payment', payment_status: 'paid', customer: 'cus_1', metadata: { uid: 'u1', kind: 'credits', credits: '600' } } }
    }
    assert.equal(await hook(ev), 200)
    assert.equal(await hook({ ...ev, id: 'evt_2' }), 200) // the same session reported again
    assert.equal(store.users.get('u1')!.purchasedCredits, 600)
    const me = (await call('GET', '/v1/me', { token: tok() })).body
    assert.equal(me.entitlement.usage.creditsRemaining, 640)
  })

  it('does not add credits for unpaid sessions', async () => {
    await store.createUser(newUser('u1', 'a@x.test', true))
    await hook({ id: 'e', type: 'checkout.session.completed', data: { object: { id: 'cs_8', mode: 'payment', payment_status: 'unpaid', metadata: { uid: 'u1', credits: '600' } } } })
    assert.equal(store.users.get('u1')!.purchasedCredits, 0)
  })

  it('takes back refunded credits', async () => {
    await store.createUser({ ...newUser('u1', 'a@x.test', true), purchasedCredits: 600 })
    intents.set('pi_1', { amount: 1000, metadata: { uid: 'u1', kind: 'credits', credits: '600' } })
    const ev = { id: 'evt_r', type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_1', amount: 1000, amount_refunded: 500 } } }
    assert.equal(await hook(ev), 200)
    assert.equal(await hook({ ...ev, id: 'evt_r2' }), 200)
    assert.equal(store.users.get('u1')!.purchasedCredits, 300)
  })

  it('turns on Pro from the subscription, and keeps it until a cancelled period ends', async () => {
    const end = Math.floor((Date.now() + 30 * DAY) / 1000)
    await store.createUser({ ...newUser('u1', 'a@x.test', true), stripeCustomerId: 'cus_1' })
    subs.set('sub_1', { id: 'sub_1', status: 'active', customer: 'cus_1', items: { data: [{ current_period_end: end, price: { id: 'price_pro_m' } }] }, metadata: {} })
    assert.equal(await hook({ id: 'e1', type: 'customer.subscription.created', data: { object: { id: 'sub_1' } } }), 200)
    let me = (await call('GET', '/v1/me', { token: tok() })).body
    assert.equal(me.entitlement.plan.id, 'pro')
    assert.equal(me.entitlement.usage.creditsIncluded, 800)
    assert.equal(me.entitlement.subscription.currentPeriodEnd, end * 1000)

    subs.set('sub_1', { ...subs.get('sub_1'), cancel_at_period_end: true })
    await hook({ id: 'e2', type: 'customer.subscription.updated', data: { object: { id: 'sub_1' } } })
    me = (await call('GET', '/v1/me', { token: tok() })).body
    assert.equal(me.entitlement.subscription.cancelAtPeriodEnd, true)
    assert.equal(me.entitlement.plan.id, 'pro')

    subs.set('sub_1', { ...subs.get('sub_1'), status: 'canceled', items: { data: [{ current_period_end: Math.floor((Date.now() - DAY) / 1000) }] } })
    await hook({ id: 'e3', type: 'customer.subscription.deleted', data: { object: { id: 'sub_1' } } })
    me = (await call('GET', '/v1/me', { token: tok() })).body
    assert.equal(me.entitlement.plan.id, 'free')
  })

  it('marks a failed renewal past due, with a grace period', async () => {
    await store.createUser({ ...newUser('u1', 'a@x.test', true), stripeCustomerId: 'cus_1' })
    subs.set('sub_2', { id: 'sub_2', status: 'past_due', customer: 'cus_1', current_period_end: Math.floor(Date.now() / 1000), metadata: { uid: 'u1' } })
    await hook({ id: 'e4', type: 'invoice.payment_failed', data: { object: { subscription: 'sub_2' } } })
    const me = (await call('GET', '/v1/me', { token: tok() })).body
    assert.equal(me.entitlement.subscription.status, 'past_due')
    assert.equal(me.entitlement.subscription.inGrace, true)
    assert.equal(me.entitlement.plan.id, 'pro')
  })

  it('asks Stripe to retry when it fails mid-way', async () => {
    await store.createUser(newUser('u1', 'a@x.test', true))
    assert.equal(await hook({ id: 'e5', type: 'customer.subscription.updated', data: { object: { id: 'sub_missing' } } }), 500)
  })

  it('deletes the Stripe customer with the account', async () => {
    await call('POST', '/v1/billing/checkout', { token: tok(), body: { kind: 'subscription' } })
    assert.equal((await call('DELETE', '/v1/me', { token: tok() })).status, 200)
    assert.ok(calls.some((c) => c.method === 'DELETE' && c.path === '/v1/customers/cus_1'))
    assert.equal(store.users.size, 0)
  })

  it('shows a page to return to Prism', async () => {
    const r = await call('GET', '/billing/return?done=credits')
    assert.equal(r.status, 200)
    assert.match(r.body, /go back to Prism/)
    assert.match(r.headers.get('content-security-policy') ?? '', /default-src 'none'/)
  })
})

describe('billing off', () => {
  it('says payments are unavailable', async () => {
    handler = createApp({ store, auth, plansTtlMs: 0 })
    assert.equal((await call('GET', '/v1/plans')).body.billing.available, false)
    const r = await call('POST', '/v1/billing/checkout', { token: tok(), body: { kind: 'subscription' } })
    assert.equal(r.status, 503)
    assert.equal(r.body.error.code, 'billing_unavailable')
  })
})
