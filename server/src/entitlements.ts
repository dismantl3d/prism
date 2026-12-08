import { publicPlan, type Plan, type PlanId } from './plans.ts'
import { periodOf, type UserRecord, type Usage } from './store.ts'

/** Days a failed renewal keeps paid features while the card is retried. */
export const GRACE_DAYS = 7

/** The plan a user actually has right now, from their subscription state. */
export function effectivePlan(user: UserRecord, now = Date.now()): PlanId {
  const s = user.subscription
  if (s.status === 'none' || !s.currentPeriodEnd) return 'free'
  if (s.status === 'active' || s.status === 'trialing') return s.plan
  if (s.status === 'past_due') return now < s.currentPeriodEnd + GRACE_DAYS * 86400_000 ? s.plan : 'free'
  // Canceled: keeps what was paid for until the period ends.
  return now < s.currentPeriodEnd ? s.plan : 'free'
}

export interface Entitlement {
  plan: ReturnType<typeof publicPlan>
  subscription: UserRecord['subscription'] & { inGrace: boolean }
  usage: {
    period: string
    creditsUsed: number
    creditsIncluded: number
    creditsPurchased: number
    /** Included credits left this period plus purchased credits. */
    creditsRemaining: number
  }
}

/** Everything the app needs to show the plan and gate features. The gateway enforces the same numbers. */
export function entitlement(user: UserRecord, plans: Record<PlanId, Plan>, usage: Usage, now = Date.now()): Entitlement {
  const plan = plans[effectivePlan(user, now)]
  const s = user.subscription
  const included = plan.monthlyCredits
  const fromIncluded = Math.max(0, included - usage.creditsUsed)
  return {
    plan: publicPlan(plan),
    subscription: { ...s, inGrace: s.status === 'past_due' && effectivePlan(user, now) !== 'free' },
    usage: {
      period: usage.period || periodOf(now),
      creditsUsed: round2(usage.creditsUsed),
      creditsIncluded: included,
      creditsPurchased: round2(user.purchasedCredits),
      creditsRemaining: round2(fromIncluded + user.purchasedCredits)
    }
  }
}

const round2 = (n: number): number => Math.round(n * 100) / 100
