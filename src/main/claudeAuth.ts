import { execFile, spawn } from 'node:child_process'
import type { ClaudeAuth } from '@shared/types'
import { bundledClaude } from './paths'

/**
 * Whether Prism can reach Claude: with a saved API key, or else when the bundled Claude Code is
 * signed in (`claude auth status --json`).
 */
export function readAuthStatus(apiKeyHint?: string): Promise<ClaudeAuth> {
  if (apiKeyHint) return Promise.resolve({ loggedIn: true, method: 'API key', apiKeyHint })
  const exe = bundledClaude()
  if (!exe) return Promise.resolve({ loggedIn: false, method: 'Claude Code binary not found' })
  return new Promise((resolve) => {
    execFile(exe, ['auth', 'status', '--json'], { timeout: 30000, windowsHide: true }, (err, stdout) => {
      try {
        const data = JSON.parse(stdout) as { loggedIn?: boolean; authMethod?: string }
        resolve({ loggedIn: Boolean(data.loggedIn), method: data.authMethod })
      } catch {
        resolve({ loggedIn: false, method: err ? err.message : 'unknown' })
      }
    })
  })
}

/**
 * Opens a terminal window running `claude auth login`, which signs in with the user's Claude
 * account in their browser. Prism never sees the credentials; Claude Code stores them.
 */
export function openSignInWindow(cwd: string): boolean {
  const exe = bundledClaude()
  if (!exe) return false
  if (process.platform === 'win32') {
    const child = spawn('cmd.exe', ['/c', 'start', 'Sign in to Claude', 'cmd', '/k', exe, 'auth', 'login'], {
      cwd,
      detached: true,
      stdio: 'ignore'
    })
    child.unref()
    return true
  }
  return false
}
