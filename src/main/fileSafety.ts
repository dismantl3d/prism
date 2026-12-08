import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import type { FileReport, FileView } from '@shared/types'

const run = promisify(execFile)
const DEFENDER = 'C:\\Program Files\\Windows Defender\\MpCmdRun.exe'
const SANDBOX = 'C:\\Windows\\System32\\WindowsSandbox.exe'

export const sandboxAvailable = (): boolean => fs.existsSync(SANDBOX)

/** What a file really is, from its first bytes (not its name). */
function sniff(buf: Buffer): string {
  const hex = buf.subarray(0, 8).toString('hex')
  const ascii = buf.subarray(0, 8).toString('latin1')
  if (ascii.startsWith('MZ')) return 'Windows program'
  if (hex.startsWith('504b0304')) return 'ZIP archive'
  if (ascii.startsWith('%PDF')) return 'PDF document'
  if (hex.startsWith('d0cf11e0')) return 'Old Office document'
  if (hex.startsWith('89504e47')) return 'PNG image'
  if (hex.startsWith('ffd8ff')) return 'JPEG image'
  if (ascii.startsWith('GIF8')) return 'GIF image'
  if (ascii.startsWith('RIFF') && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'WebP image'
  if (ascii.startsWith('Rar!')) return 'RAR archive'
  if (hex.startsWith('377abcaf')) return '7-Zip archive'
  if (hex.startsWith('1f8b')) return 'GZIP archive'
  if (ascii.startsWith('{\\rtf')) return 'RTF document'
  if (!buf.subarray(0, 4096).includes(0)) return 'Text'
  return 'Binary data'
}

const EXEC_EXT = /\.(exe|msi|msix|bat|cmd|com|scr|pif|ps1|vbs|vbe|js|jse|wsf|wsh|hta|lnk|jar|reg|dll|cpl|appx|iso|img|vhd)$/i
const EXPECT: Record<string, RegExp> = {
  'Windows program': /\.(exe|dll|scr|sys|cpl|com|msi|ocx)$/i,
  'PDF document': /\.pdf$/i,
  'PNG image': /\.png$/i,
  'JPEG image': /\.jpe?g$/i,
  'GIF image': /\.gif$/i,
  'WebP image': /\.webp$/i,
  'ZIP archive': /\.(zip|docx|xlsx|pptx|jar|apk|epub|odt|ods|xpi|msix|appx|nupkg|vsix)$/i
}

/** File names inside a ZIP, read from its central directory without unpacking anything. */
function zipEntries(buf: Buffer): string[] {
  const out: string[] = []
  const end = buf.lastIndexOf(Buffer.from('504b0506', 'hex'))
  if (end < 0) return out
  let p = buf.readUInt32LE(end + 16)
  const count = buf.readUInt16LE(end + 10)
  for (let i = 0; i < count && p + 46 < buf.length && out.length < 500; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break
    const nameLen = buf.readUInt16LE(p + 28)
    const extra = buf.readUInt16LE(p + 30)
    const comment = buf.readUInt16LE(p + 32)
    out.push(buf.subarray(p + 46, p + 46 + nameLen).toString('utf8'))
    p += 46 + nameLen + extra + comment
  }
  return out
}

/**
 * Checks a file without opening or running it: its real type, a mismatched extension, a digital
 * signature, Microsoft Defender, Office macros, PDF scripts, risky files inside archives, and an
 * optional VirusTotal look-up of its fingerprint (the file itself is never uploaded).
 */
export async function checkFile(file: string, opts: { defender: boolean; virusTotalKey?: string }): Promise<FileReport> {
  const st = fs.statSync(file)
  const name = path.basename(file)
  const head = Buffer.alloc(Math.min(st.size, 64 * 1024))
  const fd = fs.openSync(file, 'r')
  fs.readSync(fd, head, 0, head.length, 0)
  fs.closeSync(fd)
  const sha256 = await new Promise<string>((resolve, reject) => {
    const h = createHash('sha256')
    fs.createReadStream(file).on('data', (c) => h.update(c)).on('end', () => resolve(h.digest('hex'))).on('error', reject)
  })
  const type = sniff(head)
  const findings: FileReport['findings'] = []
  const executable = type === 'Windows program' || EXEC_EXT.test(name)
  const expected = EXPECT[type]
  const mismatch = Boolean(expected && !expected.test(name)) || (type === 'Windows program' && !EXPECT['Windows program'].test(name))
  if (mismatch) findings.push({ level: 'bad', text: `It's really a ${type.toLowerCase()}, but its name says otherwise` })
  if (/\.[a-z0-9]{2,4}\.(exe|scr|bat|cmd|js|vbs|lnk)$/i.test(name)) findings.push({ level: 'bad', text: 'A double extension hides that it runs as a program' })
  if (executable) findings.push({ level: 'warn', text: 'It can run code on your computer if opened' })

  let signature: FileReport['signature']
  if (type === 'Windows program' && process.platform === 'win32') {
    try {
      const { stdout } = await run('powershell.exe', [
        '-NoProfile',
        '-Command',
        `$s = Get-AuthenticodeSignature -LiteralPath '${file.replace(/'/g, "''")}'; "$($s.Status)|$($s.SignerCertificate.Subject)"`
      ])
      const [status, subject] = stdout.trim().split('|')
      const publisher = /CN=("?)([^,"]+)\1/.exec(subject ?? '')?.[2]
      signature = { status, publisher }
      findings.push(
        status === 'Valid'
          ? { level: 'good', text: `Signed by ${publisher ?? 'a verified publisher'}` }
          : { level: 'warn', text: status === 'NotSigned' ? 'Not signed by any publisher' : `Signature problem: ${status}` }
      )
    } catch {
      /* PowerShell unavailable: skip */
    }
  }

  let entries: string[] = []
  if (type === 'ZIP archive') {
    const full = st.size < 200 * 1024 * 1024 ? fs.readFileSync(file) : head
    entries = zipEntries(full)
    const risky = entries.filter((e) => EXEC_EXT.test(e))
    if (risky.length) findings.push({ level: 'warn', text: `Contains ${risky.length} file${risky.length === 1 ? '' : 's'} that can run code (${risky.slice(0, 3).join(', ')})` })
    if (entries.some((e) => /vbaProject\.bin$/i.test(e))) findings.push({ level: 'bad', text: 'An Office document with macros (code that runs when opened)' })
  }
  if (type === 'Old Office document' && head.includes(Buffer.from('VBA', 'latin1'))) findings.push({ level: 'bad', text: 'An Office document with macros' })
  if (type === 'PDF document') {
    const text = (st.size < 50 * 1024 * 1024 ? fs.readFileSync(file) : head).toString('latin1')
    if (/\/(JavaScript|JS)\b/.test(text)) findings.push({ level: 'warn', text: 'The PDF contains JavaScript' })
    if (/\/Launch\b/.test(text)) findings.push({ level: 'bad', text: 'The PDF tries to launch programs' })
    if (/\/EmbeddedFile\b/.test(text)) findings.push({ level: 'warn', text: 'The PDF has files embedded in it' })
  }

  let defender: FileReport['defender'] = 'skipped'
  let threat: string | undefined
  if (opts.defender && fs.existsSync(DEFENDER)) {
    try {
      await run(DEFENDER, ['-Scan', '-ScanType', '3', '-File', file, '-DisableRemediation'], { timeout: 120_000 })
      defender = 'clean'
      findings.push({ level: 'good', text: 'Microsoft Defender found nothing' })
    } catch (err) {
      const out = String((err as { stdout?: string }).stdout ?? '')
      if ((err as { code?: number }).code === 2 || /Threat/i.test(out)) {
        defender = 'threat'
        threat = /Threat\s*:\s*(.+)/i.exec(out)?.[1]?.trim()
        findings.push({ level: 'bad', text: `Microsoft Defender found a threat${threat ? `: ${threat}` : ''}` })
      } else defender = 'unavailable'
    }
  } else if (opts.defender) defender = 'unavailable'

  let virusTotal: FileReport['virusTotal']
  if (opts.virusTotalKey) {
    try {
      const res = await fetch(`https://www.virustotal.com/api/v3/files/${sha256}`, { headers: { 'x-apikey': opts.virusTotalKey } })
      if (res.status === 404) virusTotal = null
      else {
        const d = (await res.json()) as { data?: { attributes?: { last_analysis_stats?: Record<string, number> } } }
        const s = d.data?.attributes?.last_analysis_stats ?? {}
        virusTotal = { malicious: (s.malicious ?? 0) + (s.suspicious ?? 0), total: Object.values(s).reduce((a, b) => a + b, 0) }
        findings.push(
          virusTotal.malicious
            ? { level: 'bad', text: `${virusTotal.malicious} of ${virusTotal.total} antivirus engines flag it (VirusTotal)` }
            : { level: 'good', text: `No antivirus engine flags it on VirusTotal (${virusTotal.total} checked)` }
        )
      }
    } catch {
      /* offline or bad key */
    }
  }

  const bad = findings.some((f) => f.level === 'bad')
  const warn = findings.some((f) => f.level === 'warn')
  const verdict: FileReport['verdict'] = bad ? 'danger' : warn && !(signature?.status === 'Valid' && defender === 'clean') ? 'caution' : defender === 'clean' || !executable ? 'safe' : 'unknown'
  return { path: file, name, size: st.size, sha256, type, mismatch, executable, signature, defender, threat, virusTotal, findings, verdict, checked: Date.now() }
}

