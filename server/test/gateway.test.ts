import assert from 'node:assert/strict'
import http from 'node:http'
import { after, before, beforeEach, describe, it } from 'node:test'
import { createApp } from '../src/app.ts'
import { devAuth, devToken } from '../src/devAuth.ts'
import { setLogLevel } from '../src/log.ts'
import { MemoryStore, newUser, periodOf } from '../src/store.ts'

setLogLevel('error')

const KEY = 'sk-ant-api03-test-key-never-sent-to-clients'
const HAIKU = 'claude-haiku-5-5'

/** What the fake Anthropic API saw, and how it should answer next. */
const seen: { path: string; headers: http.IncomingHttpHeaders; body: any }[] = []
let reply: { status: number; usage?: { input: number; output: number }; stream?: boolean; cut?: boolean } = { status: 200 }

let upstream: http.Server
let upUrl = ''
let server: http.Server
let base = ''
let store: MemoryStore
let handler: ReturnType<typeof createApp>
let upstreamOn = true

function sse(usage: { input: number; output: number }, cut: boolean): string {
  const ev = (o: unknown): string => `event: x\ndata: ${JSON.stringify(o)}\n\n`
  let s = ev({ type: 'message_start', message: { usage: { input_tokens: usage.input, output_tokens: 1, cache_read_input_tokens: 0 } } })
  s += ev({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'x'.repeat(300) } })
  if (!cut) s += ev({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: usage.output } }) + ev({ type: 'message_stop' })
  return s
}

before(async () => {
  upstream = http.createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    seen.push({ path: req.url ?? '', headers: req.headers, body: raw ? JSON.parse(raw) : null })
    if (req.url?.startsWith('/v1/messages/count_tokens')) return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":42}')
    if (reply.status !== 200) return void res.writeHead(reply.status, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}')
    const usage = reply.usage ?? { input: 1000, output: 2000 }
    if (reply.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(sse(usage, !!reply.cut))
    } else {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ type: 'message', content: [{ type: 'text', text: 'hi' }], usage: { input_tokens: usage.input, output_tokens: usage.output } }))
    }
  })
  await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r))
  upUrl = `http://127.0.0.1:${(upstream.address() as { port: number }).port}`
  server = http.createServer((req, res) => handler(req, res))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
after(() => {
  server.close()
  upstream.close()
})

beforeEach(() => {
  seen.length = 0
  reply = { status: 200 }
  upstreamOn = true
  store = new MemoryStore()
  handler = createApp({ store, auth: devAuth(), plansTtlMs: 0, upstream: () => (upstreamOn ? { url: upUrl, key: KEY } : null) })
})

const token = (uid = 'u1', emailVerified = true) => devToken({ uid, emailVerified })

async function ask(body: Record<string, unknown>, opts: { token?: string; path?: string; header?: 'bearer' | 'x-api-key'; surface?: string } = {}) {
  const t = opts.token ?? token()
  const res = await fetch(base + (opts.path ?? '/v1/messages?beta=true'), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'anthropic-version': '2023-06-01',
      ...(opts.header === 'x-api-key' ? { 'x-api-key': t } : { authorization: `Bearer ${t}` }),
      ...(opts.surface ? { 'x-prism-surface': opts.surface } : {}),
      cookie: 'secret=1'
    },
    body: JSON.stringify(body)
  })
  const text = await res.text()
  return { status: res.status, headers: res.headers, text, json: (() => { try { return JSON.parse(text) } catch { return null } })() }
}

