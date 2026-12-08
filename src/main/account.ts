import { safeStorage } from 'electron'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import type { PrismAccountState, PrismCloudSettings, PrismMe, PrismPlanInfo, PrismUsage } from '@shared/types'
import type { CloudConfig } from './cloud'
import { authorizeInBrowser } from './loopback'

/**
 * The user's Prism account (Firebase Auth, through its REST API: no SDK in the app).
 *
 * Only the main process holds tokens. The refresh token is stored encrypted with safeStorage
 * (DPAPI on Windows, Keychain on macOS) in `userData/account.bin`; ID tokens (1 hour) stay in
 * memory and are sent to Prism Cloud as `Authorization: Bearer`. The renderer only ever sees
 * PrismAccountState and what Prism Cloud returns from /v1/me.
 */

interface Saved {
  refreshToken: string
  uid: string
  email: string
  emailVerified: boolean
}

/** A message from Prism Cloud or Firebase, already in words a person can act on. */
export class AccountError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

const FIREBASE_ERRORS: Record<string, string> = {
  EMAIL_EXISTS: 'There is already a Prism account with that email. Sign in instead.',
  INVALID_LOGIN_CREDENTIALS: "That email and password don't match a Prism account.",
  INVALID_PASSWORD: "That email and password don't match a Prism account.",
  EMAIL_NOT_FOUND: "That email and password don't match a Prism account.",
  INVALID_EMAIL: "That doesn't look like an email address.",
  MISSING_PASSWORD: 'Enter your password.',
  WEAK_PASSWORD: 'Choose a longer password (at least 8 characters).',
  USER_DISABLED: 'This Prism account has been turned off. Contact support.',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'Too many attempts. Wait a few minutes and try again.',
  OPERATION_NOT_ALLOWED: 'This way of signing in is not turned on for Prism yet.',
  TOKEN_EXPIRED: 'Your Prism session ended. Sign in again.',
  USER_NOT_FOUND: 'Your Prism account no longer exists. Sign in again.',
  INVALID_REFRESH_TOKEN: 'Your Prism session ended. Sign in again.',
  INVALID_ID_TOKEN: 'Your Prism session ended. Sign in again.',
  CREDENTIAL_TOO_OLD_LOGIN_AGAIN: 'For your security, sign in again first.',
  INVALID_IDP_RESPONSE: "Google's sign-in didn't go through. Try again."
}

/** Firebase errors after which the saved session can't be used again. */
const SESSION_OVER = new Set(['TOKEN_EXPIRED', 'USER_DISABLED', 'USER_NOT_FOUND', 'INVALID_REFRESH_TOKEN'])

const MIN_PASSWORD = 8

function jwtExp(token: string): number {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as { exp?: number }
    if (payload.exp) return payload.exp * 1000
  } catch {
    /* not a JWT (development tokens) */
  }
  return Date.now() + 50 * 60_000
}

export class PrismAccount extends EventEmitter {
  private saved?: Saved | null
  private id?: { token: string; until: number }
  private refreshing?: Promise<string>
  private pending?: AbortController

  constructor(
    private file: string,
    private config: () => CloudConfig | null,
    /** Development only: FIREBASE_AUTH_EMULATOR_HOST-style host for Firebase Auth. */
    private emulatorHost?: string
  ) {
    super()
  }

  // ---------- state ----------

  state(): PrismAccountState {
    const s = this.load()
    return {
      configured: Boolean(this.config()),
      google: Boolean(this.config()?.googleClientId),
      signedIn: Boolean(s),
      uid: s?.uid,
      email: s?.email,
      emailVerified: s?.emailVerified,
      waiting: Boolean(this.pending)
    }
  }

  private load(): Saved | null {
    if (this.saved !== undefined) return this.saved
    this.saved = null
    try {
      if (fs.existsSync(this.file) && safeStorage.isEncryptionAvailable()) {
        const s = JSON.parse(safeStorage.decryptString(fs.readFileSync(this.file))) as Saved
        if (s.refreshToken && s.uid) this.saved = s
      }
    } catch {
      this.saved = null // unreadable (copied from another computer): signed out
    }
    return this.saved
  }

