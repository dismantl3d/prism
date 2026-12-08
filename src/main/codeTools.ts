import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { z } from 'zod'
import * as projectFs from './projectFs'
import type { BrowserTool } from './browserTools'
import type { Library } from './library'
import type { Runnit } from './runnit'
import type { TabManager } from './tabs'

const text = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }] })
const fail = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }], isError: true })

/** The tools Runnit's AI panel gets (and the dock uses for Runnit projects). */
export const RUNNIT_TOOLS = [
  'runnit_list_files',
  'runnit_read_file',
  'runnit_search',
  'runnit_write_file',
  'runnit_edit_file',
  'runnit_make_folder',
  'runnit_rename',
  'runnit_delete',
  'runnit_terminal',
  'run_code',
  'list_runnit_languages',
  'create_code_project',
  'search_google',
  'read_page',
  'open_tab'
]

/** Runs one command to the end in the project folder (Claude's terminal), output capped. */
function runCommand(dir: string, command: string, shellName: string, timeoutSec: number): Promise<{ output: string; code: number | null; ms: number }> {
  const isWin = process.platform === 'win32'
  const started = Date.now()
  const [cmd, args] =
    shellName === 'cmd' && isWin
      ? ['cmd.exe', ['/d', '/s', '/c', command]]
      : shellName === 'bash'
        ? [isWin ? 'C:\\Program Files\\Git\\bin\\bash.exe' : '/bin/bash', ['-lc', command]]
        : isWin
          ? ['powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command]]
          : ['/bin/sh', ['-c', command]]
  return new Promise((resolve) => {
    let output = ''
    const add = (b: Buffer): void => {
      if (output.length < 400_000) output += b.toString('utf8')
    }
    const p = spawn(cmd as string, args as string[], { cwd: dir, windowsHide: true, env: { ...process.env, CI: '1', NO_COLOR: '1', PYTHONIOENCODING: 'utf-8' } })
    const timer = setTimeout(() => {
      output += `\n[Stopped after ${timeoutSec} s. Long-running servers belong in the user's terminal: tell them the command.]`
      if (isWin && p.pid) spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true })
      else p.kill('SIGKILL')
    }, timeoutSec * 1000)
    p.stdout.on('data', add)
    p.stderr.on('data', add)
    p.stdin.end()
    p.on('error', (e) => {
      output += `\n${e.message}`
    })
    p.on('close', (code) => {
      clearTimeout(timer)
      resolve({ output, code, ms: Date.now() - started })
    })
  })
}

