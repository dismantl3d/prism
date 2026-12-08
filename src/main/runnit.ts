import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { RunnitLanguage } from '@shared/types'
import type { Terminals } from './terminals'

interface Lang {
  id: string
  name: string
  ext: string
  /** Commands to try, in order; the first that answers --version wins. */
  tools: string[]
  versionArgs?: string[]
  install: string
  /** How to run `file` (relative to the project folder) with `tool`. */
  run: (tool: string, file: string) => { compile?: [string, string[]]; run: [string, string[]] }
  template: { main: string; files: { path: string; content: string }[] }
}

const isWin = process.platform === 'win32'
const exe = (name: string): string => path.join('.runnit', isWin ? `${name}.exe` : name)

const LANGS: Lang[] = [
  {
    id: 'javascript', name: 'JavaScript', ext: 'js', tools: ['node', '@electron-node'], install: 'https://nodejs.org',
    run: (t, f) => ({ run: [t, [f]] }),
    template: { main: 'main.js', files: [{ path: 'main.js', content: "// Runnit: press Run (F5)\nconst name = 'world'\nconsole.log(`Hello, ${name}!`)\n" }] }
  },
  {
    id: 'typescript', name: 'TypeScript', ext: 'ts', tools: ['node', '@electron-node'], install: 'https://nodejs.org',
    run: (t, f) => ({ run: [t, ['--experimental-strip-types', '--no-warnings', f]] }),
    template: { main: 'main.ts', files: [{ path: 'main.ts', content: "const greet = (name: string): string => `Hello, ${name}!`\nconsole.log(greet('world'))\n" }] }
  },
  {
    id: 'python', name: 'Python', ext: 'py', tools: isWin ? ['py', 'python', 'python3'] : ['python3', 'python'], install: 'https://www.python.org/downloads/',
    run: (t, f) => ({ run: [t, [...(t.endsWith('py') || t.endsWith('py.exe') ? ['-3'] : []), '-u', f]] }),
    template: { main: 'main.py', files: [{ path: 'main.py', content: "# Runnit: press Run (F5)\nname = input('Your name? ') or 'world'\nprint(f'Hello, {name}!')\n" }] }
  },
  {
    id: 'c', name: 'C', ext: 'c', tools: ['gcc', 'clang'], install: 'https://www.msys2.org/ (then: pacman -S mingw-w64-ucrt-x86_64-gcc)',
    run: (t, f) => ({ compile: [t, [f, '-O1', '-o', exe('main')]], run: [exe('main'), []] }),
    template: { main: 'main.c', files: [{ path: 'main.c', content: '#include <stdio.h>\n\nint main(void) {\n    printf("Hello, world!\\n");\n    return 0;\n}\n' }] }
  },
  {
    id: 'cpp', name: 'C++', ext: 'cpp', tools: ['g++', 'clang++'], install: 'https://www.msys2.org/ (then: pacman -S mingw-w64-ucrt-x86_64-gcc)',
    run: (t, f) => ({ compile: [t, [f, '-O1', '-std=c++17', '-o', exe('main')]], run: [exe('main'), []] }),
    template: { main: 'main.cpp', files: [{ path: 'main.cpp', content: '#include <iostream>\n\nint main() {\n    std::cout << "Hello, world!" << std::endl;\n    return 0;\n}\n' }] }
  },
  {
    id: 'java', name: 'Java', ext: 'java', tools: ['java'], versionArgs: ['-version'], install: 'https://adoptium.net',
    run: (t, f) => ({ run: [t, [f]] }),
    template: { main: 'Main.java', files: [{ path: 'Main.java', content: 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello, world!");\n    }\n}\n' }] }
  },
  {
    id: 'go', name: 'Go', ext: 'go', tools: ['go'], versionArgs: ['version'], install: 'https://go.dev/dl/',
    run: (t, f) => ({ run: [t, ['run', f]] }),
    template: { main: 'main.go', files: [{ path: 'main.go', content: 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("Hello, world!")\n}\n' }] }
  },
  {
    id: 'rust', name: 'Rust', ext: 'rs', tools: ['rustc'], install: 'https://rustup.rs',
    run: (t, f) => ({ compile: [t, [f, '-o', exe('main')]], run: [exe('main'), []] }),
    template: { main: 'main.rs', files: [{ path: 'main.rs', content: 'fn main() {\n    println!("Hello, world!");\n}\n' }] }
  },
  {
    id: 'csharp', name: 'C#', ext: 'cs', tools: ['dotnet'], install: 'https://dotnet.microsoft.com/download',
    run: (t) => ({ run: [t, ['run', '--nologo']] }),
    template: {
      main: 'Program.cs',
      files: [
        { path: 'Program.cs', content: 'Console.WriteLine("Hello, world!");\n' },
        { path: 'app.csproj', content: '<Project Sdk="Microsoft.NET.Sdk">\n  <PropertyGroup>\n    <OutputType>Exe</OutputType>\n    <TargetFramework>net8.0</TargetFramework>\n    <ImplicitUsings>enable</ImplicitUsings>\n    <Nullable>enable</Nullable>\n  </PropertyGroup>\n</Project>\n' }
      ]
    }
  },
  { id: 'ruby', name: 'Ruby', ext: 'rb', tools: ['ruby'], install: 'https://rubyinstaller.org', run: (t, f) => ({ run: [t, [f]] }), template: { main: 'main.rb', files: [{ path: 'main.rb', content: 'puts "Hello, world!"\n' }] } },
  { id: 'php', name: 'PHP', ext: 'php', tools: ['php'], install: 'https://windows.php.net/download/', run: (t, f) => ({ run: [t, [f]] }), template: { main: 'main.php', files: [{ path: 'main.php', content: '<?php\necho "Hello, world!\\n";\n' }] } },
  { id: 'lua', name: 'Lua', ext: 'lua', tools: ['lua', 'lua54'], versionArgs: ['-v'], install: 'https://luabinaries.sourceforge.net', run: (t, f) => ({ run: [t, [f]] }), template: { main: 'main.lua', files: [{ path: 'main.lua', content: 'print("Hello, world!")\n' }] } },
  { id: 'perl', name: 'Perl', ext: 'pl', tools: ['perl'], install: 'https://strawberryperl.com', run: (t, f) => ({ run: [t, [f]] }), template: { main: 'main.pl', files: [{ path: 'main.pl', content: 'print "Hello, world!\\n";\n' }] } },
  {
    id: 'bash', name: 'Bash', ext: 'sh', tools: ['bash', 'C:\\Program Files\\Git\\bin\\bash.exe'], install: 'https://git-scm.com/download/win',
    run: (t, f) => ({ run: [t, [f]] }),
    template: { main: 'main.sh', files: [{ path: 'main.sh', content: '#!/usr/bin/env bash\necho "Hello, world!"\n' }] }
  },
  {
    id: 'powershell', name: 'PowerShell', ext: 'ps1', tools: ['powershell', 'pwsh'], versionArgs: ['-NoProfile', '-Command', '$PSVersionTable.PSVersion.ToString()'], install: '',
    run: (t, f) => ({ run: [t, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', f]] }),
    template: { main: 'main.ps1', files: [{ path: 'main.ps1', content: 'Write-Output "Hello, world!"\n' }] }
  },
  {
    id: 'batch', name: 'Batch', ext: 'bat', tools: ['cmd'], versionArgs: ['/c', 'ver'], install: '',
    run: (t, f) => ({ run: [t, ['/d', '/c', f]] }),
    template: { main: 'main.bat', files: [{ path: 'main.bat', content: '@echo off\necho Hello, world!\n' }] }
  },
  {
    id: 'kotlin', name: 'Kotlin', ext: 'kt', tools: ['kotlinc'], versionArgs: ['-version'], install: 'https://kotlinlang.org/docs/command-line.html',
    run: (t, f) => ({ compile: [t, [f, '-include-runtime', '-d', '.runnit/main.jar']], run: ['java', ['-jar', '.runnit/main.jar']] }),
    template: { main: 'main.kt', files: [{ path: 'main.kt', content: 'fun main() {\n    println("Hello, world!")\n}\n' }] }
  },
  {
    id: 'scala', name: 'Scala', ext: 'scala', tools: ['scala-cli', 'scala'], install: 'https://scala-cli.virtuslab.org',
    run: (t, f) => ({ run: [t, t.includes('scala-cli') ? ['run', f] : [f]] }),
    template: { main: 'main.scala', files: [{ path: 'main.scala', content: '@main def hello(): Unit =\n  println("Hello, world!")\n' }] }
  },
  { id: 'swift', name: 'Swift', ext: 'swift', tools: ['swift'], install: 'https://www.swift.org/install/windows/', run: (t, f) => ({ run: [t, [f]] }), template: { main: 'main.swift', files: [{ path: 'main.swift', content: 'print("Hello, world!")\n' }] } },
  { id: 'dart', name: 'Dart', ext: 'dart', tools: ['dart'], install: 'https://dart.dev/get-dart', run: (t, f) => ({ run: [t, ['run', f]] }), template: { main: 'main.dart', files: [{ path: 'main.dart', content: "void main() {\n  print('Hello, world!');\n}\n" }] } },
  { id: 'r', name: 'R', ext: 'r', tools: ['Rscript'], install: 'https://cran.r-project.org', run: (t, f) => ({ run: [t, [f]] }), template: { main: 'main.R', files: [{ path: 'main.R', content: 'cat("Hello, world!\\n")\nx <- c(3, 1, 4, 1, 5)\nprint(summary(x))\n' }] } },
  { id: 'julia', name: 'Julia', ext: 'jl', tools: ['julia'], install: 'https://julialang.org/downloads/', run: (t, f) => ({ run: [t, [f]] }), template: { main: 'main.jl', files: [{ path: 'main.jl', content: 'println("Hello, world!")\n' }] } },
  { id: 'haskell', name: 'Haskell', ext: 'hs', tools: ['runghc', 'runhaskell'], install: 'https://www.haskell.org/ghcup/', run: (t, f) => ({ run: [t, [f]] }), template: { main: 'main.hs', files: [{ path: 'main.hs', content: 'main :: IO ()\nmain = putStrLn "Hello, world!"\n' }] } },
  { id: 'ocaml', name: 'OCaml', ext: 'ml', tools: ['ocaml'], versionArgs: ['-version'], install: 'https://ocaml.org/install', run: (t, f) => ({ run: [t, [f]] }), template: { main: 'main.ml', files: [{ path: 'main.ml', content: 'let () = print_endline "Hello, world!"\n' }] } },
  { id: 'fsharp', name: 'F#', ext: 'fsx', tools: ['dotnet'], install: 'https://dotnet.microsoft.com/download', run: (t, f) => ({ run: [t, ['fsi', '--quiet', f]] }), template: { main: 'main.fsx', files: [{ path: 'main.fsx', content: 'printfn "Hello, world!"\n' }] } },
  { id: 'elixir', name: 'Elixir', ext: 'exs', tools: ['elixir'], install: 'https://elixir-lang.org/install.html', run: (t, f) => ({ run: [t, [f]] }), template: { main: 'main.exs', files: [{ path: 'main.exs', content: 'IO.puts("Hello, world!")\n' }] } },
  { id: 'clojure', name: 'Clojure', ext: 'clj', tools: ['clojure', 'clj'], install: 'https://clojure.org/guides/install_clojure', run: (t, f) => ({ run: [t, ['-M', f]] }), template: { main: 'main.clj', files: [{ path: 'main.clj', content: '(println "Hello, world!")\n' }] } },
  { id: 'groovy', name: 'Groovy', ext: 'groovy', tools: ['groovy'], install: 'https://groovy.apache.org/download.html', run: (t, f) => ({ run: [t, [f]] }), template: { main: 'main.groovy', files: [{ path: 'main.groovy', content: 'println "Hello, world!"\n' }] } },
  { id: 'zig', name: 'Zig', ext: 'zig', tools: ['zig'], versionArgs: ['version'], install: 'https://ziglang.org/download/', run: (t, f) => ({ run: [t, ['run', f]] }), template: { main: 'main.zig', files: [{ path: 'main.zig', content: 'const std = @import("std");\n\npub fn main() void {\n    std.debug.print("Hello, world!\\n", .{});\n}\n' }] } },
  { id: 'nim', name: 'Nim', ext: 'nim', tools: ['nim'], install: 'https://nim-lang.org/install.html', run: (t, f) => ({ run: [t, ['r', '--hints:off', f]] }), template: { main: 'main.nim', files: [{ path: 'main.nim', content: 'echo "Hello, world!"\n' }] } },
  {
    id: 'd', name: 'D', ext: 'd', tools: ['dmd', 'ldc2'], install: 'https://dlang.org/download.html',
    run: (t, f) => ({ run: [t, t.includes('ldc') ? ['--run', f] : ['-run', f]] }),
    template: { main: 'main.d', files: [{ path: 'main.d', content: 'import std.stdio;\n\nvoid main() {\n    writeln("Hello, world!");\n}\n' }] }
  },
  {
    id: 'fortran', name: 'Fortran', ext: 'f90', tools: ['gfortran'], install: 'https://www.msys2.org/ (then: pacman -S mingw-w64-ucrt-x86_64-gcc-fortran)',
    run: (t, f) => ({ compile: [t, [f, '-o', exe('main')]], run: [exe('main'), []] }),
    template: { main: 'main.f90', files: [{ path: 'main.f90', content: 'program hello\n  print *, "Hello, world!"\nend program hello\n' }] }
  },
  {
    id: 'pascal', name: 'Pascal', ext: 'pas', tools: ['fpc'], versionArgs: ['-iV'], install: 'https://www.freepascal.org/download.html',
    run: (t, f) => ({ compile: [t, ['-v0', `-o${exe('main')}`, f]], run: [exe('main'), []] }),
    template: { main: 'main.pas', files: [{ path: 'main.pas', content: "program Hello;\nbegin\n  WriteLn('Hello, world!');\nend.\n" }] }
  },
  {
    id: 'sql', name: 'SQL (SQLite)', ext: 'sql', tools: ['sqlite3'], install: 'https://sqlite.org/download.html',
    run: (t, f) => ({ run: [t, ['-box', ':memory:', `.read ${f}`]] }),
    template: { main: 'main.sql', files: [{ path: 'main.sql', content: "CREATE TABLE people (name TEXT, age INTEGER);\nINSERT INTO people VALUES ('Ada', 36), ('Linus', 28);\nSELECT * FROM people ORDER BY age;\n" }] }
  },
  {
    id: 'web', name: 'Web (HTML, CSS, JS)', ext: 'html', tools: ['@preview'], install: '',
    run: () => ({ run: ['', []] }),
    template: {
      main: 'index.html',
      files: [
        { path: 'index.html', content: '<!doctype html>\n<html>\n<head>\n  <meta charset="utf-8">\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n  <h1>Hello, world!</h1>\n  <button id="b">Click me</button>\n  <script src="script.js"></script>\n</body>\n</html>\n' },
        { path: 'style.css', content: 'body { font-family: system-ui, sans-serif; padding: 2rem; }\nh1 { color: #ad521c; }\n' },
        { path: 'script.js', content: "document.getElementById('b').addEventListener('click', () => {\n  document.querySelector('h1').textContent = 'Clicked!'\n})\n" }
      ]
    }
  }
]

const byExt = (file: string): Lang | undefined => {
  const ext = path.extname(file).slice(1).toLowerCase()
  const alias: Record<string, string> = { mts: 'typescript', cts: 'typescript', mjs: 'javascript', cjs: 'javascript', cc: 'cpp', cxx: 'cpp', cmd: 'batch', pyw: 'python', bash: 'bash', ex: 'elixir', fs: 'fsharp', f95: 'fortran', f: 'fortran', pp: 'pascal', htm: 'web', kts: 'kotlin', sc: 'scala', lhs: 'haskell' }
  return LANGS.find((l) => l.ext === ext || alias[ext] === l.id)
}

/** Node that's always there: Electron's own, run as plain Node. */
const ELECTRON_NODE = process.execPath

function probe(cmd: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 4000, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }, (err, stdout, stderr) => {
      if (err && (err as NodeJS.ErrnoException).code === 'ENOENT') return resolve(null)
      const out = `${stdout}${stderr}`.trim()
      // The Windows Store's "python" stand-in prints an install hint instead of a version.
      if (err && !out) return resolve(null)
      if (/Microsoft Store|was not found|is not recognized/i.test(out)) return resolve(null)
      resolve(out.split(/\r?\n/)[0].slice(0, 80) || 'installed')
    })
  })
}

export interface RunEvents {
  out: (runId: string, stream: 'out' | 'err' | 'sys', text: string) => void
  exit: (runId: string, code: number | null, ms: number) => void
}

/** Runnit: finds installed toolchains and runs projects in their own folder. */
export class Runnit {
  private found = new Map<string, { tool: string; version: string } | null>()
  private procs = new Map<string, ChildProcess>()

  templates(): { id: string; name: string; main: string; files: { path: string; content: string }[] }[] {
    return LANGS.map((l) => ({ id: l.id, name: l.name, main: l.template.main, files: l.template.files }))
  }

  langFor(file: string): string | undefined {
    return byExt(file)?.id
  }

  async languages(refresh = false): Promise<RunnitLanguage[]> {
    if (refresh) this.found.clear()
    await Promise.all(
      LANGS.map(async (l) => {
        if (this.found.has(l.id)) return
        for (const t of l.tools) {
          if (t === '@preview') return void this.found.set(l.id, { tool: 'Prism preview', version: 'built in' })
          if (t === '@electron-node') return void this.found.set(l.id, { tool: ELECTRON_NODE, version: `Node ${process.versions.node} (built into Prism)` })
          const v = await probe(t, l.versionArgs ?? ['--version'])
          if (v) return void this.found.set(l.id, { tool: t, version: v })
        }
        this.found.set(l.id, null)
      })
    )
    return LANGS.map((l) => {
      const f = this.found.get(l.id)
      return { id: l.id, name: l.name, ext: l.ext, available: Boolean(f), tool: f?.version, install: l.install || undefined }
    })
  }

  /** Start a run. Output and the exit arrive through `events`. Returns the run id. */
  async start(dir: string, file: string, stdin: string, events: RunEvents, timeoutSec = 60): Promise<string> {
    const lang = byExt(file)
    if (!lang) throw new Error(`Runnit doesn't know how to run .${path.extname(file).slice(1)} files.`)
    await this.languages()
    const found = this.found.get(lang.id)
    if (!found) throw new Error(`${lang.name} isn't installed on this computer.${lang.install ? ` Get it from ${lang.install}, then press Refresh.` : ''}`)
    const runId = randomUUID()
    const started = Date.now()
    fs.mkdirSync(path.join(dir, '.runnit'), { recursive: true })
    const plan = lang.run(found.tool, file.replace(/\\/g, '/'))
    const env = { ...process.env, ...(found.tool === ELECTRON_NODE ? { ELECTRON_RUN_AS_NODE: '1' } : {}), PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' }
    let total = 0
    const emit = (stream: 'out' | 'err' | 'sys', text: string): void => {
      if (total > 2_000_000) return
      total += text.length
      events.out(runId, stream, total > 2_000_000 ? `${text}\n… output stopped at 2 MB` : text)
    }
    const spawnStep = (cmd: string, args: string[], input?: string): Promise<number | null> =>
      new Promise((resolve) => {
        const resolved = cmd.startsWith('.runnit') ? path.join(dir, cmd) : cmd
        const p = spawn(resolved, args, { cwd: dir, env, windowsHide: true })
        this.procs.set(runId, p)
        const timer = setTimeout(() => {
          emit('sys', `\nStopped after ${timeoutSec} s.`)
          this.kill(runId)
        }, timeoutSec * 1000)
        p.stdout.on('data', (b: Buffer) => emit('out', b.toString('utf8')))
        p.stderr.on('data', (b: Buffer) => emit('err', b.toString('utf8')))
        p.on('error', (err) => emit('err', `${err.message}\n`))
        p.on('close', (code) => {
          clearTimeout(timer)
          resolve(code)
        })
        if (input) p.stdin.write(input.endsWith('\n') ? input : `${input}\n`)
        p.stdin.end()
      })
    void (async () => {
      let code: number | null = 0
      if (plan.compile) {
        emit('sys', `Compiling with ${path.basename(plan.compile[0])}…\n`)
        code = await spawnStep(plan.compile[0], plan.compile[1])
        if (code !== 0) {
          events.exit(runId, code, Date.now() - started)
          this.procs.delete(runId)
          return
        }
      }
      if (this.procs.has(runId) || !plan.compile) code = await spawnStep(plan.run[0], plan.run[1], stdin)
      this.procs.delete(runId)
      events.exit(runId, code, Date.now() - started)
    })()
    return runId
  }

  /** Run and wait (Claude's run_code tool). */
  runToEnd(dir: string, file: string, stdin = '', timeoutSec = 30): Promise<{ output: string; code: number | null; ms: number }> {
    return new Promise((resolve, reject) => {
      let output = ''
      this.start(dir, file, stdin, { out: (_id, s, t) => (output += s === 'err' ? t : t), exit: (_id, code, ms) => resolve({ output, code, ms }) }, timeoutSec).catch(reject)
    })
  }

  /** A one-off snippet in a temporary folder (deleted afterwards). */
  async snippet(language: string, code: string, stdin = ''): Promise<{ output: string; code: number | null; ms: number }> {
    const l = LANGS.find((x) => x.id === language)
    if (!l || l.id === 'web') throw new Error(`Unknown language ${language}.`)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runnit-'))
    try {
      const file = l.template.main
      for (const f of l.template.files) fs.writeFileSync(path.join(dir, f.path), f.path === file ? code : f.content)
      return await this.runToEnd(dir, file, stdin)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }

  /** Runs in a terminal (Run button): a compile step if needed, then the program. runId → the terminal running now. */
  private live = new Map<string, string>()

  async runInTerminal(
    terms: Terminals,
    dir: string,
    file: string,
    o: { command?: string; cols: number; rows: number; owner: number; tag: string },
    ev: { data: (runId: string, d: string) => void; exit: (runId: string, code: number | null, ms: number) => void }
  ): Promise<string> {
    const runId = randomUUID()
    const started = Date.now()
    const dim = (t: string): string => `\x1b[2m${t}\x1b[0m\r\n`
    type Step = { label: string; cmd: string; args: string[]; env?: Record<string, string> }
    const steps: Step[] = []
    if (o.command?.trim()) {
      // A command the user set for this project, e.g. "npm start" or "python -m http.server".
      steps.push(isWin ? { label: o.command, cmd: 'cmd.exe', args: ['/d', '/s', '/c', o.command] } : { label: o.command, cmd: '/bin/sh', args: ['-c', o.command] })
    } else {
      const lang = byExt(file)
      if (!lang) throw new Error(`Runnit doesn't know how to run .${path.extname(file).slice(1)} files. Set a run command for this project instead.`)
      if (lang.id === 'web') throw new Error('Web projects show in the Preview tab.')
      await this.languages()
      const found = this.found.get(lang.id)
      if (!found) throw new Error(`${lang.name} isn't installed on this computer.${lang.install ? ` Get it from ${lang.install}, then press Check again.` : ''}`)
      fs.mkdirSync(path.join(dir, '.runnit'), { recursive: true })
      const plan = lang.run(found.tool, file.replace(/\\/g, '/'))
      const env: Record<string, string> = found.tool === ELECTRON_NODE ? { ELECTRON_RUN_AS_NODE: '1' } : {}
      const abs = (c: string): string => (c.startsWith('.runnit') ? path.join(dir, c) : c)
      if (plan.compile) steps.push({ label: `Compiling ${file} with ${path.basename(plan.compile[0])}`, cmd: abs(plan.compile[0]), args: plan.compile[1], env })
      steps.push({ label: `${lang.name} · ${file}`, cmd: abs(plan.run[0]), args: plan.run[1], env })
    }
    void (async () => {
      let code: number | null = 0
      for (const step of steps) {
        ev.data(runId, dim(`› ${step.label}`))
        let failed = false
        code = await new Promise<number | null>((resolve) => {
          terms
            .spawn(step.cmd, step.args, dir, o.cols, o.rows, { owner: o.owner, tag: `run:${o.tag}`, title: 'Run' }, { data: (_id, d) => ev.data(runId, d), exit: (_id, c) => resolve(c) }, step.env)
            .then((tid) => this.live.set(runId, tid))
            .catch((err: Error) => {
              failed = true
              ev.data(runId, `\x1b[31m${/not found|ENOENT/i.test(err.message) ? `Couldn't start ${step.cmd}: ${err.message}` : err.message}\x1b[0m\r\n`)
              resolve(127)
            })
        })
        if (!failed && !this.live.has(runId)) code = null // stopped
        if (code !== 0) break
      }
      this.live.delete(runId)
      ev.exit(runId, code, Date.now() - started)
    })()
    return runId
  }

  /** The terminal behind a run, for typing into it and resizing. */
  terminalOf(runId: string): string | undefined {
    return this.live.get(runId)
  }

  stopRun(terms: Terminals, runId: string): void {
    const tid = this.live.get(runId)
    this.live.delete(runId)
    if (tid) terms.kill(tid)
  }

  kill(runId: string): void {
    const p = this.procs.get(runId)
    if (!p?.pid) return
    this.procs.delete(runId)
    // End the whole process tree (a program can start its own children).
    if (isWin) execFile('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {})
    else p.kill('SIGKILL')
  }

  killAll(): void {
    for (const id of [...this.procs.keys()]) this.kill(id)
  }
}