/** A read-only look inside a file: never executed, never handed to another program. */
export function viewFile(file: string): FileView {
  const name = path.basename(file)
  const st = fs.statSync(file)
  const max = 2 * 1024 * 1024
  const buf = Buffer.alloc(Math.min(st.size, max))
  const fd = fs.openSync(file, 'r')
  fs.readSync(fd, buf, 0, buf.length, 0)
  fs.closeSync(fd)
  const type = sniff(buf)
  const truncated = st.size > max
  if (/image$/.test(type) && st.size <= 8 * 1024 * 1024) {
    const mime = { 'PNG image': 'image/png', 'JPEG image': 'image/jpeg', 'GIF image': 'image/gif', 'WebP image': 'image/webp' }[type]
    return { name, kind: 'image', data: `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`, truncated: false }
  }
  if (type === 'ZIP archive') return { name, kind: 'archive', data: '', entries: zipEntries(st.size < 200 * 1024 * 1024 ? fs.readFileSync(file) : buf), truncated: false }
  if (type === 'PDF document') {
    // Readable text runs in the PDF, without rendering it.
    const strings = buf.toString('latin1').match(/\(([^()\\]{4,})\)/g)?.map((s) => s.slice(1, -1)) ?? []
    return { name, kind: 'pdf', data: strings.join(' ').slice(0, 200_000), truncated }
  }
  if (type === 'Text' || type === 'RTF document') return { name, kind: 'text', data: buf.toString('utf8'), truncated }
  const lines: string[] = []
  for (let i = 0; i < Math.min(buf.length, 64 * 1024); i += 16) {
    const row = buf.subarray(i, i + 16)
    lines.push(`${i.toString(16).padStart(8, '0')}  ${[...row].map((b) => b.toString(16).padStart(2, '0')).join(' ').padEnd(48)}  ${[...row].map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('')}`)
  }
  return { name, kind: 'hex', data: lines.join('\n'), truncated: buf.length > 64 * 1024 }
}

/**
 * Opens the file inside Windows Sandbox: a throwaway virtual Windows that's wiped when it closes.
 * The file's folder is shared read-only and the sandbox has no network.
 */
export function runInSandbox(file: string): void {
  if (!sandboxAvailable()) throw new Error('Windows Sandbox is not installed. It comes with Windows Pro, Enterprise and Education.')
  const dir = path.dirname(file)
  const wsb = path.join(os.tmpdir(), `prism-${randomUUID()}.wsb`)
  const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  fs.writeFileSync(
    wsb,
    `<Configuration><Networking>Disable</Networking><ClipboardRedirection>Disable</ClipboardRedirection>` +
      `<MappedFolders><MappedFolder><HostFolder>${esc(dir)}</HostFolder><SandboxFolder>C:\\Check</SandboxFolder><ReadOnly>true</ReadOnly></MappedFolder></MappedFolders>` +
      `<LogonCommand><Command>explorer.exe "C:\\Check\\${esc(path.basename(file))}"</Command></LogonCommand></Configuration>`
  )
  execFile(SANDBOX, [wsb], () => {})
}
