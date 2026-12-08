import { randomBytes, timingSafeEqual } from 'node:crypto'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'

/**
 * A small relay on 127.0.0.1 between the Claude Code processes Prism starts and Prism's AI gateway.
 *
 * Claude Code processes live for hours (the dock session), but a Prism sign-in token lasts one
 * hour. So the processes are given this relay's address and a random secret instead of the token,
 * and the relay adds a fresh token to each request. The secret is made at startup, held in memory
 * and only handed to Prism's own child processes; other programs on the computer can't use the
 * relay without it. Nothing is logged or stored here.
 */
export class AiProxy {
  private server?: http.Server
  private port = 0
  readonly secret = randomBytes(32).toString('base64url')

  constructor(
    /** The gateway's base URL, or null when the user isn't signed in to Prism. */
    private gateway: () => string | null,
    /** A current sign-in token; force = refresh even if the cached one looks valid. */
    private token: (force: boolean) => Promise<string>,
    private version: string,
    /** The gateway reports the user's credits (before each request) for Prism's own usage alerts. */
    private onCredits?: (c: { remaining: number; included: number; used: number }) => void
  ) {}

  async start(): Promise<void> {
    if (this.server) return
    const server = http.createServer((req, res) => void this.handle(req, res))
    server.headersTimeout = 30_000
    // An answer can stream for many minutes.
    server.requestTimeout = 0
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => resolve())
    })
    this.server = server
    this.port = (server.address() as AddressInfo).port
  }

  /** The base URL Claude Code should use, once started. */
  get url(): string {
    return `http://127.0.0.1:${this.port}`
  }

  stop(): void {
    this.server?.close()
    this.server = undefined
  }

  private authorized(req: http.IncomingMessage): boolean {
    const given = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? String(req.headers['x-api-key'] ?? '')
    const a = Buffer.from(given)
    const b = Buffer.from(this.secret)
    return a.length === b.length && timingSafeEqual(a, b)
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const fail = (status: number, type: string, message: string): void => {
      if (res.headersSent) return void res.end()
      // A long retry-after: Claude Code otherwise retries for minutes before telling the user.
      res.writeHead(status, { 'content-type': 'application/json', ...(status >= 500 ? { 'retry-after': '600' } : {}) })
      res.end(JSON.stringify({ type: 'error', error: { type, message } }))
    }
    // Browsers send Origin; Prism's own processes don't. No web page may use this relay.
    if (req.headers.origin || !this.authorized(req)) return fail(401, 'authentication_error', 'Not allowed.')
    const path = (req.url ?? '/').split('?')[0]
    if (req.method !== 'POST' || (path !== '/v1/messages' && path !== '/v1/messages/count_tokens')) return fail(404, 'not_found_error', 'Not found.')
    const base = this.gateway()
    if (!base) return fail(401, 'authentication_error', 'Not logged in to your Prism account. Sign in from Settings → Prism account.')

    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const body = Buffer.concat(chunks)
    const headers: Record<string, string> = { 'x-prism-client': `prism/${this.version}` }
    for (const h of ['content-type', 'accept', 'anthropic-version', 'anthropic-beta', 'x-prism-surface']) {
      const v = req.headers[h]
      if (typeof v === 'string') headers[h] = v
    }
    const abort = new AbortController()
    res.on('close', () => abort.abort())

    let upstream: Response | undefined
    for (const force of [false, true]) {
      let token: string
      try {
        token = await this.token(force)
      } catch {
        return fail(401, 'authentication_error', 'Not logged in to your Prism account. Sign in again from Settings → Prism account.')
      }
      try {
        upstream = await fetch(base + (req.url ?? ''), { method: 'POST', headers: { ...headers, authorization: `Bearer ${token}` }, body, signal: abort.signal })
      } catch {
        if (abort.signal.aborted) return
        return fail(503, 'overloaded_error', "Prism couldn't reach Prism AI. Check your internet connection and try again.")
      }
      // A cached token can be revoked early: refresh once and try again.
      if (upstream.status !== 401 || force) break
      await upstream.body?.cancel()
    }
    if (!upstream) return

    const n = (h: string): number => Number(upstream!.headers.get(h) ?? NaN)
    const credits = { remaining: n('x-prism-credits-remaining'), included: n('x-prism-credits-included'), used: n('x-prism-credits-used') }
    if (this.onCredits && Object.values(credits).every(Number.isFinite)) {
      try {
        this.onCredits(credits)
      } catch {
        /* an alert must never break an answer */
      }
    }

    const out: Record<string, string> = {}
    for (const h of ['content-type', 'request-id', 'retry-after']) {
      const v = upstream.headers.get(h)
      if (v) out[h] = v
    }
    res.writeHead(upstream.status, out)
    if (!upstream.body) return void res.end()
    try {
      for await (const chunk of Readable.fromWeb(upstream.body as never)) {
        if (!res.write(chunk)) await new Promise<void>((r) => res.once('drain', r))
      }
    } catch {
      /* the caller went away, or the gateway did */
    }
    res.end()
  }
}
