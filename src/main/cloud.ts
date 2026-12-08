import { app } from 'electron'

/**
 * Where Prism Cloud is. These are public identifiers, not secrets: the Firebase web API key only
 * names the project (it is restricted to the sign-in APIs in Google Cloud), and Google treats a
 * desktop OAuth client's secret as non-confidential. Provider keys (Anthropic, Stripe) live only on
 * the server.
 *
 * Set at build time in `.env.production` / `.env.development` (MAIN_VITE_PRISM_*). In development,
 * PRISM_API_URL etc. in the environment override them, e.g. to use a local server.
 */
export interface CloudConfig {
  apiUrl: string
  firebaseApiKey: string
  firebaseProjectId: string
  googleClientId: string
  googleClientSecret: string
}

let cached: CloudConfig | null | undefined

export function cloudConfig(): CloudConfig | null {
  if (cached !== undefined) return cached
  const env = import.meta.env
  const dev = !app.isPackaged
  const pick = (name: string, built?: string): string => ((dev ? process.env[name] : undefined) ?? built ?? '').trim()
  const cfg: CloudConfig = {
    apiUrl: pick('PRISM_API_URL', env.MAIN_VITE_PRISM_API_URL).replace(/\/+$/, ''),
    firebaseApiKey: pick('PRISM_FIREBASE_API_KEY', env.MAIN_VITE_PRISM_FIREBASE_API_KEY),
    firebaseProjectId: pick('PRISM_FIREBASE_PROJECT_ID', env.MAIN_VITE_PRISM_FIREBASE_PROJECT_ID),
    googleClientId: pick('PRISM_GOOGLE_CLIENT_ID', env.MAIN_VITE_PRISM_GOOGLE_CLIENT_ID),
    googleClientSecret: pick('PRISM_GOOGLE_CLIENT_SECRET', env.MAIN_VITE_PRISM_GOOGLE_CLIENT_SECRET)
  }
  const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(cfg.apiUrl)
  // Released builds only ever talk to Prism Cloud over https.
  const urlOk = /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(cfg.apiUrl) || (dev && local)
  cached = urlOk && cfg.firebaseApiKey ? cfg : null
  return cached
}
