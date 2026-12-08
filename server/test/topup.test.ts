import assert from 'node:assert/strict'
import http from 'node:http'
import { after, before, beforeEach, describe, it } from 'node:test'
import { crossed } from '../src/alerts.ts'
import { createApp } from '../src/app.ts'
import { devAuth, devToken } from '../src/devAuth.ts'
import { setLogLevel } from '../src/log.ts'
import { MemoryStore, newUser, nextTopUp, emptyTopUp, periodOf, TOPUP_FAILED_RETRY_MS } from '../src/store.ts'
import { signWebhook, Stripe } from '../src/stripe.ts'

setLogLevel('error')

const WHSEC = 'whsec_test_secret'
const env = { STRIPE_PRICE_PRO_MONTHLY: 'price_pro_m', STRIPE_PRICE_PRO_YEARLY: 'price_pro_y', STRIPE_PRICE_PACK_SMALL: 'price_small', STRIPE_PRICE_PACK_LARGE: 'price_large' }
const HAIKU = 'claude-haiku-5-5'

const calls: { method: string; path: string; body: URLSearchParams }[] = []
let declineCard = false
let savedCard: string | null = 'pm_card'
let upstream: http.Server
let stripeServer: http.Server
let server: http.Server
let base = ''
let upUrl = ''
let stripeUrl = ''
let store: MemoryStore
let handler: ReturnType<typeof createApp>

before(async () => {
  upstream = http.createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'message', content: [], usage: { input_tokens: 1000, output_tokens: 2000 } }))
  })
  stripeServer = http.createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    calls.push({ method: req.method!, path: req.url!, body: new URLSearchParams(raw) })
    const ok = (o: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(o))
    const url = req.url!
    if (req.method === 'GET' && url === '/v1/customers/cus_1') return ok({ id: 'cus_1', invoice_settings: { default_payment_method: null } })
    if (url.startsWith('/v1/customers/cus_1/payment_methods')) return ok({ data: savedCard ? [{ id: savedCard }] : [] })
    if (url === '/v1/checkout/sessions') return ok({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' })
    if (url === '/v1/invoices') return ok({ id: 'in_1', status: 'draft' })
    if (url === '/v1/invoiceitems') return ok({ id: 'ii_1' })
    if (url === '/v1/invoices/in_1/finalize') return ok({ id: 'in_1', status: 'open' })
    if (url === '/v1/invoices/in_1/pay') {
      if (declineCard) return res.writeHead(402, { 'content-type': 'application/json' }).end('{"error":{"type":"card_error","message":"Your card has insufficient funds."}}')
      return ok({ id: 'in_1', status: 'paid' })
    }
    if (url === '/v1/invoices/in_1/void') return ok({ id: 'in_1', status: 'void' })
    if (url.startsWith('/v1/payment_intents/')) return ok({ id: 'pi_1', metadata: {}, amount: 1000 })
    if (url.startsWith('/v1/invoice_payments')) return ok({ data: [{ invoice: 'in_1' }] })
    if (req.method === 'GET' && url === '/v1/invoices/in_1') return ok({ id: 'in_1', total: 1000, metadata: { uid: 'u1', kind: 'topup', pack: 'small', credits: '600' } })
    res.writeHead(404).end('{}')
  })
  for (const s of [upstream, stripeServer]) await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  upUrl = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`
  stripeUrl = `http://127.0.0.1:${(stripeServer.address() as { port: number }).port}`
  server = http.createServer((req, res) => handler(req, res))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
after(() => {
  for (const s of [server, upstream, stripeServer]) s.close()
})

beforeEach(() => {
  calls.length = 0
  declineCard = false
  savedCard = 'pm_card'
  store = new MemoryStore()
  handler = createApp({
    store,
    auth: devAuth(),
    plansTtlMs: 0,
    env,
    alertEmails: true,
    upstream: () => ({ url: upUrl, key: 'sk-ant-test' }),
    billing: { stripe: new Stripe('sk_test_fake', fetch, stripeUrl), webhookSecret: WHSEC, publicUrl: 'https://api.prism.test' }
  })
})

