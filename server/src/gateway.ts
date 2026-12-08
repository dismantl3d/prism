/**
 * The AI gateway: speaks Anthropic's Messages API, so Claude Code (inside Prism) can use it as its
 * base URL. For each request it checks the account, plan, model, credits, daily and global budgets
 * and rate limits, forwards to Anthropic with Prism's own key (which never leaves the server),
 * streams the answer back unchanged, and charges what the response actually used.
 *
 * Nothing from the conversation is stored or logged: only the model, token counts and credits.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import type { Caller } from './app.ts'
import { ApiError } from './http.ts'
import { log, uidHash } from './log.ts'
import type { Plan, PlanId } from './plans.ts'
import { creditsFor, emptyUsage, estimateCredits, mergePrices, type ModelPrice, type TokenUsage } from './pricing.ts'
import { RateLimiter } from './rateLimit.ts'
import { dayOf, overflow, periodOf, type AiConfig, type Store, type UserRecord } from './store.ts'
import { effectivePlan } from './entitlements.ts'

export const MAX_AI_BODY = 32 * 1024 * 1024

export interface Upstream {
  /** e.g. https://api.anthropic.com */
  url: string
  /** The provider key, from Secret Manager through the environment. */
  key: string
}

export interface GatewayDeps {
  store: Store
  plans: () => Promise<Record<PlanId, Plan>>
  account: (caller: Caller) => Promise<UserRecord>
  upstream: () => Upstream | null
  now: () => number
  fetch?: typeof fetch
  /**
   * After a request is charged: usage alerts and automatic top-ups. `remaining` is what the user
   * has left afterwards (included plus bought). Errors are logged, never shown to the user.
   */
  afterCharge?: (user: UserRecord, plan: Plan, usedBefore: number, credits: number, remaining: number) => Promise<void>
}

/** Request headers passed on to the provider. Everything else (cookies, auth) is dropped. */
const FORWARD_HEADERS = ['anthropic-version', 'anthropic-beta', 'content-type', 'accept']

const EXTRA_HEADROOM_CREDITS = 0.05

