import http from 'node:http'
import { createApp, type Auth } from './app.ts'
import type { Upstream } from './gateway.ts'
import { Stripe } from './stripe.ts'
import { log } from './log.ts'
import { MemoryStore, type Store } from './store.ts'

const production = process.env.NODE_ENV === 'production'
const port = Number(process.env.PORT ?? 8080)

async function setup(): Promise<{ store: Store; auth: Auth }> {
  // Local development only: an in-memory store and tokens of the form "dev:<uid>:<email>".
  if (process.env.PRISM_DEV_AUTH === '1') {
    if (production) throw new Error('PRISM_DEV_AUTH must never be set in production.')
    log('warn', 'DEV MODE: fake sign-in tokens accepted, data kept in memory')
    const { devAuth } = await import('./devAuth.ts')
    return { store: new MemoryStore(), auth: devAuth() }
  }
  const { FirebaseAuth, FirestoreStore } = await import('./firebase.ts')
  return { store: process.env.PRISM_STORE === 'memory' && !production ? new MemoryStore() : new FirestoreStore(), auth: new FirebaseAuth() }
}

/**
 * The provider key comes from Secret Manager, mounted as an environment variable by Cloud Run
 * (--set-secrets ANTHROPIC_API_KEY=anthropic-api-key:latest). It is read here and nowhere else.
 */
function upstream(): Upstream | null {
  const key = process.env.ANTHROPIC_API_KEY?.trim()
  const url = (process.env.ANTHROPIC_UPSTREAM_URL || 'https://api.anthropic.com').replace(/\/+$/, '')
  if (!key) return null
  if (production && !url.startsWith('https://')) throw new Error('ANTHROPIC_UPSTREAM_URL must be https in production.')
  return { key, url }
}
const up = upstream()
if (!up) log('warn', 'ANTHROPIC_API_KEY is not set: the AI gateway answers "unavailable"')

/** Stripe: the secret key and webhook signing secret come from Secret Manager, like the AI key. */
function billing() {
  const key = process.env.STRIPE_SECRET_KEY?.trim()
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? ''
  const publicUrl = process.env.PUBLIC_URL?.trim() ?? ''
  if (!key || !webhookSecret || !publicUrl) {
    log('warn', 'Stripe is not configured (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, PUBLIC_URL): billing is off')
    return undefined
  }
  if (production && key.startsWith('sk_test_')) log('warn', 'Stripe is in TEST mode')
  if (production && !publicUrl.startsWith('https://')) throw new Error('PUBLIC_URL must be https in production.')
  // A stand-in Stripe for local testing; production always talks to api.stripe.com.
  const api = !production && process.env.STRIPE_API_URL ? process.env.STRIPE_API_URL : undefined
  return { stripe: new Stripe(key, fetch, api), webhookSecret, publicUrl, automaticTax: process.env.STRIPE_AUTOMATIC_TAX === '1' }
}

const { store, auth } = await setup()
const alertEmails = process.env.ALERT_EMAILS === '1'
if (!alertEmails) log('info', 'ALERT_EMAILS is not 1: usage alerts show in the app only, no emails')
const server = http.createServer(createApp({ store, auth, upstream: () => up, billing: billing(), env: process.env, alertEmails }))
server.headersTimeout = 20_000
server.requestTimeout = 60_000
server.listen(port, () => log('info', `Prism server listening on ${port}`))

// Cloud Run sends SIGTERM before stopping an instance: finish in-flight requests.
process.on('SIGTERM', () => server.close(() => process.exit(0)))
