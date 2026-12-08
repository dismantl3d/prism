import fs from 'node:fs'
import path from 'node:path'

/**
 * "Reset everything" (temporary, for testing): wipes Prism back to a fresh install, except the
 * Claude connection. The Claude sign-in lives in Claude's own folder (~/.claude) and isn't
 * touched; an API key, if one was added, is kept (.api-key in the Prism folder).
 *
 * The wipe runs at the next start, before any browser profile or file is opened, so nothing is
 * locked and nothing half-written survives.
 */
const MARKER = '.reset-pending'
/** Files the reset keeps. */
const KEEP_CONFIG = new Set(['.api-key'])
/** Chromium's own lock files for the running process. */
const KEEP_USERDATA = new Set([MARKER, 'lockfile', 'SingletonLock', 'SingletonCookie', 'SingletonSocket'])

export function requestReset(userData: string): void {
  fs.writeFileSync(path.join(userData, MARKER), String(Date.now()))
}

/** Call at startup, before anything else touches the profile. Returns true if a reset ran. */
export function runPendingReset(userData: string, configDir: string): boolean {
  if (!fs.existsSync(path.join(userData, MARKER))) return false
  const wipe = (dir: string, keep: Set<string>): void => {
    if (!fs.existsSync(dir)) return
    for (const name of fs.readdirSync(dir)) {
      if (keep.has(name)) continue
      try {
        fs.rmSync(path.join(dir, name), { recursive: true, force: true, maxRetries: 3 })
      } catch (err) {
        console.error('[reset] could not remove', name, (err as Error).message)
      }
    }
  }
  wipe(userData, KEEP_USERDATA)
  wipe(configDir, KEEP_CONFIG)
  fs.rmSync(path.join(userData, MARKER), { force: true })
  return true
}