export function createGateway(d: GatewayDeps) {
  const fetchImpl = d.fetch ?? fetch
  const perMinute = new Map<PlanId, RateLimiter>()
  const inFlight = new Map<string, number>()
  /** Credits held by requests still running, per user (this instance). */
  const held = new Map<string, number>()
  let aiCache: { at: number; cfg: AiConfig; prices: Record<string, ModelPrice> } | undefined
  let globalCache: { at: number; day: string; credits: number } | undefined

  async function aiConfig(): Promise<{ cfg: AiConfig; prices: Record<string, ModelPrice> }> {
    if (aiCache && d.now() - aiCache.at < 30_000) return aiCache
    const cfg = await d.store.getAiConfig()
    aiCache = { at: d.now(), cfg, prices: mergePrices(cfg.prices) }
    return aiCache
  }

  async function globalUsed(day: string): Promise<number> {
    if (globalCache && globalCache.day === day && d.now() - globalCache.at < 30_000) return globalCache.credits
    globalCache = { at: d.now(), day, credits: await d.store.getGlobalDailyCredits(day) }
    return globalCache.credits
  }

  async function readBody(req: IncomingMessage): Promise<Buffer> {
    const chunks: Buffer[] = []
    let size = 0
    for await (const c of req) {
      size += (c as Buffer).length
      if (size > MAX_AI_BODY) throw new ApiError(413, 'bad_request', 'That request is too large (32 MB at most, including attachments).')
      chunks.push(c as Buffer)
    }
    return Buffer.concat(chunks)
  }

  return async function handle(req: IncomingMessage, res: ServerResponse, caller: Caller, countOnly: boolean): Promise<void> {
    const now = d.now()
    const { cfg, prices } = await aiConfig()
    if (!cfg.enabled) throw new ApiError(503, 'ai_paused', cfg.message || "Prism's AI is paused for maintenance. Try again a little later.")
    const up = d.upstream()
    if (!up) throw new ApiError(503, 'ai_paused', "Prism's AI isn't available right now. Try again a little later.")
    if (!caller.emailVerified) throw new ApiError(403, 'email_unverified', 'Verify your email to use Prism AI: open Settings → Prism account.')

    const user = await d.account(caller)
    const plans = await d.plans()
    const plan = plans[effectivePlan(user, now)]

    const raw = await readBody(req)
    let body: Record<string, unknown>
    try {
      body = JSON.parse(raw.toString('utf8')) as Record<string, unknown>
    } catch {
      throw new ApiError(400, 'bad_request', 'That request is not valid JSON.')
    }
    const model = typeof body.model === 'string' ? body.model : ''
    const price = prices[model]
    if (!price || cfg.disabledModels.includes(model)) throw new ApiError(400, 'model_unavailable', `The model ${model || '(none)'} isn't available in Prism. Pick another in Settings → Claude account.`)
    if (!plan.models.includes(model)) {
      throw new ApiError(403, 'model_not_in_plan', `${prettyModel(model)} isn't included in the ${plan.name} plan. Choose Haiku in Settings → Claude account, or upgrade to Pro.`)
    }

    // count_tokens costs nothing and returns no model output: pass it straight through.
    if (countOnly) {
      await forward(res, up, req, raw, null)
      return
    }

    // Limits: per-minute, concurrent, daily, global.
    const limiter = perMinute.get(plan.id) ?? perMinute.set(plan.id, new RateLimiter(plan.limits.requestsPerMinute, 60_000)).get(plan.id)!
    const wait = limiter.hit(caller.uid, now)
    if (wait > 0) throw new ApiError(429, 'rate_limited', 'Prism AI is getting a lot of requests from you. Wait a few seconds and try again.', Math.ceil(wait / 1000), true)
    if ((inFlight.get(caller.uid) ?? 0) >= plan.limits.concurrentRequests) {
      throw new ApiError(429, 'rate_limited', `Your plan runs ${plan.limits.concurrentRequests} AI requests at a time. Wait for one to finish.`, 2, true)
    }

    // Clamp the output budget to the plan's ceiling.
    const askedMax = typeof body.max_tokens === 'number' && body.max_tokens > 0 ? body.max_tokens : plan.limits.maxOutputTokens
    const maxTokens = Math.min(askedMax, plan.limits.maxOutputTokens)
    let payload = raw
    if (maxTokens !== askedMax) {
      body.max_tokens = maxTokens
      payload = Buffer.from(JSON.stringify(body))
    }

    const usage = await d.store.getUsage(caller.uid, periodOf(now))
    const remaining = Math.max(0, plan.monthlyCredits - usage.creditsUsed) + user.purchasedCredits - (held.get(caller.uid) ?? 0)
    // A conservative guess at the prompt: ~3.5 bytes per token, images and PDFs counted by size too.
    const inputGuess = Math.ceil(raw.length / 3.5)
    const minimum = estimateCredits(price, inputGuess, 0) + EXTRA_HEADROOM_CREDITS
    if (remaining <= 0) {
      throw new ApiError(402, 'out_of_credits', `You've used all your Prism AI credits${plan.id === 'free' ? ' for this month' : ''}. Buy more or upgrade in Settings → Prism account.`)
    }
    if (remaining < minimum) {
      throw new ApiError(402, 'out_of_credits', `This request needs about ${minimum.toFixed(1)} credits and you have ${remaining.toFixed(1)} left. Buy more in Settings → Prism account.`)
    }
    const daily = await d.store.getDailyCredits(caller.uid, dayOf(now))
    const dailyCap = Math.max(5, plan.monthlyCredits * plan.limits.dailyShare) + user.purchasedCredits
    if (daily >= dailyCap) throw new ApiError(429, 'daily_limit', "You've reached today's AI limit for your plan. It resets at midnight UTC.", 3600)
    if (cfg.globalDailyCredits > 0 && (await globalUsed(dayOf(now))) >= cfg.globalDailyCredits) {
      log('error', 'global daily AI budget reached', { event: 'ai.global_budget' })
      throw new ApiError(503, 'ai_paused', 'Prism AI is very busy today. Try again later.', 600)
    }

    // Hold the most this request could cost (within what's left) while it runs.
    const hold = Math.min(remaining, estimateCredits(price, inputGuess, maxTokens))
    held.set(caller.uid, (held.get(caller.uid) ?? 0) + hold)
    inFlight.set(caller.uid, (inFlight.get(caller.uid) ?? 0) + 1)
    const meter = { usage: emptyUsage(), model, streamedChars: 0, sawStop: false }
    let status: 'ok' | 'error' | 'cancelled' = 'ok'
    try {
      // The app shows its own usage alerts from these (credits before this request).
      const info = {
        'x-prism-credits-remaining': String(Math.round(remaining * 100) / 100),
        'x-prism-credits-included': String(plan.monthlyCredits),
        'x-prism-credits-used': String(Math.round(usage.creditsUsed * 100) / 100)
      }
      status = await forward(res, up, req, payload, meter, info)
    } finally {
      held.set(caller.uid, Math.max(0, (held.get(caller.uid) ?? 0) - hold))
      inFlight.set(caller.uid, Math.max(0, (inFlight.get(caller.uid) ?? 1) - 1))
      // A stream cut short never reports its final output count: estimate from the text sent.
      if (!meter.sawStop) meter.usage.output = Math.max(meter.usage.output, Math.ceil(meter.streamedChars / 3))
      const credits = creditsFor(price, meter.usage)
      if (credits > 0) {
        const entry = { id: randomUUID(), at: d.now(), model, usage: meter.usage, credits, surface: surfaceOf(req), status }
        const recorded = await d.store.recordUsage(caller.uid, entry, plan.monthlyCredits).catch((err: Error) => {
          // Never lose a charge silently: this line is what an operator reconciles from.
          log('error', `usage not recorded: ${err.message}`, { event: 'ai.unrecorded', uidHash: uidHash(caller.uid), model, count: Math.round(credits * 1000) })
          return null
        })
        if (recorded && d.afterCharge) {
          const { usedBefore } = recorded
          const left = Math.max(0, plan.monthlyCredits - usedBefore - credits) + Math.max(0, user.purchasedCredits - overflow(usedBefore, credits, plan.monthlyCredits))
          await d.afterCharge(user, plan, usedBefore, credits, left).catch((err: Error) => log('error', `after-charge step failed: ${err.message}`, { event: 'ai.after_charge_failed', uidHash: uidHash(caller.uid) }))
        }
        if (credits > 100) log('warn', 'large AI request', { event: 'ai.large', uidHash: uidHash(caller.uid), model, count: Math.round(credits) })
      }
    }
  }

  /** Sends the request to the provider and streams the reply back, metering usage as it passes. */
  async function forward(res: ServerResponse, up: Upstream, req: IncomingMessage, payload: Buffer, meter: { usage: TokenUsage; streamedChars: number; sawStop: boolean } | null, info: Record<string, string> = {}): Promise<'ok' | 'error' | 'cancelled'> {
    const headers: Record<string, string> = { 'x-api-key': up.key }
    for (const h of FORWARD_HEADERS) {
      const v = req.headers[h]
      if (typeof v === 'string') headers[h] = v
    }
    headers['anthropic-version'] ??= '2023-06-01'
    const abort = new AbortController()
    const onClose = (): void => abort.abort()
    res.on('close', onClose)
    const query = (req.url ?? '').includes('?') ? `?${(req.url ?? '').split('?')[1]}` : ''
    const path = (req.url ?? '').split('?')[0]
    let upRes: Response
    try {
      upRes = await fetchImpl(`${up.url}${path}${query}`, { method: 'POST', headers, body: payload, signal: abort.signal })
    } catch (err) {
      res.off('close', onClose)
      if (abort.signal.aborted) return 'cancelled'
      log('error', `upstream unreachable: ${(err as Error).message}`, { event: 'ai.upstream_down' })
      throw new ApiError(503, 'ai_unavailable', 'Prism AI is having trouble reaching Claude. Try again in a moment.', 5, true)
    }
    if (upRes.status === 401 || upRes.status === 403) {
      // Our key, not the user's: never tell the client to sign in again.
      log('error', `upstream refused Prism's key (${upRes.status})`, { event: 'ai.key_rejected', status: upRes.status })
      await upRes.body?.cancel()
      res.off('close', onClose)
      throw new ApiError(503, 'ai_unavailable', 'Prism AI is temporarily unavailable. Try again later.', 60)
    }
    const out: Record<string, string> = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...info }
    for (const h of ['content-type', 'request-id', 'retry-after']) {
      const v = upRes.headers.get(h)
      if (v) out[h] = v
    }
    res.writeHead(upRes.status, out)
    if (!upRes.body) {
      res.end()
      res.off('close', onClose)
      return upRes.ok ? 'ok' : 'error'
    }
    const sse = /text\/event-stream/.test(upRes.headers.get('content-type') ?? '')
    const parser = meter ? (sse ? sseMeter(meter) : jsonMeter(meter)) : null
    try {
      for await (const chunk of Readable.fromWeb(upRes.body as never)) {
        parser?.push(chunk as Buffer)
        if (!res.write(chunk)) await new Promise<void>((r) => res.once('drain', r))
      }
      parser?.end()
      res.end()
      return upRes.ok ? 'ok' : 'error'
    } catch {
      parser?.end()
      if (!res.writableEnded) res.end()
      return 'cancelled'
    } finally {
      res.off('close', onClose)
    }
  }
}

