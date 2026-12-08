/**
 * Model prices (US$ per million tokens, provider list price) and how a response's usage turns into
 * credits. 1 credit = US$0.01. Defaults here; `config/ai.prices` in Firestore overrides per model,
 * so a price change is a config edit. A model with no price is refused, never served for free.
 */

export interface ModelPrice {
  input: number
  output: number
  cacheWrite5m: number
  cacheWrite1h: number
  cacheRead: number
  /** Above this many prompt tokens a request bills at `longMultiplier` times every rate. */
  longThreshold?: number
  longMultiplier?: number
}

export const DEFAULT_PRICES: Record<string, ModelPrice> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite5m: 0.125, cacheWrite1h: 0.2, cacheRead: 0.01, longThreshold: 100_000, longMultiplier: 5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1 },
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2 }
}

/** US$ per web search (server tool). */
export const WEB_SEARCH_USD = 0.01

export interface TokenUsage {
  input: number
  output: number
  cacheWrite5m: number
  cacheWrite1h: number
  cacheRead: number
  webSearches: number
}

export const emptyUsage = (): TokenUsage => ({ input: 0, output: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0, webSearches: 0 })

export function mergePrices(overrides: unknown): Record<string, ModelPrice> {
  const out: Record<string, ModelPrice> = { ...DEFAULT_PRICES }
  if (typeof overrides !== 'object' || !overrides) return out
  for (const [model, p] of Object.entries(overrides as Record<string, unknown>)) {
    if (typeof p !== 'object' || !p) continue
    const q = p as Record<string, unknown>
    const num = (k: string): number | undefined => (typeof q[k] === 'number' && Number.isFinite(q[k]) && (q[k] as number) >= 0 ? (q[k] as number) : undefined)
    const base = out[model]
    const input = num('input') ?? base?.input
    const output = num('output') ?? base?.output
    if (input === undefined || output === undefined) continue // a new model needs at least both rates
    out[model] = {
      input,
      output,
      cacheWrite5m: num('cacheWrite5m') ?? base?.cacheWrite5m ?? input * 1.25,
      cacheWrite1h: num('cacheWrite1h') ?? base?.cacheWrite1h ?? input * 2,
      cacheRead: num('cacheRead') ?? base?.cacheRead ?? input * 0.1,
      longThreshold: num('longThreshold') ?? base?.longThreshold,
      longMultiplier: num('longMultiplier') ?? base?.longMultiplier
    }
  }
  return out
}

/** Credits for one response. */
export function creditsFor(price: ModelPrice, u: TokenUsage): number {
  const prompt = u.input + u.cacheRead + u.cacheWrite5m + u.cacheWrite1h
  const m = price.longThreshold && price.longMultiplier && prompt > price.longThreshold ? price.longMultiplier : 1
  const usd =
    (m * (u.input * price.input + u.output * price.output + u.cacheWrite5m * price.cacheWrite5m + u.cacheWrite1h * price.cacheWrite1h + u.cacheRead * price.cacheRead)) / 1e6 +
    u.webSearches * WEB_SEARCH_USD
  return usd * 100
}

/** A cautious credit estimate before the response exists (all input uncached). */
export function estimateCredits(price: ModelPrice, inputTokens: number, outputTokens: number): number {
  return creditsFor(price, { ...emptyUsage(), input: inputTokens, output: outputTokens })
}
