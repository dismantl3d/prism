/**
 * Plans and what they include. These are defaults: the live values come from the Firestore
 * document `config/plans` (merged over these, per plan and per field), so prices, allowances and
 * limits change without a release. Nothing in the app or the server checks a plan by name except
 * here; everything else reads an Entitlement.
 *
 * Credits: 1 credit = US$0.01 of AI cost at the provider's list price.
 */

export type PlanId = 'free' | 'pro'

export interface Plan {
  id: PlanId
  name: string
  /** Shown in the app; billing uses the Stripe price ids. */
  priceMonthlyUsd: number
  priceYearlyUsd: number
  stripePriceMonthly: string
  stripePriceYearly: string
  /** AI allowance each billing period. */
  monthlyCredits: number
  /** Model ids this plan may use (the gateway rejects the rest). */
  models: string[]
  limits: {
    /** Requests per minute through the AI gateway. */
    requestsPerMinute: number
    /** AI streams open at once. */
    concurrentRequests: number
    /** Share of the monthly allowance usable in one day (0 to 1). */
    dailyShare: number
    /** Largest max_tokens a single request may ask for. */
    maxOutputTokens: number
    scheduledFlows: number
  }
  features: {
    powerResearchPerMonth: number
    buyCredits: boolean
  }
}

const DEFAULTS: Record<PlanId, Plan> = {
  free: {
    id: 'free',
    name: 'Free',
    priceMonthlyUsd: 0,
    priceYearlyUsd: 0,
    stripePriceMonthly: '',
    stripePriceYearly: '',
    monthlyCredits: 40,
    models: ['claude-haiku-5-5'],
    limits: { requestsPerMinute: 30, concurrentRequests: 2, dailyShare: 0.25, maxOutputTokens: 8000, scheduledFlows: 3 },
    features: { powerResearchPerMonth: 1, buyCredits: true }
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    priceMonthlyUsd: 16.99,
    priceYearlyUsd: 159,
    stripePriceMonthly: '',
    stripePriceYearly: '',
    monthlyCredits: 800,
    models: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'],
    limits: { requestsPerMinute: 60, concurrentRequests: 3, dailyShare: 0.25, maxOutputTokens: 32000, scheduledFlows: 50 },
    features: { powerResearchPerMonth: 30, buyCredits: true }
  }
}

export const PLAN_IDS: PlanId[] = ['free', 'pro']

export const isPlanId = (v: unknown): v is PlanId => typeof v === 'string' && (PLAN_IDS as string[]).includes(v)

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Copies only fields that exist in the default and have the same type, so a bad override can't break a plan. */
function mergeSame<T>(base: T, over: unknown): T {
  if (!isObj(over) || !isObj(base)) return base
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) }
  for (const [k, v] of Object.entries(base as Record<string, unknown>)) {
    const o = over[k]
    if (o === undefined) continue
    if (isObj(v)) out[k] = mergeSame(v, o)
    else if (Array.isArray(v)) out[k] = Array.isArray(o) && o.every((x) => typeof x === 'string') ? o : v
    else if (typeof o === typeof v && (typeof o !== 'number' || (Number.isFinite(o) && o >= 0))) out[k] = o
  }
  return out as T
}

/** The live plans: defaults with the `config/plans` overrides applied. */
export function resolvePlans(overrides: unknown): Record<PlanId, Plan> {
  const o = isObj(overrides) ? overrides : {}
  const plans = {} as Record<PlanId, Plan>
  for (const id of PLAN_IDS) plans[id] = { ...mergeSame(DEFAULTS[id], o[id]), id }
  return plans
}

/** What a plan shows to a client: no Stripe ids. */
export function publicPlan(p: Plan): Omit<Plan, 'stripePriceMonthly' | 'stripePriceYearly'> {
  const { stripePriceMonthly: _m, stripePriceYearly: _y, ...rest } = p
  return rest
}
