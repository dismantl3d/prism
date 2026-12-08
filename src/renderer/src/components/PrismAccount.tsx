import { useEffect, useState } from 'react'
import type { PrismAccountState, PrismCloudSettings, PrismMe, PrismPlanInfo, PrismUsage } from '@shared/types'
import { CheckIcon, UserIcon } from './icons'
import { toast } from './Toasts'

type Fail = { error: string; code: string }
const failed = (r: unknown): r is Fail => typeof r === 'object' && r !== null && 'error' in r

/** Credits read best with few decimals: 0.04, 3.2, 41. */
export const credits = (n: number): string =>
  n === 0 ? '0' : n < 0.01 ? '< 0.01' : n.toLocaleString(undefined, { maximumFractionDigits: n < 1 ? 2 : n < 100 ? 1 : 0 })

const SURFACES: Record<string, string> = {
  dock: 'Dock',
  run: 'Search bar',
  quick: 'Quick task',
  complete: 'Code completion',
  app: 'Prism'
}

const MODEL_NAMES: Record<string, string> = { 'claude-haiku-5-5': 'Haiku', 'claude-sonnet-5-5': 'Sonnet', 'claude-opus-5-5': 'Opus' }

/** The last AI requests and credits per day. Only counts are kept on the server, never what was asked. */
function UsageHistory() {
  const [usage, setUsage] = useState<PrismUsage>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    void window.prism.account.usage().then((r) => (failed(r) ? setError(r.error) : setUsage(r)))
  }, [])
  if (error) return <p className="error set-error">{error}</p>
  if (!usage) return <p className="muted small-text">Loading…</p>
  if (!usage.recent.length) return <p className="muted small-text">No AI use yet this month.</p>
  const top = Math.max(...usage.daily.map((d) => d.credits), 0.01)
  return (
    <div className="acct-history">
      <div className="acct-days chart" role="img" aria-label="Credits used per day, last 31 days">
        {[...usage.daily].reverse().map((d) => (
          <span key={d.day} title={`${d.day}: ${credits(d.credits)} credits`} style={{ height: `${Math.max(4, (d.credits / top) * 100)}%` }} />
        ))}
      </div>
      <table className="acct-ledger">
        <thead>
          <tr>
            <th>When</th>
            <th>Where</th>
            <th>Model</th>
            <th className="num">Credits</th>
          </tr>
        </thead>
        <tbody>
          {usage.recent.slice(0, 20).map((e, i) => (
            <tr key={i}>
              <td>{new Date(e.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
              <td>{SURFACES[e.surface] ?? e.surface}</td>
              <td>{MODEL_NAMES[e.model] ?? e.model}</td>
              <td className="num">{credits(e.credits)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small className="muted">Prism keeps only these counts, never what you asked or what Claude answered.</small>
    </div>
  )
}

/** Upgrade, manage the subscription, or buy a credit pack. All payment happens on Stripe's pages. */
function BillingActions({ me }: { me: PrismMe }) {
  const { account } = window.prism
  const [pro, setPro] = useState<PrismPlanInfo>()
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const ent = me.entitlement
  const paid = ent.plan.id !== 'free' || ['active', 'trialing', 'past_due'].includes(ent.subscription.status)
  useEffect(() => {
    if (!paid) void account.plans().then((r) => !failed(r) && setPro(r.plans.find((p) => p.id === 'pro')))
  }, [paid])

  const go = async (key: string, fn: () => Promise<unknown>): Promise<void> => {
    setBusy(key)
    setError(undefined)
    const r = await fn()
    setBusy(undefined)
    if (failed(r)) setError(r.error)
    else toast('Finish in your browser. Prism updates when you come back.')
  }
  const saving = pro && pro.priceMonthlyUsd > 0 ? Math.round((1 - pro.priceYearlyUsd / (pro.priceMonthlyUsd * 12)) * 100) : 0

  return (
    <div className="acct-billing">
      <div className="row tight">
        {paid ? (
          <button className="small" disabled={Boolean(busy)} onClick={() => void go('portal', () => account.portal())}>
            {busy === 'portal' ? 'Opening…' : ent.subscription.status === 'past_due' ? 'Update payment method' : 'Manage subscription'}
          </button>
        ) : (
          pro && (
            <>
              <button className="primary small" disabled={Boolean(busy)} onClick={() => void go('year', () => account.checkout({ kind: 'subscription', interval: 'year' }))}>
                {busy === 'year' ? 'Opening…' : `Get Pro · ${money(pro.priceYearlyUsd)}/year`}
              </button>
              <button className="small" disabled={Boolean(busy)} onClick={() => void go('month', () => account.checkout({ kind: 'subscription', interval: 'month' }))}>
                {busy === 'month' ? 'Opening…' : `${money(pro.priceMonthlyUsd)}/month`}
              </button>
              {saving > 0 && <span className="muted small-text">Yearly saves {saving}%. Cancel any time.</span>}
            </>
          )
        )}
      </div>
      {ent.plan.features.buyCredits && Boolean(me.billing?.packs.length) && (
        <div className="row tight">
          <span className="muted small-text">Need more now?</span>
          {me.billing!.packs.map((p) => (
            <button key={p.id} className="ghost small" disabled={Boolean(busy)} onClick={() => void go(p.id, () => account.checkout({ kind: 'credits', pack: p.id }))}>
              {busy === p.id ? 'Opening…' : `${p.credits.toLocaleString()} credits · ${money(p.priceUsd)}`}
            </button>
          ))}
        </div>
      )}
      <small className="muted">
        Stripe handles payment in your browser. Credits you buy are used after your monthly credits and stay on your account until used.
      </small>
      {error && (
        <p className="error set-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

const money = (n: number): string => `$${n % 1 ? n.toFixed(2) : n}`

/** The most automatic top-ups may spend in a month. */
const CAPS = [10, 20, 30, 50, 100, 200]

function Switch({ on, label, disabled, onChange }: { on: boolean; label: string; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`toggle${on ? ' on' : ''}`} onClick={() => onChange(!on)}>
      <span />
    </button>
  )
}

/** Usage alerts and automatic top-up: settings kept on the user's Prism account, not on this computer. */
function CloudPreferences({ me, reload }: { me: PrismMe; reload: () => void }) {
  const [settings, setSettings] = useState(me.settings)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => setSettings(me.settings), [me.settings])
  const topUp = me.billing?.topUp
  const canTopUp = Boolean(me.billing?.available && me.entitlement.plan.features.buyCredits && topUp && topUp.packCredits > 0)

  const save = async (patch: Partial<PrismCloudSettings>): Promise<void> => {
    const before = settings
    setSettings({ ...settings, ...patch })
    setBusy(true)
    setError(undefined)
    const r = await window.prism.account.updateSettings(patch)
    setBusy(false)
    if (failed(r)) {
      setSettings(before)
      setError(r.error)
    } else {
      setSettings(r.settings)
      reload()
    }
  }

  return (
    <div className="acct-prefs">
      <div className="acct-pref">
        <div className="set-label">
          <span>Usage alerts</span>
          <small>Tell me when I've used 80% and 100% of this month's credits.</small>
        </div>
        <Switch label="Usage alerts" on={settings.usageAlerts} disabled={busy} onChange={(usageAlerts) => void save({ usageAlerts })} />
      </div>
      {canTopUp && topUp && (
        <div className="acct-pref">
          <div className="set-label">
            <span>Automatic top-up</span>
            <small>
              When fewer than {topUp.belowCredits} credits are left, buy {topUp.packCredits.toLocaleString()} credits for {money(topUp.packPriceUsd)} with your saved card. Off unless
              you turn it on.
            </small>
          </div>
          <Switch
            label="Automatic top-up"
            on={settings.autoTopUp}
            disabled={busy}
            // Turning it on needs a monthly limit of at least one pack.
            onChange={(autoTopUp) =>
              void save(autoTopUp && settings.monthlySpendCapUsd < topUp.packPriceUsd ? { autoTopUp, monthlySpendCapUsd: Math.max(topUp.packPriceUsd, CAPS[1]) } : { autoTopUp })
            }
          />
        </div>
      )}
      {canTopUp && topUp && settings.autoTopUp && (
        <div className="acct-pref sub">
          <div className="set-label">
            <span>Monthly limit</span>
            <small>
              {money(topUp.spentThisMonthUsd)} spent on top-ups this month. Prism never charges more than this in a month.
              {!me.billing?.customer && ' Your card is saved the first time you buy credits.'}
            </small>
          </div>
          <select
            aria-label="Monthly limit for automatic top-up"
            value={settings.monthlySpendCapUsd}
            disabled={busy}
            onChange={(e) => void save({ monthlySpendCapUsd: Number(e.target.value) })}
          >
            {[...new Set([...CAPS, settings.monthlySpendCapUsd])]
              .filter((c) => c >= topUp.packPriceUsd)
              .sort((a, b) => a - b)
              .map((c) => (
                <option key={c} value={c}>
                  {money(c)} a month
                </option>
              ))}
          </select>
        </div>
      )}
      {settings.autoTopUp && topUp?.problem && (
        <p className="error set-error" role="alert">
          {topUp.problem}
        </p>
      )}
      {error && (
        <p className="error set-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

const monthName = (period: string): string => {
  const [y, m] = period.split('-').map(Number)
  return y && m ? new Date(Date.UTC(y, m - 1, 1)).toLocaleString(undefined, { month: 'long', timeZone: 'UTC' }) : period
}

/**
 * Settings → Prism account: sign in or create an account, then the plan, this month's AI credits
 * and account controls. Signing in is optional: everything that isn't AI or sync works without it.
 */
export function PrismAccountSection() {
  const { account } = window.prism
  const [state, setState] = useState<PrismAccountState>()
  const [me, setMe] = useState<PrismMe>()
  const [meError, setMeError] = useState<string>()

  useEffect(() => {
    void account.state().then(setState)
    return account.onChange(setState)
  }, [])

  const signedInUid = state?.signedIn ? state.uid : undefined
  useEffect(() => {
    setMe(undefined)
    setMeError(undefined)
    if (!signedInUid) return
    void account.me().then((r) => (failed(r) ? setMeError(r.error) : setMe(r)))
  }, [signedInUid, state?.emailVerified])

  const reload = (): void => void account.me().then((r) => (failed(r) ? setMeError(r.error) : (setMe(r), setMeError(undefined))))
  // Payments finish in the browser: coming back to Prism picks up a new plan or credits.
  useEffect(() => {
    if (!signedInUid) return
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [signedInUid])

  if (!state) return null
  if (!state.configured) {
    return (
      <div className="set-row stack">
        <p className="muted small-text">Prism accounts aren't available in this version of Prism. Everything else works as usual.</p>
      </div>
    )
  }
  if (!state.signedIn) return <SignInForm waiting={Boolean(state.waiting)} google={Boolean(state.google)} />
  return <SignedIn state={state} me={me} meError={meError} reload={reload} />
}

function SignInForm({ waiting, google: googleOn }: { waiting: boolean; google: boolean }) {
  const { account } = window.prism
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [note, setNote] = useState<string>()

  const submit = async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    setNote(undefined)
    if (mode === 'reset') {
      const r = await account.resetPassword(email)
      setBusy(false)
      if (failed(r)) setError(r.error)
      else {
        setNote(`If ${email.trim()} has a Prism account, an email with a reset link is on its way.`)
        setMode('signin')
      }
      return
    }
    const r = mode === 'signup' ? await account.signUp(email, password) : await account.signIn(email, password)
    setBusy(false)
    if (failed(r)) setError(r.error)
    else {
      setPassword('')
      if (mode === 'signup') toast('Account created. Check your email to verify it.')
    }
  }

  const google = async (): Promise<void> => {
    setError(undefined)
    const r = await account.signInWithGoogle()
    if (failed(r) && r.error !== 'Cancelled.') setError(r.error)
  }

  return (
    <div className="set-row stack prism-account">
      <p className="muted small-text">
        Sign in to use Prism's AI allowance and see your plan and usage. Browsing, Runnit, docs and everything else work without an account.
      </p>
      {waiting ? (
        <div className="row tight">
          <span className="muted">Finish signing in with Google in your browser…</span>
          <button className="ghost small" onClick={() => void account.cancel()}>
            Cancel
          </button>
        </div>
      ) : (
        googleOn && (
          <button className="ghost small acct-google" onClick={() => void google()} disabled={busy}>
            Continue with Google
          </button>
        )
      )}
      <form
        className="acct-form"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <input type="email" autoComplete="email" placeholder="Email" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        {mode !== 'reset' && (
          <input
            type="password"
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            placeholder={mode === 'signup' ? 'Password (8 or more characters)' : 'Password'}
            aria-label="Password"
            value={password}
            minLength={mode === 'signup' ? 8 : undefined}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        )}
        <button className="primary small" type="submit" disabled={busy || !email.trim() || (mode !== 'reset' && !password)}>
          {busy ? 'One moment…' : mode === 'signup' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'}
        </button>
      </form>
      {error && (
        <p className="error set-error" role="alert">
          {error}
        </p>
      )}
      {note && <p className="muted small-text" role="status">{note}</p>}
      <div className="row tight acct-links">
        {mode !== 'signin' && (
          <button className="link-button" onClick={() => (setMode('signin'), setError(undefined))}>
            I have an account
          </button>
        )}
        {mode !== 'signup' && (
          <button className="link-button" onClick={() => (setMode('signup'), setError(undefined))}>
            Create an account
          </button>
        )}
        {mode === 'signin' && (
          <button className="link-button" onClick={() => (setMode('reset'), setError(undefined))}>
            Forgot password?
          </button>
        )}
      </div>
    </div>
  )
}

function SignedIn({ state, me, meError, reload }: { state: PrismAccountState; me?: PrismMe; meError?: string; reload: () => void }) {
  const { account } = window.prism
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const run = async (fn: () => Promise<unknown>): Promise<unknown> => {
    setBusy(true)
    setError(undefined)
    const r = await fn()
    setBusy(false)
    if (failed(r)) setError(r.error)
    return r
  }

  const ent = me?.entitlement
  const used = ent ? Math.min(1, ent.usage.creditsUsed / Math.max(1, ent.usage.creditsIncluded)) : 0
  const sub = ent?.subscription
  const renews = sub?.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toLocaleDateString() : undefined

  return (
    <>
      <div className="set-row stack prism-account">
        <div className="access-line">
          <span className="access-ok" aria-hidden="true">
            <UserIcon size={15} />
          </span>
          <div className="access-text">
            <strong>{state.email}</strong>
            <small>
              {state.emailVerified ? (
                <>
                  <CheckIcon size={12} /> Email verified
                </>
              ) : (
                'Email not verified yet'
              )}
            </small>
          </div>
          <button className="ghost small" onClick={() => void account.signOut()}>
            Sign out
          </button>
        </div>
        {!state.emailVerified && (
          <div className="row tight">
            <span className="muted small-text">Verify your email to use Prism's AI. Click the link we sent you, then:</span>
            <button className="small" disabled={busy} onClick={() => void run(() => account.checkVerified())}>
              I've verified it
            </button>
            <button
              className="link-button"
              disabled={busy}
              onClick={() => void run(() => account.sendVerification()).then((r) => !failed(r) && toast('Verification email sent.'))}
            >
              Send it again
            </button>
          </div>
        )}
      </div>

      <div className="set-row stack">
        {meError ? (
          <div className="row tight">
            <p className="error set-error" role="alert">
              {meError}
            </p>
            <button className="ghost small" onClick={reload}>
              Try again
            </button>
          </div>
        ) : !ent ? (
          <p className="muted small-text">Loading your plan…</p>
        ) : (
          <>
            <div className="set-label">
              <span>
                {ent.plan.name} plan
              </span>
              <small>
                {sub?.status === 'past_due'
                  ? "Your last payment didn't go through. Update your card to keep Pro."
                  : sub?.cancelAtPeriodEnd && renews
                    ? `Cancelled. Pro stays on until ${renews}.`
                    : renews
                      ? `Renews ${renews}.`
                      : me?.billing?.available
                        ? 'Pro adds more credits each month, plus Sonnet and Opus.'
                        : 'Upgrades and AI credit packs are coming soon.'}
              </small>
            </div>
            {me?.billing?.available && <BillingActions me={me} />}
            <div className="acct-usage">
              <div className="acct-usage-head">
                <span>AI credits in {monthName(ent.usage.period)}</span>
                <span>
                  {credits(ent.usage.creditsUsed)} of {ent.usage.creditsIncluded.toLocaleString()} used
                </span>
              </div>
              <div
                className={`acct-meter${used >= 1 ? ' full' : used >= 0.8 ? ' high' : ''}`}
                role="meter"
                aria-label="AI credits used this month"
                aria-valuemin={0}
                aria-valuemax={ent.usage.creditsIncluded}
                aria-valuenow={ent.usage.creditsUsed}
              >
                <span style={{ width: `${used * 100}%` }} />
              </div>
              <small className="muted">
                {credits(ent.usage.creditsRemaining)} credits left
                {ent.usage.creditsPurchased > 0 ? `, including ${credits(ent.usage.creditsPurchased)} you bought` : ''}. 1 credit is about one cent of AI use; quick answers
                cost a fraction of a credit.
              </small>
            </div>
            <button className="link-button acct-toggle" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory}>
              {showHistory ? 'Hide recent AI use' : 'Show recent AI use'}
            </button>
            {showHistory && <UsageHistory />}
            {me && <CloudPreferences me={me} reload={reload} />}
          </>
        )}
      </div>

      <div className="set-row stack">
        <div className="row tight">
          <button className="ghost small" disabled={busy} onClick={() => void run(() => account.exportData()).then((r) => r && !failed(r) && (r as { file?: string }).file && toast('Your account data was saved.'))}>
            Download my data
          </button>
          <button className="ghost small" disabled={busy} onClick={() => void run(() => account.signOutEverywhere()).then((r) => !failed(r) && toast('Signed out on every device.'))}>
            Sign out everywhere
          </button>
          <button className="ghost small danger" disabled={busy} onClick={() => setConfirmDelete((v) => !v)} aria-expanded={confirmDelete}>
            Delete account
          </button>
        </div>
        {confirmDelete && (
          <form
            className="acct-delete"
            onSubmit={(e) => {
              e.preventDefault()
              void run(() => account.deleteAccount(password || undefined)).then((r) => !failed(r) && toast('Your Prism account was deleted.'))
            }}
          >
            <p className="small-text">
              This deletes your Prism account, plan and usage history from Prism Cloud. It can't be undone. Your local data (bookmarks, docs, Runnit projects) stays on this
              computer. Enter your password to confirm, or leave it empty if you sign in with Google.
            </p>
            <div className="row tight">
              <input type="password" autoComplete="current-password" placeholder="Password" aria-label="Password to confirm" value={password} onChange={(e) => setPassword(e.target.value)} />
              <button className="primary small danger" type="submit" disabled={busy}>
                {busy ? 'Deleting…' : 'Delete my account'}
              </button>
            </div>
          </form>
        )}
        {error && (
          <p className="error set-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </>
  )
}
