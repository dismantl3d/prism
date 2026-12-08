import { session } from 'electron'
import type { GoogleAccount } from '@shared/types'

/**
 * The Google account the user signed into in their own Prism tabs. Prism never sees the password:
 * the user signs in on Google's page, and this only reads which account the browser is signed into.
 */
export class GoogleAccounts {
  current: GoogleAccount = { connected: false }

  constructor(private partition: string) {}

  async refresh(): Promise<GoogleAccount> {
    const ses = session.fromPartition(this.partition)
    const cookies = await ses.cookies.get({ domain: 'google.com', name: 'SID' }).catch(() => [])
    if (!cookies.length) {
      this.current = { connected: false }
      return this.current
    }
    try {
      // The same endpoint Chrome uses to show which Google accounts are signed in.
      const res = await ses.fetch('https://accounts.google.com/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard', {
        credentials: 'include'
      })
      const data = JSON.parse(await res.text()) as unknown[]
      const first = (data[1] as unknown[][] | undefined)?.[0]
      this.current = {
        connected: true,
        name: typeof first?.[2] === 'string' ? first[2] : undefined,
        email: typeof first?.[3] === 'string' ? first[3] : undefined,
        photo: typeof first?.[4] === 'string' ? first[4] : undefined
      }
    } catch {
      this.current = { connected: true }
    }
    return this.current
  }

  /** Sign out of Google in Prism: removes Google's cookies from the user's profile. */
  async disconnect(): Promise<void> {
    const ses = session.fromPartition(this.partition)
    for (const domain of ['google.com', 'youtube.com', 'accounts.google.com']) {
      const list = await ses.cookies.get({ domain }).catch(() => [])
      for (const c of list) {
        const host = (c.domain ?? '').replace(/^\./, '')
        await ses.cookies.remove(`https://${host}${c.path ?? '/'}`, c.name).catch(() => {})
      }
    }
    this.current = { connected: false }
  }
}

export const GOOGLE_SIGN_IN_URL = 'https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fwww.google.com%2F'
