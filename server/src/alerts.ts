/**
 * Usage alerts by email, at 80 % and 100 % of the plan's monthly credits, once each per month.
 *
 * Emails are written to Firestore's `mail` collection, which the Firebase "Trigger Email"
 * extension sends through the SMTP service it's set up with. They are only queued when the
 * server runs with ALERT_EMAILS=1, so nothing piles up before the extension is installed.
 * The app also shows the same alerts itself (it reads the credit headers the gateway sends).
 */
import { log, uidHash } from './log.ts'
import type { Plan } from './plans.ts'
import { periodOf, type Store, type UserRecord } from './store.ts'

export const ALERT_LEVELS = [80, 100] as const

/** The alert levels a charge crossed, from the period's usage before it. */
export function crossed(usedBefore: number, credits: number, included: number): number[] {
  if (included <= 0) return []
  return ALERT_LEVELS.filter((pct) => {
    const line = (included * pct) / 100
    return usedBefore < line && usedBefore + credits >= line
  })
}

export function alertText(pct: number, plan: Plan, purchased: number): { subject: string; text: string } {
  const after =
    purchased > 0
      ? `Prism now uses the ${Math.floor(purchased)} credits you bought.`
      : plan.id === 'free'
        ? 'Prism AI stops until your credits reset on the 1st, unless you buy more or upgrade to Pro.'
        : 'Prism AI stops until your credits reset on the 1st, unless you buy more.'
  return pct >= 100
    ? {
        subject: "You've used this month's Prism AI credits",
        text: `You've used all ${plan.monthlyCredits} credits included in your ${plan.name} plan this month. ${after}\n\nOpen Prism → Settings → Prism account to see your usage or buy credits.\n\nYou get this email because usage alerts are on. Turn them off in Settings → Prism account.`
      }
    : {
        subject: `You've used ${pct}% of this month's Prism AI credits`,
        text: `You've used ${pct}% of the ${plan.monthlyCredits} credits included in your ${plan.name} plan this month.\n\nOpen Prism → Settings → Prism account to see where they went.\n\nYou get this email because usage alerts are on. Turn them off in Settings → Prism account.`
      }
}

export function createAlerts(d: { store: Store; mail: boolean; now: () => number }) {
  return async function afterCharge(user: UserRecord, plan: Plan, usedBefore: number, credits: number): Promise<void> {
    if (!d.mail || !user.settings.usageAlerts || !user.email || !user.emailVerified) return
    for (const pct of crossed(usedBefore, credits, plan.monthlyCredits)) {
      if (!(await d.store.once(user.uid, `usage-${periodOf(d.now())}-${pct}`))) continue
      await d.store.queueMail({ to: user.email, ...alertText(pct, plan, user.purchasedCredits) })
      log('info', 'usage alert queued', { event: `alert.usage_${pct}`, uidHash: uidHash(user.uid) })
    }
  }
}
