import { safeStorage, shell } from 'electron'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import type { DriveFile } from '@shared/types'

/** Connecting asks only for who the user is; everything else is asked for when a feature needs it. */
const BASE_SCOPES = ['openid', 'email', 'profile']
/** Extra permissions, asked for only when a feature needs them (each needs adding on the consent screen). */
export const EXTRA_SCOPES = {
  /** Briefcase: list, import and export Drive files; Slides for Presentation. */
  drive: 'https://www.googleapis.com/auth/drive.readonly',
  sync: 'https://www.googleapis.com/auth/drive.appdata',
  gmail: 'https://www.googleapis.com/auth/gmail.modify',
  calendar: 'https://www.googleapis.com/auth/calendar.events'
} as const
export type ExtraScope = keyof typeof EXTRA_SCOPES
/** Kept for callers that check for it. */
export const SYNC_SCOPE = EXTRA_SCOPES.sync
/** Thrown when sync needs the user to allow Prism's Drive app folder. */
export const NEEDS_SYNC = 'Allow Prism to use a private folder in your Drive for sync.'
/** Thrown when a Drive feature needs read access to the user's Drive. */
export const NEEDS_DRIVE = 'Allow Prism to see your Google Drive files.'
/** Thrown when SmartBox needs Gmail access. */
export const NEEDS_GMAIL = 'Allow Prism to read and send your Gmail.'
/** Thrown when the user presses Cancel while Prism waits for the browser. */
export const CANCELLED = 'Cancelled.'

/**
 * Google pages Prism opens in the user's normal browser instead of a tab. Anything that needs a
 * Google sign-in (Cloud console, account settings) has to go there: Google blocks sign-in inside
 * embedded browsers like Prism ("This browser or app may not be secure").
 */
const EXTERNAL_HOSTS = ['accounts.google.com', 'myaccount.google.com', 'console.cloud.google.com', 'console.developers.google.com', 'support.google.com', 'developers.google.com']
export function isGoogleExternal(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && EXTERNAL_HOSTS.includes(u.hostname)
  } catch {
    return false
  }
}

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'

interface Saved {
  refreshToken: string
  name?: string
  email?: string
  photo?: string
  /** Scopes Google granted, space-separated. */
  scopes?: string
  /** Google ended Prism's access (revoked, password changed, or the 7-day Testing expiry). */
  expired?: boolean
}

const b64url = (b: Buffer): string => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Google's API errors, in words a person can act on. */
function explain(status: number, body: string, what: string): string {
  let msg = ''
  let reason = ''
  let link = ''
  try {
    const j = JSON.parse(body) as { error?: { message?: string; status?: string; errors?: { reason?: string }[]; details?: { metadata?: { activationUrl?: string } }[] } }
    msg = j.error?.message ?? ''
    reason = j.error?.errors?.[0]?.reason ?? j.error?.status ?? ''
    link = j.error?.details?.find((d) => d.metadata?.activationUrl)?.metadata?.activationUrl ?? ''
  } catch {
    msg = body.slice(0, 200)
  }
  if (/accessNotConfigured|SERVICE_DISABLED|has not been used|is disabled/i.test(reason + msg)) {
    return `The ${what} API isn't turned on in your Google Cloud project. Turn it on${link ? ` here: ${link}` : ' (Google Cloud console → APIs & Services → Library)'}, wait a minute, and try again.`
  }
  if (/insufficient|scope/i.test(reason + msg)) return `Prism doesn't have permission for ${what} yet. Connect again and allow it.`
  if (status === 401) return 'Google asked to connect again.'
  if (/rateLimit|userRateLimit|quota/i.test(reason)) return `Google says Prism is asking ${what} too often. Wait a moment and try again.`
  return `${what} said: ${msg || `error ${status}`}`
}

/**
 * "Connect with Google": Google's supported sign-in for desktop apps. The user signs in in their
 * normal browser (Google blocks sign-in inside embedded browsers like Prism), and Prism gets
 * read-only access to their Drive plus their name and email; Gmail and sync are asked for only
 * when used. Uses the user's own OAuth client (a "Desktop app" client from Google Cloud), PKCE,
 * and a one-time loopback address. The refresh token is encrypted with Windows' DPAPI.
 */
