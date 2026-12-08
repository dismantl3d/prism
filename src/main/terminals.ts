import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { IPty } from '@lydell/node-pty'
import type { TerminalShell } from '@shared/types'

const isWin = process.platform === 'win32'

// node-pty is a native module: load it lazily, so a problem with it only affects terminals.
let ptyLib: typeof import('@lydell/node-pty') | null | undefined
async function pty(): Promise<typeof import('@lydell/node-pty')> {
  if (ptyLib === undefined) {
    try {
      ptyLib = await import('@lydell/node-pty')
    } catch (err) {
      console.error('[terminals] node-pty failed to load:', (err as Error).message)
      ptyLib = null
    }
  }
  if (!ptyLib) throw new Error("Prism's terminal component didn't load on this computer.")
  return ptyLib
}

/**
 * ConPTY needs a real program path: finds `cmd` on PATH (with PATHEXT on Windows). Batch shims
 * like npm.cmd run through cmd.exe.
 */
export function resolveCommand(cmd: string, args: string[]): [string, string[]] {
  if (!isWin) return [cmd, args]
  const run = (file: string): [string, string[]] => (/\.(cmd|bat)$/i.test(file) ? ['cmd.exe', ['/d', '/s', '/c', file, ...args]] : [file, args])
  if (path.isAbsolute(cmd) || cmd.includes('\\') || cmd.includes('/')) return fs.existsSync(cmd) ? run(cmd) : [cmd, args]
  const exts = path.extname(cmd) ? [''] : (process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
  const dirs = [process.cwd(), ...(process.env.PATH ?? process.env.Path ?? '').split(';').filter(Boolean)]
  for (const dir of dirs) {
    for (const ext of exts) {
      const file = path.join(dir, cmd + ext.toLowerCase())
      try {
        if (fs.statSync(file).isFile()) return run(file)
      } catch {
        // not here
      }
    }
  }
  return [cmd, args]
}

const GIT_BASH = ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe']

/** Shells the user can open. */
export function shells(): TerminalShell[] {
  if (!isWin) return [{ id: 'sh', name: process.env.SHELL ? path.basename(process.env.SHELL) : 'sh', command: process.env.SHELL || '/bin/sh', args: [] }]
  const out: TerminalShell[] = [
    { id: 'powershell', name: 'PowerShell', command: 'powershell.exe', args: ['-NoLogo'] },
    { id: 'cmd', name: 'Command Prompt', command: 'cmd.exe', args: [] }
  ]
  const pwsh = ['C:\\Program Files\\PowerShell\\7\\pwsh.exe'].find((p) => fs.existsSync(p))
  if (pwsh) out.unshift({ id: 'pwsh', name: 'PowerShell 7', command: pwsh, args: ['-NoLogo'] })
  const bash = GIT_BASH.find((p) => fs.existsSync(p))
  if (bash) out.push({ id: 'bash', name: 'Git Bash', command: bash, args: ['--login', '-i'] })
  if (fs.existsSync('C:\\Windows\\System32\\wsl.exe')) out.push({ id: 'wsl', name: 'WSL', command: 'C:\\Windows\\System32\\wsl.exe', args: [] })
  return out
}

export interface TermEvents {
  data: (id: string, data: string) => void
  exit: (id: string, code: number) => void
}

interface Term {
  p: IPty
  owner: number
  /** What it belongs to (a Runnit project id), so a reopened page finds its terminals. */
  tag: string
  title: string
  /** Last output, so a reopened panel can show where things are. */
  buffer: string
}

/**
 * Terminals for Runnit: real shells (Windows ConPTY) running in a project folder, on the user's
 * own computer. Programs Runnit runs use the same machinery, so input() / Console.ReadLine work.
 */
export class Terminals {
  private terms = new Map<string, Term>()

  /** A shell in `cwd`. `owner` is the web contents that shows it; its terminals close with it. */
  async open(cwd: string, shellId: string | undefined, cols: number, rows: number, who: { owner: number; tag: string }, events: TermEvents): Promise<string> {
    const list = shells()
    const sh = list.find((s) => s.id === shellId) ?? list[0]
    return this.spawn(sh.command, sh.args, cwd, cols, rows, { ...who, title: sh.name }, events)
  }

  /** Terminals that belong to `tag`, oldest first. */
  list(tag: string): { id: string; title: string }[] {
    return [...this.terms].filter(([, t]) => t.tag === tag).map(([id, t]) => ({ id, title: t.title }))
  }

  /** Any program in a terminal (Runnit's Run button). */
  async spawn(
    command: string,
    args: string[],
    cwd: string,
    cols: number,
    rows: number,
    who: { owner: number; tag: string; title: string },
    events: TermEvents,
    env: Record<string, string> = {}
  ): Promise<string> {
    const lib = await pty()
    const id = randomUUID()
    const [file, argv] = resolveCommand(command, args)
    const p = lib.spawn(file, argv, {
      name: 'xterm-256color',
      cols: Math.max(20, Math.min(400, cols || 100)),
      rows: Math.max(5, Math.min(200, rows || 30)),
      cwd,
      env: { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', PYTHONIOENCODING: 'utf-8', ...env } as Record<string, string>,
      useConpty: true
    })
    const t: Term = { p, owner: who.owner, tag: who.tag, title: who.title, buffer: '' }
    this.terms.set(id, t)
    p.onData((d) => {
      t.buffer = (t.buffer + d).slice(-200_000)
      events.data(id, d)
    })
    p.onExit(({ exitCode }) => {
      this.terms.delete(id)
      events.exit(id, exitCode)
    })
    return id
  }

  write(id: string, data: string): void {
    this.terms.get(id)?.p.write(data)
  }

  resize(id: string, cols: number, rows: number): void {
    try {
      this.terms.get(id)?.p.resize(Math.max(20, Math.min(400, cols)), Math.max(5, Math.min(200, rows)))
    } catch {
      // the process may have just exited
    }
  }

  buffer(id: string): string {
    return this.terms.get(id)?.buffer ?? ''
  }

  has(id: string): boolean {
    return this.terms.has(id)
  }

  kill(id: string): void {
    const t = this.terms.get(id)
    if (!t) return
    this.terms.delete(id)
    try {
      t.p.kill()
    } catch {
      // already gone
    }
  }

  /** Close every terminal a page owned (the tab closed or navigated away). */
  closeOwnedBy(owner: number): void {
    for (const [id, t] of this.terms) if (t.owner === owner) this.kill(id)
  }

  killAll(): void {
    for (const id of [...this.terms.keys()]) this.kill(id)
  }
}