const msg = (extra: Record<string, unknown> = {}) => ({ model: HAIKU, max_tokens: 1000, messages: [{ role: 'user', content: 'hi' }], ...extra })
const used = (uid = 'u1') => store.usage.get(`${uid}/${periodOf(Date.now())}`) ?? 0
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`)

describe('AI gateway', () => {
  it('forwards with the server key only, and charges the reported usage', async () => {
    const r = await ask(msg(), { surface: 'dock' })
    assert.equal(r.status, 200)
    assert.equal(r.json.content[0].text, 'hi')
    const s = seen[0]
    assert.equal(s.path, '/v1/messages?beta=true')
    assert.equal(s.headers['x-api-key'], KEY)
    assert.equal(s.headers.authorization, undefined)
    assert.equal(s.headers.cookie, undefined)
    assert.ok(!r.text.includes(KEY))
    // Haiku: 1000 in × $0.10/M + 2000 out × $0.50/M = $0.0011 = 0.11 credits
    close(used(), 0.11)
    const ledger = store.ledger.get('u1')!
    assert.equal(ledger.length, 1)
    assert.equal(ledger[0].surface, 'dock')
    assert.equal(ledger[0].usage.output, 2000)
  })

  it('meters streamed answers', async () => {
    reply = { status: 200, stream: true, usage: { input: 2000, output: 4000 } }
    const r = await ask(msg({ stream: true }))
    assert.equal(r.status, 200)
    assert.match(r.headers.get('content-type') ?? '', /event-stream/)
    assert.match(r.text, /message_stop/)
    close(used(), 0.22)
  })

  it('charges an estimate when a stream ends without final usage', async () => {
    reply = { status: 200, stream: true, cut: true, usage: { input: 1000, output: 0 } }
    await ask(msg({ stream: true }))
    // 1000 in + ceil(300 chars / 3) = 100 out → $0.0001 + $0.00005
    close(used(), 0.015)
  })

  it('accepts the token as x-api-key (how Claude Code may send it)', async () => {
    assert.equal((await ask(msg(), { header: 'x-api-key' })).status, 200)
  })

  it('clamps max_tokens to the plan ceiling', async () => {
    await ask(msg({ max_tokens: 64000 }))
    assert.equal(seen[0].body.max_tokens, 8000)
  })

  it('requires a verified email', async () => {
    const r = await ask(msg(), { token: token('u1', false) })
    assert.equal(r.status, 403)
    assert.equal(r.json.type, 'error')
    assert.equal(r.json.error.code, 'email_unverified')
    assert.equal(seen.length, 0)
  })

  it('keeps Free on Haiku and refuses unknown models', async () => {
    const r = await ask(msg({ model: 'claude-opus-5-5' }))
    assert.equal(r.status, 403)
    assert.equal(r.json.error.code, 'model_not_in_plan')
    assert.equal((await ask(msg({ model: 'gpt-9' }))).json.error.code, 'model_unavailable')
    assert.equal(seen.length, 0)
  })

  it('lets Pro use Opus', async () => {
    await store.createUser({ ...newUser('p1', 'p@x.test', true), subscription: { status: 'active', plan: 'pro', currentPeriodEnd: Date.now() + 86400000, cancelAtPeriodEnd: false } })
    assert.equal((await ask(msg({ model: 'claude-opus-5-5' }), { token: token('p1') })).status, 200)
  })

  it('stops at the allowance with a billing error', async () => {
    await ask(msg())
    store.usage.set(`u1/${periodOf(Date.now())}`, 40)
    const r = await ask(msg())
    assert.equal(r.status, 402)
    assert.equal(r.json.error.type, 'billing_error')
    assert.equal(r.json.error.code, 'out_of_credits')
    assert.equal(seen.length, 1)
  })

  it('takes usage beyond the allowance from purchased credits', async () => {
    await ask(msg())
    store.users.get('u1')!.purchasedCredits = 10
    store.usage.set(`u1/${periodOf(Date.now())}`, 39.95)
    assert.equal((await ask(msg())).status, 200)
    close(store.users.get('u1')!.purchasedCredits, 10 - 0.06)
  })

  it('enforces the daily share', async () => {
    await ask(msg())
    store.daily.set(`u1/${new Date().toISOString().slice(0, 10)}`, 10) // Free: 40 × 0.25
    const r = await ask(msg())
    assert.equal(r.status, 429)
    assert.equal(r.json.error.code, 'daily_limit')
    assert.ok(Number(r.headers.get('retry-after')) > 0)
  })

  it('rate limits per minute with retry-after', async () => {
    let last: Awaited<ReturnType<typeof ask>> | undefined
    for (let i = 0; i < 31; i++) last = await ask(msg())
    assert.equal(last!.status, 429)
    // A short wait: Claude Code retries it by itself.
    assert.ok(Number(last!.headers.get('retry-after')) <= 60)
  })

  it('has an emergency switch', async () => {
    store.aiConfig = { enabled: false, message: 'Back at 5pm.' }
    const r = await ask(msg())
    assert.equal(r.status, 503)
    assert.equal(r.json.error.message, 'Back at 5pm.')
    // A long retry-after keeps Claude Code from retrying for minutes before telling the user.
    assert.ok(Number(r.headers.get('retry-after')) >= 600)
    assert.equal(seen.length, 0)
  })

  it('can switch off one model', async () => {
    store.aiConfig = { disabledModels: [HAIKU] }
    assert.equal((await ask(msg())).json.error.code, 'model_unavailable')
  })

  it('stops at the global daily budget', async () => {
    store.aiConfig = { globalDailyCredits: 1 }
    store.daily.set(`*/${new Date().toISOString().slice(0, 10)}`, 1)
    assert.equal((await ask(msg())).json.error.code, 'ai_paused')
  })

  it('answers unavailable without a provider key', async () => {
    upstreamOn = false
    assert.equal((await ask(msg())).status, 503)
  })

  it('hides a rejected provider key behind 503', async () => {
    reply = { status: 401 }
    const r = await ask(msg())
    assert.equal(r.status, 503)
    assert.equal(r.json.error.code, 'ai_unavailable')
    assert.ok(!r.text.includes('x-api-key'))
    assert.equal(used(), 0)
  })

  it('passes count_tokens through for free', async () => {
    const r = await ask(msg(), { path: '/v1/messages/count_tokens?beta=true' })
    assert.equal(r.json.input_tokens, 42)
    assert.equal(used(), 0)
  })

  it('needs a Prism sign-in', async () => {
    const r = await ask(msg(), { token: 'not-a-real-token-at-all-xxxxx' })
    assert.equal(r.status, 401)
    assert.equal(r.json.error.type, 'authentication_error')
  })

  it('shows usage history without any text', async () => {
    await ask(msg(), { surface: 'omnibar' })
    const res = await fetch(base + '/v1/usage', { headers: { authorization: `Bearer ${token()}` } })
    const u = (await res.json()) as any
    assert.equal(u.recent.length, 1)
    assert.equal(u.recent[0].surface, 'omnibar')
    assert.equal(u.recent[0].credits, 0.11)
    assert.equal(u.daily[0].credits, 0.11)
    assert.ok(!JSON.stringify(u).includes('hi'))
  })
})