/** A free account with the given credits used this month, bought credits and settings. */
function account(used: number, purchased: number, settings: Record<string, unknown> = {}) {
  const u = newUser('u1', 'u1@example.test', true)
  u.purchasedCredits = purchased
  u.stripeCustomerId = 'cus_1'
  Object.assign(u.settings, settings)
  store.users.set('u1', u)
  store.usage.set(`u1/${periodOf(Date.now())}`, used)
}

async function ask() {
  const res = await fetch(`${base}/v1/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${devToken({ uid: 'u1' })}` },
    body: JSON.stringify({ model: HAIKU, max_tokens: 1000, messages: [{ role: 'user', content: 'hi' }] })
  })
  await res.text()
  return res
}

/** The after-charge steps run once the reply has gone out: wait for them. */
async function until(cond: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 10))
  assert.ok(cond(), 'timed out')
}
const settle = () => new Promise((r) => setTimeout(r, 150))

async function me() {
  const r = await fetch(`${base}/v1/me`, { headers: { authorization: `Bearer ${devToken({ uid: 'u1' })}` } })
  return (await r.json()) as any
}

describe('usage alerts', () => {
  it('finds the levels a charge crosses', () => {
    assert.deepEqual(crossed(0, 10, 40), [])
    assert.deepEqual(crossed(31, 2, 40), [80])
    assert.deepEqual(crossed(31, 20, 40), [80, 100])
    assert.deepEqual(crossed(33, 2, 40), [])
    assert.deepEqual(crossed(5, 5, 0), [])
  })

  it('emails once per level per month, and sends credit headers to the app', async () => {
    account(31.99, 0)
    const res = await ask()
    assert.equal(res.headers.get('x-prism-credits-included'), '40')
    assert.equal(res.headers.get('x-prism-credits-used'), '31.99')
    await until(() => store.mail.length === 1)
    assert.equal(store.mail[0].to, 'u1@example.test')
    assert.match(store.mail[0].subject, /80%/)
    store.usage.set(`u1/${periodOf(Date.now())}`, 31.99) // cross 80 % again
    await ask()
    await settle()
    assert.equal(store.mail.length, 1)
  })

  it('sends nothing when the user turned alerts off', async () => {
    account(31.99, 0, { usageAlerts: false })
    await ask()
    await settle()
    assert.equal(store.mail.length, 0)
  })
})

