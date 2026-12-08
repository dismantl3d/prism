/**
 * Structured logs for Cloud Logging (one JSON object per line). Only allow-listed fields are
 * written: never headers, request bodies, tokens, keys or email addresses. User ids are hashed.
 */
import { createHash } from 'node:crypto'

type Level = 'debug' | 'info' | 'warn' | 'error'
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 }
const SEVERITY: Record<Level, string> = { debug: 'DEBUG', info: 'INFO', warn: 'WARNING', error: 'ERROR' }

const ALLOWED = new Set(['route', 'method', 'status', 'ms', 'uidHash', 'code', 'plan', 'model', 'event', 'reason', 'count', 'requestId'])
let min: Level = (process.env.LOG_LEVEL as Level) in ORDER ? (process.env.LOG_LEVEL as Level) : 'info'

export const setLogLevel = (l: Level): void => void (min = l)

/** A stable, non-reversible id for a user in logs. */
export const uidHash = (uid: string): string => createHash('sha256').update(`prism-log:${uid}`).digest('hex').slice(0, 16)

/** Error text with anything that looks like a credential removed. */
export function scrub(text: string): string {
  return text
    .replace(/sk-ant-[A-Za-z0-9_-]+/g, 'sk-ant-[redacted]')
    .replace(/\b(sk|rk|pk|whsec)_(live|test)_[A-Za-z0-9]+/g, '$1_$2_[redacted]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[jwt]')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .slice(0, 500)
}

export function log(level: Level, message: string, fields: Record<string, unknown> = {}): void {
  if (ORDER[level] < ORDER[min]) return
  const out: Record<string, unknown> = { severity: SEVERITY[level], message: scrub(message) }
  for (const [k, v] of Object.entries(fields)) {
    if (!ALLOWED.has(k)) continue
    out[k] = typeof v === 'string' ? scrub(v) : v
  }
  ;(level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(JSON.stringify(out) + '\n')
}