/** Claude's tools for Runnit, Prism's code editor and runner. */
export function createCodeTools(d: { library: Library; runnit: Runnit; tabs: TabManager }): BrowserTool[] {
  const projDir = (id: unknown): string => {
    const dir = d.library.projectDir(String(id))
    if (!fs.existsSync(`${dir}/project.json`)) throw new Error(`No Runnit project with id ${String(id)}.`)
    return dir
  }
  const tools: BrowserTool[] = [
    {
      name: 'create_code_project',
      tier: 'navigate',
      description:
        'Create a code project in Runnit (Prism\'s code editor and runner) and open it. Languages: javascript, typescript, python, c, cpp, java, go, rust, csharp, ruby, php, lua, perl, bash, powershell, batch, web (HTML/CSS/JS with a live preview). ' +
        'Give all files with paths and the main file that Run starts.',
      shape: {
        title: z.string(),
        language: z.string(),
        main: z.string().describe('The file Run starts, e.g. main.py or index.html'),
        files: z.array(z.object({ path: z.string(), content: z.string() })).min(1).max(40)
      },
      summarize: (a) => `Create the code project "${String(a.title)}" (${String(a.language)})`,
      async run(a) {
        const files = a.files as { path: string; content: string }[]
        if (!files.some((f) => f.path === a.main)) return fail(`The main file ${String(a.main)} isn't in files.`)
        const id = d.library.createProject(String(a.title), String(a.language), files, String(a.main))
        d.library.setMeta('project', id, { source: 'claude' })
        d.tabs.create(`prism://runnit/${id}`)
        return text(`Created and opened the project (id ${id}). Run it with run_code to check it works.`)
      }
    },
    {
      name: 'runnit_list_files',
      tier: 'read',
      description: "List a Runnit project's files and folders (recursively, skipping node_modules, .git and build output). Give `path` to list one folder only.",
      shape: { projectId: z.string(), path: z.string().optional() },
      summarize: (a) => `List files in "${d.library.title('project', String(a.projectId)) ?? a.projectId}"`,
      async run(a) {
        const dir = projDir(a.projectId)
        if (a.path) return text(projectFs.list(dir, String(a.path)).map((e) => `${e.dir ? 'dir ' : 'file'} ${e.path}${e.dir ? '/' : ` (${e.size} B)`}`).join('\n') || '(empty)')
        const all = projectFs.walk(dir, 2000)
        return text(all.length ? all.join('\n') : '(empty project)')
      }
    },
    {
      name: 'runnit_read_file',
      tier: 'read',
      description: 'Read a text file from a Runnit project, with line numbers. Use `from`/`to` (1-based lines) for long files.',
      shape: { projectId: z.string(), path: z.string(), from: z.number().int().optional(), to: z.number().int().optional() },
      summarize: (a) => `Read ${String(a.path)}`,
      async run(a) {
        const f = projectFs.read(projDir(a.projectId), String(a.path))
        if (f.kind !== 'text') return text(`${String(a.path)} is a ${f.mime} file (${f.size} bytes), not text.`)
        const lines = (f.text ?? '').split(/\r?\n/)
        const from = Math.max(1, Number(a.from) || 1)
        const to = Math.min(lines.length, Number(a.to) || from + 799)
        const body = lines.slice(from - 1, to).map((l, i) => `${String(from + i).padStart(4)}  ${l}`).join('\n')
        return text(`${String(a.path)} (lines ${from}-${to} of ${lines.length})\n${body}`)
      }
    },
    {
      name: 'runnit_search',
      tier: 'read',
      description: 'Find text in all files of a Runnit project (case-insensitive). Returns file:line matches.',
      shape: { projectId: z.string(), query: z.string().min(1) },
      summarize: (a) => `Search the project for "${String(a.query)}"`,
      async run(a) {
        const hits = projectFs.search(projDir(a.projectId), String(a.query))
        return text(hits.length ? hits.map((h) => `${h.path}:${h.line}: ${h.text}`).join('\n') : 'No matches.')
      }
    },
    {
      name: 'runnit_write_file',
      tier: 'navigate',
      description: 'Create or replace a whole file in a Runnit project (folders are created as needed). For small changes to an existing file, use runnit_edit_file.',
      shape: { projectId: z.string(), path: z.string(), content: z.string() },
      summarize: (a) => `Write ${String(a.path)} (${String(a.content).split('\n').length} lines)`,
      async run(a) {
        projectFs.write(projDir(a.projectId), String(a.path), String(a.content))
        return text(`Wrote ${String(a.path)}.`)
      }
    },
    {
      name: 'runnit_edit_file',
      tier: 'navigate',
      description: 'Change part of a file: replaces `find` (which must appear exactly once, whitespace included) with `replace`. Read the file first.',
      shape: { projectId: z.string(), path: z.string(), find: z.string().min(1), replace: z.string() },
      summarize: (a) => `Edit ${String(a.path)}`,
      async run(a) {
        const dir = projDir(a.projectId)
        const f = projectFs.read(dir, String(a.path))
        if (f.kind !== 'text') return fail('That file is not text.')
        const src = f.text ?? ''
        const n = src.split(String(a.find)).length - 1
        if (n === 0) return fail('`find` was not found. Read the file again and copy the text exactly.')
        if (n > 1) return fail(`\`find\` appears ${n} times. Include more surrounding lines so it is unique.`)
        projectFs.write(dir, String(a.path), src.replace(String(a.find), () => String(a.replace)))
        return text(`Edited ${String(a.path)}.`)
      }
    },
    {
      name: 'runnit_make_folder',
      tier: 'navigate',
      description: 'Create a folder (and its parents) in a Runnit project.',
      shape: { projectId: z.string(), path: z.string() },
      summarize: (a) => `Create the folder ${String(a.path)}`,
      async run(a) {
        projectFs.mkdir(projDir(a.projectId), String(a.path))
        return text(`Created ${String(a.path)}/.`)
      }
    },
    {
      name: 'runnit_rename',
      tier: 'navigate',
      description: 'Rename or move a file or folder inside a Runnit project.',
      shape: { projectId: z.string(), from: z.string(), to: z.string() },
      summarize: (a) => `Rename ${String(a.from)} to ${String(a.to)}`,
      async run(a) {
        projectFs.rename(projDir(a.projectId), String(a.from), String(a.to))
        return text(`Renamed to ${String(a.to)}.`)
      }
    },
    {
      name: 'runnit_delete',
      tier: 'interact',
      sensitive: true,
      description: 'Delete a file or folder from a Runnit project (it goes to the Recycle Bin).',
      shape: { projectId: z.string(), path: z.string() },
      summarize: (a) => `Delete ${String(a.path)} (to the Recycle Bin)`,
      async run(a) {
        await projectFs.remove(projDir(a.projectId), String(a.path))
        return text(`Moved ${String(a.path)} to the Recycle Bin.`)
      }
    },
    {
      name: 'runnit_terminal',
      tier: 'interact',
      sensitive: true,
      description:
        "Run a command in the project's folder on the user's computer and get its output when it finishes (installing packages, git, builds, tests). " +
        'shell: powershell (default on Windows), cmd or bash. Not for servers or anything that waits for input: those keep running, so tell the user the command to start in the Runnit terminal instead.',
      shape: { projectId: z.string(), command: z.string().min(1), shell: z.enum(['powershell', 'cmd', 'bash']).optional(), timeoutSec: z.number().int().min(5).max(600).optional() },
      summarize: (a) => `Run in the project's terminal: ${String(a.command).slice(0, 140)}`,
      async run(a) {
        const r = await runCommand(projDir(a.projectId), String(a.command), String(a.shell ?? 'powershell'), Number(a.timeoutSec) || 120)
        const out = r.output.length > 12000 ? `…${r.output.slice(-12000)}` : r.output
        return text(`Exit code ${r.code} after ${(r.ms / 1000).toFixed(1)} s.\n${out.trim() || '(no output)'}`)
      }
    },
    {
      name: 'list_runnit_languages',
      tier: 'read',
      description: 'Which programming languages can run on this computer right now (and which need installing).',
      shape: {},
      summarize: () => 'Check installed languages',
      async run() {
        const l = await d.runnit.languages()
        return text(l.map((x) => `${x.id}: ${x.available ? `installed (${x.tool})` : `not installed${x.install ? ` — ${x.install}` : ''}`}`).join('\n'))
      }
    },
    {
      name: 'run_code',
      tier: 'interact',
      description:
        "Run code on the user's computer and get its output (30 s limit): either a Runnit project (projectId, optional file) or a snippet (language + code). " +
        'Use it to check code you wrote works. The user approves each run.',
      shape: {
        projectId: z.string().optional(),
        file: z.string().optional(),
        language: z.string().optional(),
        code: z.string().optional(),
        stdin: z.string().optional()
      },
      summarize: (a) => (a.projectId ? `Run the code project "${d.library.title('project', String(a.projectId)) ?? a.projectId}"` : `Run a ${String(a.language)} snippet on your computer`),
      async run(a) {
        let r: { output: string; code: number | null; ms: number }
        if (a.projectId) {
          const p = d.library.getProject(String(a.projectId))
          if (!p) return fail('No such project.')
          if (p.language === 'web') return text('Web projects run in the Runnit preview, not here. Open the project to see it.')
          r = await d.runnit.runToEnd(d.library.projectDir(String(a.projectId)), String(a.file ?? p.main), String(a.stdin ?? p.stdin ?? ''))
        } else if (a.language && a.code) {
          r = await d.runnit.snippet(String(a.language), String(a.code), String(a.stdin ?? ''))
        } else return fail('Give a projectId, or a language and code.')
        return text(`Exit code ${r.code} after ${(r.ms / 1000).toFixed(1)} s.\n${r.output.slice(-8000) || '(no output)'}`)
      }
    }
  ]
  return tools.map((t) => ({
    ...t,
    async run(args, ctx) {
      try {
        return await t.run(args, ctx)
      } catch (err) {
        return fail(`${t.name} failed: ${(err as Error).message}`)
      }
    }
  }))
}