type Meter = { usage: TokenUsage; streamedChars: number; sawStop: boolean }

function applyUsage(m: Meter, u: Record<string, unknown> | undefined, final: boolean): void {
  if (!u) return
  const n = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)
  const cc = (u.cache_creation ?? {}) as Record<string, unknown>
  const w5 = n(cc.ephemeral_5m_input_tokens)
  const w1 = n(cc.ephemeral_1h_input_tokens)
  const wAll = n(u.cache_creation_input_tokens)
  if (n(u.input_tokens) !== undefined) m.usage.input = n(u.input_tokens)!
  if (w5 !== undefined || w1 !== undefined) {
    m.usage.cacheWrite5m = w5 ?? 0
    m.usage.cacheWrite1h = w1 ?? 0
  } else if (wAll !== undefined) m.usage.cacheWrite5m = wAll
  if (n(u.cache_read_input_tokens) !== undefined) m.usage.cacheRead = n(u.cache_read_input_tokens)!
  // message_delta's output_tokens is the running total for the message.
  if (n(u.output_tokens) !== undefined) m.usage.output = n(u.output_tokens)!
  const st = (u.server_tool_use ?? {}) as Record<string, unknown>
  if (n(st.web_search_requests) !== undefined) m.usage.webSearches = n(st.web_search_requests)!
  if (final) m.sawStop = true
}