export class GoogleOAuth {
  private saved?: Saved | null
  private access?: { token: string; until: number }
  /** The refresh in flight, so parallel API calls share one token request. */
  private refreshing?: Promise<string>
  /** Ends the sign-in Prism is waiting for (Cancel, a new Connect, or the timeout). */
  private abortPending?: (reason: string) => void
  private secretCache?: string
  /** Called when the connection changes by itself (Google ended access). */
  onChange?: () => void

  /**
   * `file` holds the refresh token and `secretFile` the OAuth client secret, both encrypted with
   * Electron's safeStorage (Windows DPAPI, tied to this Windows user). Neither ever reaches the
   * renderer; it only learns whether they exist.
   */
  constructor(
    private file: string,
    private secretFile: string,
    private clientId: () => string,
    /** Prism's own Google client, built into release builds; used unless the user set up their own. */
    private builtInClient: () => { id: string; secret: string } | null = () => null
  ) {}

  private client(): { id: string; secret: string } {
    const own = this.clientId().trim()
    if (own) return { id: own, secret: this.secret() }
    return this.builtInClient() ?? { id: '', secret: '' }
  }

  get configured(): boolean {
    return Boolean(this.client().id)
  }

  /** Connecting uses Prism's own Google client (the user didn't set up one of theirs). */
  get usesBuiltIn(): boolean {
    return !this.clientId().trim() && Boolean(this.builtInClient()?.id)
  }

  get hasSecret(): boolean {
    return Boolean(this.secret())
  }

  /** Whether Prism is waiting for the user to finish in their browser. */
  get waiting(): boolean {
    return Boolean(this.abortPending)
  }

  private secret(): string {
    if (this.secretCache !== undefined) return this.secretCache
    try {
      this.secretCache = fs.existsSync(this.secretFile) ? safeStorage.decryptString(fs.readFileSync(this.secretFile)) : ''
    } catch {
      this.secretCache = ''
    }
    return this.secretCache
  }

  /** Saves the OAuth client secret encrypted ('' removes it). */
  setSecret(secret: string): void {
    const v = secret.trim()
    if (v && !safeStorage.isEncryptionAvailable()) throw new Error("Windows can't encrypt the secret right now, so Prism didn't save it.")
    this.secretCache = v
    this.access = undefined
    if (!v) fs.rmSync(this.secretFile, { force: true })
    else fs.writeFileSync(this.secretFile, safeStorage.encryptString(v))
  }

  get account(): Omit<Saved, 'refreshToken'> | null {
    const s = this.load()
    return s ? { name: s.name, email: s.email, photo: s.photo, scopes: s.scopes, expired: s.expired } : null
  }

  /** Whether Google granted this extra permission. Unknown (older connections) counts as no. */
  has(extra: ExtraScope): boolean {
    return Boolean(this.load()?.scopes?.split(' ').includes(EXTRA_SCOPES[extra]))
  }

  private load(): Saved | null {
    if (this.saved !== undefined) return this.saved
    try {
      this.saved = fs.existsSync(this.file) ? JSON.parse(safeStorage.decryptString(fs.readFileSync(this.file))) : null
    } catch {
      this.saved = null
    }
    return this.saved ?? null
  }

  private store(s: Saved | null): void {
    this.saved = s
    this.access = undefined
    if (!s) fs.rmSync(this.file, { force: true })
    else {
      if (!safeStorage.isEncryptionAvailable()) throw new Error("Windows can't encrypt Google's sign-in right now, so Prism didn't save it.")
      fs.writeFileSync(this.file, safeStorage.encryptString(JSON.stringify(s)))
    }
  }

