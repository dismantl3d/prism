import type { Auth, Caller } from './app.ts'

/** A fake sign-in token for local development and tests (see devAuth). */
export function devToken(c: Partial<Caller> & { uid: string }): string {
  const body: Caller = { email: `${c.uid}@example.test`, emailVerified: true, authTime: Math.floor(Date.now() / 1000), ...c }
  return `dev.${Buffer.from(JSON.stringify(body)).toString('base64url')}`
}

/**
 * Fake sign-in for local development and tests: a devToken() signs in as the user it names.
 * index.ts refuses to load this in production.
 */
export function devAuth(): Auth & { revoked: Set<string>; deleted: Set<string> } {
  const revoked = new Set<string>()
  const deleted = new Set<string>()
  return {
    revoked,
    deleted,
    async verify(token: string): Promise<Caller> {
      if (!token.startsWith('dev.')) throw new Error('invalid token')
      const c = JSON.parse(Buffer.from(token.slice(4), 'base64url').toString('utf8')) as Caller
      if (typeof c.uid !== 'string' || !c.uid || revoked.has(c.uid) || deleted.has(c.uid)) throw new Error('invalid token')
      return c
    },
    async revokeSessions(uid: string) {
      revoked.add(uid)
    },
    async deleteUser(uid: string) {
      deleted.add(uid)
    }
  }
}
