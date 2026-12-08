import fs from 'node:fs'
import path from 'node:path'
import type { SkillInfo } from '@shared/types'

/**
 * Skills: short instruction files (skills/*.md) Claude loads when a task matches, like
 * "Code reviewer" or "Fact checker". Only titles go in the system prompt; the body is read
 * with use_skill when needed, so skills cost nothing until used.
 */
export class Skills {
  list: (SkillInfo & { body: string })[] = []

  constructor(private dir: string, private defaultsDir: string) {
    this.load()
  }

  private get offFile(): string {
    return path.join(this.dir, 'skills', '.off.json')
  }

  load(): void {
    let off: string[] = []
    try {
      off = JSON.parse(fs.readFileSync(this.offFile, 'utf8'))
    } catch {
      off = []
    }
    const read = (dir: string): (SkillInfo & { body: string })[] =>
      fs.existsSync(dir)
        ? fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
            const file = path.join(dir, f)
            const text = fs.readFileSync(file, 'utf8')
            const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
            const meta: Record<string, string> = {}
            for (const line of (m?.[1] ?? '').split(/\r?\n/)) {
              const kv = /^(\w+)\s*:\s*(.*)$/.exec(line)
              if (kv) meta[kv[1].toLowerCase()] = kv[2].trim()
            }
            const name = (meta.name || f.replace(/\.md$/, '')).toLowerCase().replace(/[^a-z0-9_-]/g, '-')
            return { name, title: meta.title || name, description: meta.description || '', enabled: !off.includes(name), file, body: (m?.[2] ?? text).trim() }
          })
        : []
    const mine = read(path.join(this.dir, 'skills'))
    this.list = [...mine, ...read(path.join(this.defaultsDir, 'skills')).filter((d) => !mine.some((m) => m.name === d.name))]
  }

  info(): SkillInfo[] {
    return this.list.map(({ body: _b, ...i }) => i)
  }

  get(name: string): string | undefined {
    return this.list.find((s) => s.name === name && s.enabled)?.body
  }

  setEnabled(name: string, on: boolean): void {
    const off = new Set(this.list.filter((s) => !s.enabled).map((s) => s.name))
    if (on) off.delete(name)
    else off.add(name)
    fs.mkdirSync(path.dirname(this.offFile), { recursive: true })
    fs.writeFileSync(this.offFile, JSON.stringify([...off]))
    this.load()
  }

  save(name: string, title: string, description: string, body: string): string {
    const n = name.toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 48) || 'skill'
    const dir = path.join(this.dir, 'skills')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, `${n}.md`)
    fs.writeFileSync(file, `---\nname: ${n}\ntitle: ${title.replace(/\n/g, ' ')}\ndescription: ${description.replace(/\n/g, ' ')}\n---\n${body.trim()}\n`)
    this.load()
    return file
  }

  /** One line per enabled skill, for the system prompt. */
  prompt(): string {
    const on = this.list.filter((s) => s.enabled)
    if (!on.length) return ''
    return `Skills (call use_skill with the name to load its instructions when a task matches):\n${on.map((s) => `- ${s.name}: ${s.description || s.title}`).join('\n')}`
  }
}
