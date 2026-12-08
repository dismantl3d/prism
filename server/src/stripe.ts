/**
 * The few Stripe calls Prism needs, over Stripe's REST API (no SDK), and webhook signature checks.
 * The secret key comes from Secret Manager through the environment and is only ever sent to Stripe.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

export class StripeError extends Error {
  status: number
  type: string
  constructor(status: number, type: string, message: string) {
    super(message)
    this.status = status
    this.type = type
  }
}

type Value = string | number | boolean | undefined | Params | (string | Params)[]
interface Params {
  [key: string]: Value
}

/** Stripe's form encoding: nested objects and arrays as a[b][0][c]=… */
export function formEncode(params: Params, prefix = ''): string[] {
  const out: string[] = []
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue
    const key = prefix ? `${prefix}[${k}]` : k
    if (Array.isArray(v)) {
      v.forEach((item, i) => {
        if (typeof item === 'object') out.push(...formEncode(item, `${key}[${i}]`))
        else out.push(`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(item)}`)
      })
    } else if (typeof v === 'object') out.push(...formEncode(v, key))
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`)
  }
  return out
}

export class Stripe {
  private key: string
  private fetchImpl: typeof fetch
  private base: string
  constructor(key: string, fetchImpl: typeof fetch = fetch, base = 'https://api.stripe.com') {
    this.key = key
    this.fetchImpl = fetchImpl
    this.base = base
  }

  async call<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'DELETE', path: string, params?: Params): Promise<T> {
    const body = params && method === 'POST' ? formEncode(params).join('&') : undefined
    const res = await this.fetchImpl(`${this.base}${path}`, {
      method,
      headers: { authorization: `Bearer ${this.key}`, ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
      body,
      signal: AbortSignal.timeout(20_000)
    })
    const data = (await res.json().catch(() => ({}))) as { error?: { type?: string; message?: string } }
    if (!res.ok) throw new StripeError(res.status, data.error?.type ?? 'api_error', data.error?.message ?? `Stripe answered ${res.status}`)
    return data as T
  }
}

/** Seconds a webhook signature stays valid (Stripe's own default). */
export const WEBHOOK_TOLERANCE = 300

/**
 * Checks a `Stripe-Signature` header: `t=<unix>,v1=<hex hmac>[,v1=…]`, where the HMAC-SHA256 of
 * `<t>.<raw body>` uses the endpoint's signing secret. Rejects old timestamps (replays).
 */
export function verifyWebhook(raw: Buffer, header: string | undefined, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  if (!header || !secret) return false
  let t = 0
  const sigs: string[] = []
  for (const part of header.split(',')) {
    const [k, v] = part.split('=', 2)
    if (k === 't') t = Number(v)
    else if (k === 'v1' && v) sigs.push(v)
  }
  if (!t || !sigs.length || Math.abs(nowSeconds - t) > WEBHOOK_TOLERANCE) return false
  const expected = createHmac('sha256', secret).update(`${t}.`).update(raw).digest()
  return sigs.some((s) => {
    const got = Buffer.from(s, 'hex')
    return got.length === expected.length && timingSafeEqual(got, expected)
  })
}

/** For tests and local runs: a valid signature header for a body. */
export function signWebhook(raw: string, secret: string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')}`
}
