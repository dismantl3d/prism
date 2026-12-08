import { shell } from 'electron'
import { createHash, randomBytes } from 'node:crypto'
import http from 'node:http'

const b64url = (b: Buffer): string => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export interface LoopbackResult {
  code: string
  redirect: string
  verifier: string
  /** Shows the final message in the browser tab. Call once the code is exchanged. */
  reply: (ok: boolean, text: string) => void
}

const page = (ok: boolean, title: string, text: string): string =>
  `<!doctype html><meta charset="utf-8"><title>Prism</title><body style="font:16px system-ui;display:grid;place-items:center;height:90vh;color:#1f1f1f">` +
  `<div style="text-align:center;max-width:520px"><h2>${ok ? title : 'Not signed in'}</h2><p>${text}</p></div></body>`

/**
 * OAuth in the user's default browser with PKCE and a one-time 127.0.0.1 redirect (RFC 8252).
 * Google refuses sign-in inside embedded browsers, so this never uses a Prism tab.
 * `signal` cancels the wait; the browser tab can simply be closed.
 */
export function authorizeInBrowser(opts: {
  authUrl: string
  params: Record<string, string>
  title: string
  signal: AbortSignal
  timeoutMs?: number
}): Promise<LoopbackResult> {
  const verifier = b64url(randomBytes(32))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const state = b64url(randomBytes(16))
  return new Promise((resolve, reject) => {
    let done = false
    let redirect = ''
    const fail = (msg: string): void => {
      if (done) return
      done = true
      clearTimeout(timer)
      server.close()
      reject(new Error(msg))
    }
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== '/' || done) {
        res.writeHead(404)
        res.end()
        return
      }
      const reply = (ok: boolean, text: string): void => {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
        res.end(page(ok, opts.title, text))
        setTimeout(() => server.close(), 500)
      }
      const code = url.searchParams.get('code')
      const err = url.searchParams.get('error')
      if (url.searchParams.get('state') !== state || err || !code) {
        reply(false, 'You can close this tab and go back to Prism.')
        return fail(url.searchParams.get('state') !== state ? 'The sign-in link was out of date. Try again.' : err === 'access_denied' ? 'Sign-in was cancelled.' : `Google said: ${err ?? 'no code'}`)
      }
      done = true
      clearTimeout(timer)
      resolve({ code, redirect, verifier, reply })
    })
    const timer = setTimeout(() => fail('Signing in timed out. Try again.'), opts.timeoutMs ?? 5 * 60_000)
    opts.signal.addEventListener('abort', () => fail('Cancelled.'), { once: true })
    server.on('error', (e) => fail(`Prism couldn't listen for the sign-in reply: ${e.message}`))
    server.listen(0, '127.0.0.1', () => {
      redirect = `http://127.0.0.1:${(server.address() as { port: number }).port}`
      const params = new URLSearchParams({ ...opts.params, redirect_uri: redirect, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state })
      shell.openExternal(`${opts.authUrl}?${params}`).catch((e: Error) => fail(`Prism couldn't open your browser: ${e.message}`))
    })
  })
}