  private store(s: Saved | null): void {
    this.saved = s
    this.id = undefined
    if (!s) fs.rmSync(this.file, { force: true })
    else if (safeStorage.isEncryptionAvailable()) fs.writeFileSync(this.file, safeStorage.encryptString(JSON.stringify(s)), { mode: 0o600 })
    // Without OS encryption the session lives only until Prism closes: never written in plain text.
    this.emit('change', this.state())
  }

  private cfg(): CloudConfig {
    const c = this.config()
    if (!c) throw new AccountError('not_configured', 'Prism accounts are not available in this version of Prism.')
    return c
  }

  // ---------- Firebase Auth REST ----------

  private authUrl(op: string): string {
    const base = this.emulatorHost ? `http://${this.emulatorHost}/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com'
    return `${base}/v1/accounts:${op}?key=${encodeURIComponent(this.cfg().firebaseApiKey)}`
  }

  private tokenUrl(): string {
    const base = this.emulatorHost ? `http://${this.emulatorHost}/securetoken.googleapis.com` : 'https://securetoken.googleapis.com'
    return `${base}/v1/token?key=${encodeURIComponent(this.cfg().firebaseApiKey)}`
  }

  private async firebase<T>(url: string, body: Record<string, unknown> | URLSearchParams): Promise<T> {
    let res: Response
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': body instanceof URLSearchParams ? 'application/x-www-form-urlencoded' : 'application/json' },
        body: body instanceof URLSearchParams ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000)
      })
    } catch {
      throw new AccountError('offline', "Prism couldn't reach its sign-in service. Check your internet connection.")
    }
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } } & T
    if (!res.ok) {
      // e.g. "WEAK_PASSWORD : Password should be at least 6 characters"
      const code = (data.error?.message ?? '').split(/[\s:]/)[0] || `HTTP_${res.status}`
      throw new AccountError(code, FIREBASE_ERRORS[code] ?? "Prism couldn't sign you in right now. Try again in a moment.")
    }
    return data
  }

  private signedIn(r: { idToken: string; refreshToken: string; localId: string; email?: string; emailVerified?: boolean; expiresIn?: string }): PrismAccountState {
    this.store({ refreshToken: r.refreshToken, uid: r.localId, email: r.email ?? '', emailVerified: r.emailVerified === true || jwtClaim(r.idToken, 'email_verified') === true })
    this.id = { token: r.idToken, until: jwtExp(r.idToken) - 5 * 60_000 }
    return this.state()
  }

  async signUp(email: string, password: string): Promise<PrismAccountState> {
    if (password.length < MIN_PASSWORD) throw new AccountError('WEAK_PASSWORD', FIREBASE_ERRORS.WEAK_PASSWORD)
    const r = await this.firebase<{ idToken: string; refreshToken: string; localId: string; email: string }>(this.authUrl('signUp'), { email: email.trim(), password, returnSecureToken: true })
    const state = this.signedIn(r)
    await this.sendVerification().catch(() => {}) // they can ask again from Settings
    return state
  }

  async signIn(email: string, password: string): Promise<PrismAccountState> {
    const r = await this.firebase<{ idToken: string; refreshToken: string; localId: string; email: string }>(this.authUrl('signInWithPassword'), { email: email.trim(), password, returnSecureToken: true })
    return this.signedIn(r)
  }

  /** Google sign-in in the user's browser, then the Google ID token is exchanged for a Prism session. */
  async signInWithGoogle(): Promise<PrismAccountState> {
    const c = this.cfg()
    if (!c.googleClientId) throw new AccountError('not_configured', 'Signing in with Google is not available in this version of Prism.')
    this.pending?.abort()
    const abort = new AbortController()
    this.pending = abort
    this.emit('change', this.state())
    try {
      const got = await authorizeInBrowser({
        authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        params: { client_id: c.googleClientId, scope: 'openid email profile', prompt: 'select_account' },
        title: 'Signed in to Prism',
        signal: abort.signal
      })
      try {
        const res = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ client_id: c.googleClientId, client_secret: c.googleClientSecret, code: got.code, code_verifier: got.verifier, redirect_uri: got.redirect, grant_type: 'authorization_code' }),
          signal: AbortSignal.timeout(20_000)
        })
        const t = (await res.json()) as { id_token?: string; error?: string }
        if (!res.ok || !t.id_token) throw new AccountError('INVALID_IDP_RESPONSE', FIREBASE_ERRORS.INVALID_IDP_RESPONSE)
        const r = await this.firebase<{ idToken: string; refreshToken: string; localId: string; email: string; emailVerified: boolean }>(this.authUrl('signInWithIdp'), {
          postBody: `id_token=${encodeURIComponent(t.id_token)}&providerId=google.com`,
          requestUri: 'http://localhost',
          returnSecureToken: true,
          returnIdpCredential: true
        })
        got.reply(true, 'You can close this tab and go back to Prism.')
        return this.signedIn(r)
      } catch (err) {
        got.reply(false, 'Go back to Prism to see what happened.')
        throw err
      }
    } finally {
      if (this.pending === abort) this.pending = undefined
      this.emit('change', this.state())
    }
  }

  cancelGoogle(): void {
    this.pending?.abort()
  }

  async resetPassword(email: string): Promise<void> {
    await this.firebase(this.authUrl('sendOobCode'), { requestType: 'PASSWORD_RESET', email: email.trim() })
  }

  async sendVerification(): Promise<void> {
    await this.firebase(this.authUrl('sendOobCode'), { requestType: 'VERIFY_EMAIL', idToken: await this.idToken() })
  }

  /** Re-reads whether the email is verified (after the user clicks the link in the email). */
  async checkVerified(): Promise<PrismAccountState> {
    const s = this.load()
    if (!s) return this.state()
    const r = await this.firebase<{ users?: { emailVerified?: boolean; email?: string }[] }>(this.authUrl('lookup'), { idToken: await this.idToken() })
    const u = r.users?.[0]
    if (u && (u.emailVerified === true) !== s.emailVerified) {
      // The ID token carries email_verified: get a fresh one so Prism Cloud sees it too.
      this.store({ ...s, emailVerified: u.emailVerified === true, email: u.email ?? s.email })
      await this.idToken(true)
    }
    return this.state()
  }

  /** Signs out on this computer. */
  signOut(): void {
    this.pending?.abort()
    this.store(null)
  }

  /** A current ID token for Prism Cloud, refreshed when it's within 5 minutes of expiring. */
  async idToken(force = false): Promise<string> {
    const s = this.load()
    if (!s) throw new AccountError('signed_out', 'Sign in to your Prism account first.')
    if (!force && this.id && Date.now() < this.id.until) return this.id.token
    this.refreshing ??= (async () => {
      try {
        const r = await this.firebase<{ id_token: string; refresh_token: string; user_id: string }>(
          this.tokenUrl(),
          new URLSearchParams({ grant_type: 'refresh_token', refresh_token: s.refreshToken })
        )
        if (r.refresh_token !== s.refreshToken) this.store({ ...s, refreshToken: r.refresh_token })
        this.id = { token: r.id_token, until: jwtExp(r.id_token) - 5 * 60_000 }
        return r.id_token
      } catch (err) {
        if (err instanceof AccountError && SESSION_OVER.has(err.code)) this.store(null)
        throw err
      } finally {
        this.refreshing = undefined
      }
    })()
    return this.refreshing
  }

  // ---------- Prism Cloud API ----------

  private async api<T>(method: string, path: string, body?: unknown, retried = false): Promise<T> {
    const token = await this.idToken()
    let res: Response
    try {
      res = await fetch(this.cfg().apiUrl + path, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20_000)
      })
    } catch {
      throw new AccountError('offline', "Prism couldn't reach Prism Cloud. Check your internet connection and try again.")
    }
    const data = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } } & T
    if (res.status === 401 && !retried) {
      // The cached token may have been revoked or expired early: refresh once, then give up.
      this.id = undefined
      return this.api<T>(method, path, body, true)
    }
    if (res.status === 401) this.store(null)
    if (!res.ok) throw new AccountError(data.error?.code ?? `http_${res.status}`, data.error?.message ?? 'Prism Cloud had a problem. Try again in a moment.')
    return data
  }

  /** The account's "Usage alerts" setting, as last read from Prism Cloud. */
  usageAlerts = true

  async me(): Promise<PrismMe> {
    const me = await this.api<PrismMe>('GET', '/v1/me')
    this.usageAlerts = me.settings.usageAlerts !== false
    const models = me.entitlement.plan.models
    if (models.join() !== this.planModels?.join()) {
      this.planModels = models
      this.emit('plan', models)
    }
    return me
  }

  /**
   * A Stripe Checkout page for Pro or a credit pack. Prism only opens it in the user's browser;
   * payment happens on Stripe and the plan changes when Stripe tells Prism Cloud.
   */
  async checkout(what: { kind: 'subscription'; interval: 'month' | 'year' } | { kind: 'credits'; pack: string }): Promise<string> {
    return stripeUrl((await this.api<{ url: string }>('POST', '/v1/billing/checkout', what)).url)
  }

  /** Stripe's Customer Portal: change or cancel Pro, update the card, see invoices. */
  async portal(): Promise<string> {
    return stripeUrl((await this.api<{ url: string }>('POST', '/v1/billing/portal')).url)
  }

  /** The plans on offer, with prices (public; asked with the session anyway). */
  plans(): Promise<{ plans: PrismPlanInfo[] }> {
    return this.api<{ plans: PrismPlanInfo[] }>('GET', '/v1/plans')
  }

  /** Recent AI requests and credits per day. */
  usage(): Promise<PrismUsage> {
    return this.api<PrismUsage>('GET', '/v1/usage')
  }

  /** Models the user's plan includes, as of the last /v1/me (undefined until then). */
  planModels?: string[]

  /** Where Prism's AI gateway is, when this build has Prism Cloud and the user is signed in. */
  gatewayUrl(): string | null {
    const c = this.config()
    return c && this.load() ? c.apiUrl : null
  }

  async updateSettings(patch: Partial<PrismCloudSettings>): Promise<{ settings: PrismCloudSettings }> {
    const r = await this.api<{ settings: PrismCloudSettings }>('PATCH', '/v1/me/settings', patch)
    this.usageAlerts = r.settings.usageAlerts !== false
    return r
  }

  exportData(): Promise<Record<string, unknown>> {
    return this.api('GET', '/v1/me/export')
  }

  async signOutEverywhere(): Promise<void> {
    await this.api('POST', '/v1/me/sign-out-everywhere')
    this.store(null)
  }

  /** Deletes the account. Prism Cloud needs a recent sign-in, so the password (or Google) is asked again first. */
  async deleteAccount(password?: string): Promise<void> {
    const s = this.load()
    if (!s) throw new AccountError('signed_out', 'Sign in to your Prism account first.')
    if (password !== undefined) await this.signIn(s.email, password)
    else await this.signInWithGoogle()
    if (this.load()?.uid !== s.uid) throw new AccountError('wrong_account', 'That was a different account. Nothing was deleted.')
    await this.api('DELETE', '/v1/me')
    this.store(null)
  }
}

function jwtClaim(token: string, claim: string): unknown {
  try {
    return (JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>)[claim]
  } catch {
    return undefined
  }
}

/** Only Stripe's own pages are opened from a billing answer. */
function stripeUrl(url: string): string {
  try {
    const u = new URL(url)
    if (u.protocol === 'https:' && (u.hostname === 'checkout.stripe.com' || u.hostname === 'billing.stripe.com')) return u.toString()
  } catch {
    /* falls through */
  }
  throw new AccountError('bad_link', "Prism Cloud sent a payment link Prism doesn't trust, so it wasn't opened.")
}
