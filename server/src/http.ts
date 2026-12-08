import type { IncomingMessage, ServerResponse } from 'node:http'

/** An error with a stable code the app maps to its own words, and a plain-English message. */
export class ApiError extends Error {
  status: number
  code: string
  /** Seconds the client should wait before trying again. */
  retryAfter?: number
  /** Worth retrying automatically (a brief hiccup). Otherwise clients are told not to. */
  retryable: boolean
  constructor(status: number, code: string, message: string, retryAfter?: number, retryable = false) {
    super(message)
    this.status = status
    this.code = code
    this.retryAfter = retryAfter
    this.retryable = retryable
  }
}

/** Anthropic's error types, so Claude Code (talking to the AI gateway) understands our errors too. */
function anthropicType(status: number): string {
  if (status === 401) return 'authentication_error'
  if (status === 402) return 'billing_error'
  if (status === 403) return 'permission_error'
  if (status === 404) return 'not_found_error'
  if (status === 413) return 'request_too_large'
  if (status === 429) return 'rate_limit_error'
  if (status === 503 || status === 529) return 'overloaded_error'
  if (status >= 500) return 'api_error'
  return 'invalid_request_error'
}

export const MAX_BODY = 16 * 1024

const NO_RETRY_SECONDS = 600

export function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'content-length': Buffer.byteLength(text)
  })
  res.end(text)
}

/** One error shape for both clients: Prism reads error.code, Claude Code reads type and error.type. */
export function sendError(res: ServerResponse, err: ApiError): void {
  // Claude Code retries 429 and 5xx for minutes, but not when retry-after is long (tested: 600 s
  // stops it, 30 s doesn't). Errors a retry can't fix get a long one, so the user hears at once.
  const wait = !err.retryable && (err.status === 429 || err.status >= 500) ? Math.max(err.retryAfter ?? 0, NO_RETRY_SECONDS) : err.retryAfter
  if (wait) res.setHeader('retry-after', String(wait))
  if (!err.retryable) res.setHeader('x-should-retry', 'false')
  send(res, err.status, { type: 'error', error: { type: anthropicType(err.status), code: err.code, message: err.message } })
}

/** Reads a JSON object body, up to MAX_BODY bytes. */
export async function readJson(req: IncomingMessage, limit = MAX_BODY): Promise<Record<string, unknown>> {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) throw new ApiError(415, 'bad_request', 'Send JSON.')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > limit) throw new ApiError(413, 'bad_request', 'That request is too large.')
    chunks.push(chunk as Buffer)
  }
  let data: unknown
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
  } catch {
    throw new ApiError(400, 'bad_request', 'That request is not valid JSON.')
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw new ApiError(400, 'bad_request', 'Send a JSON object.')
  return data as Record<string, unknown>
}

export function bearer(req: IncomingMessage): string | null {
  const h = req.headers.authorization ?? ''
  const m = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(h)
  if (m) return m[1]
  // Claude Code sends x-api-key when it's configured with a key instead of a token.
  const k = req.headers['x-api-key']
  return typeof k === 'string' && /^[A-Za-z0-9._-]{20,4096}$/.test(k) ? k : null
}

/** The caller's address as Cloud Run's front end reports it. */
export function clientIp(req: IncomingMessage): string {
  const xff = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim()
  return xff || req.socket.remoteAddress || 'unknown'
}
