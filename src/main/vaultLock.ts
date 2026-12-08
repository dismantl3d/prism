import { execFile } from 'node:child_process'

/**
 * The password manager opens only after the user proves it's them with Windows Hello: the
 * computer's PIN, fingerprint or face (Windows' own dialog; Prism never sees the PIN). It stays
 * open for a few minutes, then locks again.
 */

const OPEN_FOR = 5 * 60_000

// Windows Hello through WinRT's UserConsentVerifier, from Windows PowerShell.
const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Wait-Op($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
$v = [Windows.Security.Credentials.UI.UserConsentVerifier, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]
$a = Wait-Op ($v::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])
if ("$a" -ne 'Available') { Write-Output "unavailable:$a"; exit }
if ($env:PRISM_HELLO_CHECK_ONLY) { Write-Output 'available'; exit }
$r = Wait-Op ($v::RequestVerificationAsync($env:PRISM_HELLO_MESSAGE)) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])
Write-Output "$r"
`

function hello(message: string, checkOnly = false): Promise<string> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve('unavailable:NotWindows')
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 120_000, env: { ...process.env, PRISM_HELLO_MESSAGE: message, PRISM_HELLO_CHECK_ONLY: checkOnly ? '1' : '' } },
      (err, stdout) => resolve(err ? `error:${err.message}` : stdout.trim())
    )
  })
}

export class VaultLock {
  private until = 0
  private pending: Promise<{ ok: boolean; error?: string }> | null = null

  /** For automated tests of an unpackaged build only. */
  constructor(private readonly testUnlocked = false) {}

  get open(): boolean {
    return this.testUnlocked || Date.now() < this.until
  }

  get openUntil(): number {
    return this.testUnlocked ? Date.now() + OPEN_FOR : this.until
  }

  lock(): void {
    this.until = 0
  }

  /** Keeps it open while the user is using it. */
  touch(): void {
    if (this.open) this.until = Math.max(this.until, Date.now() + OPEN_FOR)
  }

  async available(): Promise<boolean> {
    return (await hello('', true)) === 'available'
  }

  unlock(): Promise<{ ok: boolean; error?: string }> {
    if (this.open) return Promise.resolve({ ok: true })
    this.pending ??= hello('Prism wants to open your saved passwords and addresses.').then((r) => {
      this.pending = null
      if (r === 'Verified') {
        this.until = Date.now() + OPEN_FOR
        return { ok: true }
      }
      if (r.startsWith('unavailable:')) {
        return { ok: false, error: 'Set up Windows Hello (a PIN, fingerprint or face) in Windows Settings → Accounts → Sign-in options, then try again.' }
      }
      if (r === 'Canceled') return { ok: false }
      return { ok: false, error: r.startsWith('error:') ? 'Windows Hello didn’t start. Try again.' : 'Windows couldn’t confirm it’s you.' }
    })
    return this.pending
  }
}