describe('automatic top-up', () => {
  it('limits attempts by the cap, every 10 minutes, and a day after a failure', () => {
    const t0 = emptyTopUp('2026-12')
    assert.equal(nextTopUp(t0, 10, 5, 1e12), null)
    const t1 = nextTopUp(t0, 10, 20, 1e12)!
    assert.equal(t1.spentUsd, 10)
    assert.equal(nextTopUp(t1, 10, 20, 1e12 + 60_000), null)
    assert.equal(nextTopUp(t1, 10, 20, 1e12 + 11 * 60_000)!.spentUsd, 20)
    assert.equal(nextTopUp(t1, 20, 20, 1e12 + 11 * 60_000), null)
    const failed = { ...t0, failedAt: 1e12 }
    assert.equal(nextTopUp(failed, 10, 20, 1e12 + 3600_000), null)
    assert.ok(nextTopUp(failed, 10, 20, 1e12 + TOPUP_FAILED_RETRY_MS + 1))
  })

  it('buys the small pack with the saved card when credits run low', async () => {
    account(40, 10, { autoTopUp: true, monthlySpendCapUsd: 10 })
    await ask()
    await until(() => (store.users.get('u1')?.purchasedCredits ?? 0) > 500)
    const inv = calls.find((c) => c.path === '/v1/invoices')!
    assert.equal(inv.body.get('customer'), 'cus_1')
    assert.equal(inv.body.get('metadata[kind]'), 'topup')
    assert.equal(calls.find((c) => c.path === '/v1/invoiceitems')!.body.get('amount'), '1000')
    const pay = calls.find((c) => c.path === '/v1/invoices/in_1/pay')!
    assert.equal(pay.body.get('payment_method'), 'pm_card')
    assert.equal(pay.body.get('off_session'), 'true')
    const m = await me()
    assert.equal(m.billing.topUp.spentThisMonthUsd, 10)
    assert.equal(m.billing.topUp.problem, '')

    // The cap is used up: no second top-up this month.
    store.users.get('u1')!.purchasedCredits = 5
    calls.length = 0
    await ask()
    await settle()
    assert.equal(calls.filter((c) => c.path === '/v1/invoices').length, 0)

    // invoice.paid for the same invoice doesn't add the credits again.
    const before = store.users.get('u1')!.purchasedCredits
    const raw = JSON.stringify({ id: 'evt_1', type: 'invoice.paid', data: { object: { id: 'in_1', metadata: { uid: 'u1', kind: 'topup', credits: '600' } } } })
    const r = await fetch(`${base}/stripe/webhook`, { method: 'POST', headers: { 'stripe-signature': signWebhook(raw, WHSEC) }, body: raw })
    assert.equal(r.status, 200)
    assert.equal(store.users.get('u1')!.purchasedCredits, before)
  })

  it("does nothing when it's off, the cap is below a pack, or credits aren't low", async () => {
    for (const [used, purchased, settings] of [
      [40, 10, { autoTopUp: false, monthlySpendCapUsd: 50 }],
      [40, 10, { autoTopUp: true, monthlySpendCapUsd: 5 }],
      [0, 100, { autoTopUp: true, monthlySpendCapUsd: 50 }]
    ] as const) {
      account(used, purchased, settings)
      await ask()
    }
    await settle()
    assert.equal(calls.length, 0)
  })

  it('reports a declined card, voids the invoice and gives the amount back to the cap', async () => {
    declineCard = true
    account(40, 10, { autoTopUp: true, monthlySpendCapUsd: 10 })
    await ask()
    await until(() => calls.some((c) => c.path === '/v1/invoices/in_1/void'))
    await settle()
    const m = await me()
    assert.match(m.billing.topUp.problem, /declined.*insufficient funds/)
    assert.equal(m.billing.topUp.spentThisMonthUsd, 0)
    assert.ok(store.users.get('u1')!.purchasedCredits < 10)
  })

  it('says so when there is no saved card', async () => {
    savedCard = null
    account(40, 10, { autoTopUp: true, monthlySpendCapUsd: 10 })
    await ask()
    await until(() => store.topUps.get(`u1/${periodOf(Date.now())}`)?.problem !== undefined && store.topUps.get(`u1/${periodOf(Date.now())}`)!.problem !== '')
    assert.match(store.topUps.get(`u1/${periodOf(Date.now())}`)!.problem, /no saved card/)
    assert.ok(!calls.some((c) => c.path === '/v1/invoices'))
  })

  it('takes back the credits of a refunded top-up', async () => {
    account(0, 600)
    const raw = JSON.stringify({ id: 'evt_2', type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_1', amount: 1000, amount_refunded: 1000 } } })
    const r = await fetch(`${base}/stripe/webhook`, { method: 'POST', headers: { 'stripe-signature': signWebhook(raw, WHSEC) }, body: raw })
    assert.equal(r.status, 200)
    assert.equal(store.users.get('u1')!.purchasedCredits, 0)
  })

  it('saves the card at checkout only when automatic top-up is on', async () => {
    const buy = async () => {
      calls.length = 0
      await fetch(`${base}/v1/billing/checkout`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${devToken({ uid: 'u1' })}` }, body: JSON.stringify({ kind: 'credits', pack: 'small' }) })
      return calls.find((c) => c.path === '/v1/checkout/sessions')?.body.get('payment_intent_data[setup_future_usage]')
    }
    account(0, 0, { autoTopUp: false })
    assert.equal(await buy(), null)
    account(0, 0, { autoTopUp: true, monthlySpendCapUsd: 10 })
    assert.equal(await buy(), 'off_session')
  })
})