/** Reads usage out of an Anthropic event stream without changing it. */
export function sseMeter(m: Meter) {
  let buf = ''
  const line = (l: string): void => {
    if (!l.startsWith('data:')) return
    let ev: Record<string, unknown>
    try {
      ev = JSON.parse(l.slice(5).trim()) as Record<string, unknown>
    } catch {
      return
    }
    if (ev.type === 'message_start') applyUsage(m, (ev.message as { usage?: Record<string, unknown> })?.usage, false)
    else if (ev.type === 'message_delta') applyUsage(m, ev.usage as Record<string, unknown>, true)
    else if (ev.type === 'content_block_delta') {
      const delta = ev.delta as { text?: string; partial_json?: string; thinking?: string } | undefined
      m.streamedChars += (delta?.text ?? delta?.partial_json ?? delta?.thinking ?? '').length
    }
  }
  return {
    push(chunk: Buffer): void {
      buf += chunk.toString('utf8')
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        line(buf.slice(0, i).replace(/\r$/, ''))
        buf = buf.slice(i + 1)
      }
    },
    end(): void {
      if (buf) line(buf)
      buf = ''
    }
  }
}

/** Reads usage from a non-streaming JSON reply. */
export function jsonMeter(m: Meter) {
  const chunks: Buffer[] = []
  return {
    push(chunk: Buffer): void {
      chunks.push(chunk)
    },
    end(): void {
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { usage?: Record<string, unknown> }
        applyUsage(m, data.usage, true)
      } catch {
        /* an error body: nothing to charge */
      }
    }
  }
}

function surfaceOf(req: IncomingMessage): string {
  const s = String(req.headers['x-prism-surface'] ?? '')
  return /^[a-z-]{1,24}$/.test(s) ? s : 'app'
}

function prettyModel(id: string): string {
  const m = /^claude-(haiku|sonnet|opus)-/.exec(id)
  return m ? m[1][0].toUpperCase() + m[1].slice(1) : id
}