  /** Forgets the tokens here and asks Google to revoke them (best effort). */
  disconnect(): void {
    const s = this.load()
    this.cancel()
    this.store(null)
    if (s?.refreshToken && !s.expired) {
      void fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: s.refreshToken })
      }).catch(() => {})
    }
  }

  /** Stops waiting for the browser. The page Google showed can simply be closed. */
  cancel(): void {
    this.abortPending?.(CANCELLED)
  }

  /** Opens Google's consent page in the user's default browser and waits for them to finish. */
  async connect(extras: ExtraScope[] | boolean = []): Promise<Omit<Saved, 'refreshToken'>> {
    const wanted: ExtraScope[] = extras === true ? ['sync'] : Array.isArray(extras) ? extras : []
    const { id, secret } = this.client()
    if (!id) throw new Error('Add your Google OAuth client ID first.')
    if (!/\.apps\.googleusercontent\.com$/.test(id)) throw new Error('That client ID looks wrong: it should end in .apps.googleusercontent.com.')
    // One sign-in at a time: a second Connect replaces the first.
    this.cancel()
    const verifier = b64url(randomBytes(32))
    const challenge = b64url(createHash('sha256').update(verifier).digest())
    const state = b64url(randomBytes(16))

    type Reply = (ok: boolean, text: string) => void
    const { code, redirect, reply } = await new Promise<{ code: string; redirect: string; reply: Reply }>((resolve, reject) => {
      let done = false
      let timer: NodeJS.Timeout | undefined
      const end = (): void => {
        done = true
        clearTimeout(timer)
        this.abortPending = undefined
      }
      this.abortPending = (reason) => {
        if (done) return
        end()
        server.close()
        reject(new Error(reason))
      }
      const server = http.createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1')
        // Browsers also ask for /favicon.ico and the like: answer those without ending the sign-in.
        if (url.pathname !== '/' || done) {
          res.writeHead(404)
          res.end()
          return
        }
        const finish = (ok: boolean, text: string): void => {
          end()
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
          res.end(
            `<!doctype html><meta charset="utf-8"><title>Prism</title><body style="font:16px system-ui;display:grid;place-items:center;height:90vh;color:#1f1f1f">` +
              `<div style="text-align:center;max-width:520px"><h2>${ok ? 'Connected to Prism' : 'Not connected'}</h2><p>${text}</p></div></body>`
          )
          setTimeout(() => server.close(), 500)
        }
        if (url.searchParams.get('state') !== state) {
          finish(false, 'This sign-in link is out of date. Go back to Prism and press Connect again.')
          return reject(new Error('The sign-in link was out of date. Press Connect again.'))
        }
        const err = url.searchParams.get('error')
        const c = url.searchParams.get('code')
        if (err || !c) {
          finish(false, err === 'access_denied' ? 'Nothing was shared with Prism. You can close this tab.' : 'You can close this tab.')
          return reject(
            new Error(
              err === 'access_denied'
                ? this.usesBuiltIn
                  ? 'Nothing was shared with Prism. Press Connect to try again, and allow access on Google’s page.'
                  : 'Google refused access. If you didn’t cancel: add your Google account under Google Cloud → Google Auth Platform → Audience → Test users, and add the permissions Prism asks for under Data Access. Then try again.'
                : `Google said: ${err ?? 'no code'}`
            )
          )
        }
        // Answer the browser only once the code is exchanged, so its page tells the truth.
        end()
        resolve({ code: c, redirect, reply: finish })
      })
      let redirect = ''
      server.on('error', (e) => this.abortPending?.(`Prism couldn't listen for Google's reply: ${e.message}`))
      server.listen(0, '127.0.0.1', () => {
        const port = (server.address() as { port: number }).port
        redirect = `http://127.0.0.1:${port}`
        const params = new URLSearchParams({
          client_id: id,
          redirect_uri: redirect,
          response_type: 'code',
          scope: [...BASE_SCOPES, ...wanted.map((w) => EXTRA_SCOPES[w])].join(' '),
          include_granted_scopes: 'true',
          code_challenge: challenge,
          code_challenge_method: 'S256',
          access_type: 'offline',
          prompt: 'consent',
          state
        })
        if (this.load()?.email) params.set('login_hint', this.load()!.email!)
        // The user's default browser, never a Prism tab: Google refuses sign-in in embedded browsers.
        shell.openExternal(`${AUTH_URL}?${params}`).catch((e: Error) => this.abortPending?.(`Prism couldn't open your browser: ${e.message}`))
      })
      timer = setTimeout(() => this.abortPending?.('Connecting to Google timed out. Press Connect to try again.'), 5 * 60_000)
    })

    let tokens: Awaited<ReturnType<GoogleOAuth['post']>>
    let me: { name?: string; email?: string; picture?: string }
    let refreshToken: string | undefined
    try {
      tokens = await this.post({
        client_id: id,
        client_secret: secret,
        code,
        code_verifier: verifier,
        redirect_uri: redirect,
        grant_type: 'authorization_code'
      })
      // Google sends a refresh token with each forced consent; if it ever doesn't, keep the one we have.
      refreshToken = tokens.refresh_token ?? this.load()?.refreshToken
      if (!refreshToken) throw new Error("Google didn't grant offline access. Disconnect, then connect again.")
      const who = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: `Bearer ${tokens.access_token}` } })
      me = who.ok ? ((await who.json()) as typeof me) : {}
      this.store({ refreshToken, name: me.name, email: me.email, photo: me.picture, scopes: tokens.scope })
    } catch (err) {
      reply(false, 'Google signed you in, but Prism couldn’t finish connecting. Go back to Prism to see why.')
      throw err
    }
    reply(true, 'You can close this tab and go back to Prism.')
    this.access = { token: tokens.access_token, until: Date.now() + (tokens.expires_in - 60) * 1000 }
    const names: Record<ExtraScope, string> = { drive: 'Drive', gmail: 'Gmail', calendar: 'Calendar', sync: 'sync' }
    for (const w of wanted) if (!tokens.scope?.includes(EXTRA_SCOPES[w])) throw new Error(`Connected, but Google didn't allow ${names[w]}. Tick that permission on Google's page when you connect.`)
    return { name: me.name, email: me.email, photo: me.picture }
  }

  private async post(body: Record<string, string>): Promise<{ access_token: string; refresh_token?: string; expires_in: number; scope?: string }> {
    const res = await fetch(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) })
    const data = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error_description?: string; error?: string }
    if (!res.ok || !data.access_token) {
      const fail = (msg: string): Error => Object.assign(new Error(msg), { code: data.error })
      if (data.error === 'invalid_grant' && body.grant_type === 'refresh_token')
        throw fail('Google ended Prism’s access (this happens after 7 days while your OAuth app is in Testing, or when you change your password or remove Prism from your Google account). Press Reconnect.')
      if (data.error === 'invalid_grant') throw fail('Google didn’t accept the sign-in code. Press Connect to try again.')
      if (data.error === 'invalid_client' || data.error === 'unauthorized_client')
        throw fail('Google doesn’t recognize the client ID or secret. Check them in Settings → Google account (use your Desktop app client’s values).')
      if (data.error === 'invalid_request' && /client_secret/i.test(data.error_description ?? '')) throw fail('Google wants the client secret too. Add it in Settings → Google account.')
      throw fail(data.error_description ?? data.error ?? `Google returned ${res.status}`)
    }
    return { access_token: data.access_token, refresh_token: data.refresh_token, expires_in: data.expires_in ?? 3600, scope: data.scope }
  }

  private async token(): Promise<string> {
    if (this.access && Date.now() < this.access.until) return this.access.token
    this.refreshing ??= this.refresh().finally(() => (this.refreshing = undefined))
    return this.refreshing
  }

  private async refresh(): Promise<string> {
    const s = this.load()
    if (!s) throw new Error('Connect your Google account first.')
    if (s.expired) throw new Error('Google ended Prism’s access. Press Reconnect in Settings → Google account.')
    const { id, secret } = this.client()
    let t: Awaited<ReturnType<GoogleOAuth['post']>>
    try {
      t = await this.post({ client_id: id, client_secret: secret, refresh_token: s.refreshToken, grant_type: 'refresh_token' })
    } catch (err) {
      // The refresh token is dead: remember that so the UI offers Reconnect instead of failing quietly.
      if ((err as Error & { code?: string }).code === 'invalid_grant') {
        this.store({ ...s, expired: true })
        this.onChange?.()
      }
      throw err
    }
    // Keep the granted scopes current (they grow as features are allowed).
    if (t.scope && t.scope !== s.scopes) this.store({ ...s, scopes: t.scope })
    this.access = { token: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 }
    return t.access_token
  }

  /** Any Google API call, with errors explained. `what` names the API for messages. */
  async request(url: string, init: { method?: string; body?: BodyInit; headers?: Record<string, string> } = {}, what = 'Google'): Promise<Response> {
    const res = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${await this.token()}` } })
    if (res.ok) return res
    if (res.status === 401) this.access = undefined
    throw new Error(explain(res.status, await res.text(), what))
  }

  async json<T>(url: string, what: string, init?: { method?: string; body?: BodyInit; headers?: Record<string, string> }): Promise<T> {
    return (await (await this.request(url, init, what)).json()) as T
  }

  /** Step-by-step check of the connection, for "Why can't I connect?". */
  async diagnose(): Promise<{ step: string; ok: boolean; detail: string }[]> {
    const out: { step: string; ok: boolean; detail: string }[] = []
    const { id, secret } = this.client()
    out.push({ step: 'Client ID and secret', ok: Boolean(id && secret), detail: id && secret ? 'Set' : 'Add both in Settings → Google account' })
    if (!id || !secret) return out
    const s = this.load()
    out.push({ step: 'Signed in', ok: Boolean(s && !s.expired), detail: !s ? 'Press Connect with Google' : s.expired ? 'Google ended Prism’s access. Press Reconnect.' : (s.email ?? 'Yes') })
    if (!s || s.expired) return out
    try {
      this.access = undefined
      await this.token()
      out.push({ step: 'Google accepts Prism’s access', ok: true, detail: 'Token refreshed' })
    } catch (err) {
      out.push({ step: 'Google accepts Prism’s access', ok: false, detail: (err as Error).message })
      return out
    }
    const probe = async (step: string, url: string, what: string): Promise<void> => {
      try {
        await this.request(url, {}, what)
        out.push({ step, ok: true, detail: 'Working' })
      } catch (err) {
        out.push({ step, ok: false, detail: (err as Error).message })
      }
    }
    if (this.has('drive')) {
      await probe('Google Drive', 'https://www.googleapis.com/drive/v3/files?pageSize=1&fields=files(id)', 'Google Drive')
      await probe('Google Slides (for Presentation)', 'https://slides.googleapis.com/v1/presentations/none', 'Google Slides').catch(() => {})
      const slides = out[out.length - 1]
      if (slides && /not found|Requested entity/i.test(slides.detail)) Object.assign(slides, { ok: true, detail: 'Working' })
    } else out.push({ step: 'Google Drive', ok: false, detail: 'Not allowed yet: open Briefcase → Bring from Google Drive' })
    if (this.has('gmail')) await probe('Gmail (for SmartBox)', 'https://gmail.googleapis.com/gmail/v1/users/me/profile', 'Gmail')
    else out.push({ step: 'Gmail (for SmartBox)', ok: false, detail: 'Not allowed yet: open SmartBox and press Connect Gmail' })
    return out
  }

  /** Prism's private, hidden folder in the user's Drive (only Prism can see it). Used by sync. */
  async appData(name: string): Promise<{ id: string; data: Buffer } | null> {
    if (!this.has('sync')) throw new Error(NEEDS_SYNC)
    const q = encodeURIComponent(`name = '${name.replace(/'/g, '')}'`)
    const list = await this.json<{ files: { id: string }[] }>(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id)`, 'Google Drive')
    const id = list.files[0]?.id
    if (!id) return null
    const res = await this.request(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`, {}, 'Google Drive')
    return { id, data: Buffer.from(await res.arrayBuffer()) }
  }

  async writeAppData(name: string, data: Buffer, id?: string): Promise<void> {
    if (!this.has('sync')) throw new Error(NEEDS_SYNC)
    const boundary = `prism${Date.now()}`
    const meta = id ? {} : { name, parents: ['appDataFolder'] }
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\ncontent-type: application/json\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\ncontent-type: application/octet-stream\r\n\r\n`),
      data,
      Buffer.from(`\r\n--${boundary}--`)
    ])
    const url = id
      ? `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=multipart`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart'
    await this.request(url, { method: id ? 'PATCH' : 'POST', headers: { 'content-type': `multipart/related; boundary=${boundary}` }, body }, 'Google Drive')
  }

  /**
   * Files in the user's Drive, newest first. `kind` narrows it: Google Docs, Sheets, Slides, or
   * everything else (PDFs, images, code, Office files…). Folders are left out.
   */
  async driveFiles(search = '', kind: 'all' | 'doc' | 'sheet' | 'slides' | 'file' = 'all'): Promise<DriveFile[]> {
    if (!this.has('drive')) throw new Error(NEEDS_DRIVE)
    const mimes: Record<string, string> = {
      doc: "mimeType='application/vnd.google-apps.document'",
      sheet: "mimeType='application/vnd.google-apps.spreadsheet'",
      slides: "mimeType='application/vnd.google-apps.presentation'",
      file: "not mimeType contains 'application/vnd.google-apps.'"
    }
    const parts = ["trashed=false", "mimeType!='application/vnd.google-apps.folder'"]
    if (kind !== 'all') parts.push(mimes[kind])
    if (search.trim()) parts.push(`name contains '${search.trim().replace(/['\\]/g, '')}'`)
    const q = encodeURIComponent(parts.join(' and '))
    // Up to 1000 files, so "Select all" really means all of them.
    const all: { id: string; name: string; mimeType: string; modifiedTime: string; size?: string }[] = []
    let page = ''
    for (let i = 0; i < 5; i++) {
      const data = await this.json<{ files: typeof all; nextPageToken?: string }>(
        `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&pageSize=200&fields=nextPageToken,files(id,name,mimeType,modifiedTime,size)${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`,
        'Google Drive'
      )
      all.push(...data.files)
      if (!data.nextPageToken) break
      page = data.nextPageToken
    }
    return all.map((f) => ({
      id: f.id,
      name: f.name,
      kind: f.mimeType.endsWith('.document') ? 'doc' : f.mimeType.endsWith('.spreadsheet') ? 'sheet' : f.mimeType.endsWith('.presentation') ? 'slides' : 'file',
      mime: f.mimeType,
      size: f.size ? Number(f.size) : undefined,
      modified: Date.parse(f.modifiedTime)
    }))
  }

  /** A Doc as HTML, or a Sheet's first tab as CSV. */
  async export(id: string, kind: 'doc' | 'sheet'): Promise<string> {
    if (!this.has('drive')) throw new Error(NEEDS_DRIVE)
    const mime = kind === 'doc' ? 'text/html' : 'text/csv'
    const res = await this.request(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=${encodeURIComponent(mime)}`, {}, 'Google Drive')
    return res.text()
  }

  /** A regular (non-Google) file's bytes, up to 100 MB. */
  async download(id: string): Promise<Buffer> {
    if (!this.has('drive')) throw new Error(NEEDS_DRIVE)
    const res = await this.request(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, {}, 'Google Drive')
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > 100 * 1024 * 1024) throw new Error('That file is over 100 MB.')
    return buf
  }

  /** A Google Slides presentation's structure (pages, shapes, text, images). */
  slides(id: string): Promise<unknown> {
    if (!this.has('drive')) return Promise.reject(new Error(NEEDS_DRIVE))
    return this.json(`https://slides.googleapis.com/v1/presentations/${encodeURIComponent(id)}`, 'Google Slides')
  }
}
