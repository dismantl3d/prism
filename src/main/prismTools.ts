import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { lookup } from './prismGuide'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { htmlToText, mdToHtml } from '@shared/mdToHtml'
import type { DocData, Layout, Settings } from '@shared/types'
import type { BrowserTool } from './browserTools'
import { buildDeck, type OutlineSlide } from './deck'
import type { ConfigStore } from './config'
import type { Downloads } from './downloads'
import type { History } from './history'
import type { Library } from './library'
import type { Notifier } from './notify'
import type { Spaces } from './spaces'
import type { TabManager } from './tabs'

const text = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }] })
const fail = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }], isError: true })

/**
 * Settings Claude may read and change. Anything not listed here is off limits: passwords, API
 * keys, Google and sync credentials, the MCP token, and anything that weakens protection (those
 * can only be turned ON by Claude, never off).
 */
type Rule = { kind: 'enum'; values: string[] } | { kind: 'bool'; onlyOn?: boolean } | { kind: 'text'; max: number } | { kind: 'number'; min: number; max: number }
const SETTINGS: Record<string, Rule> = {
  'theme.preset': { kind: 'text', max: 40 },
  'layout.bookmarksBar': { kind: 'enum', values: ['always', 'newtab', 'never'] },
  'layout.tabs': { kind: 'enum', values: ['top', 'side'] },
  'layout.dockSide': { kind: 'enum', values: ['left', 'right'] },
  'layout.dockOpenOnStart': { kind: 'bool' },
  'layout.home.greeting': { kind: 'text', max: 80 },
  'settings.ai.tone': { kind: 'enum', values: ['balanced', 'friendly', 'concise', 'formal', 'playful', 'socratic'] },
  'settings.ai.length': { kind: 'enum', values: ['short', 'medium', 'long'] },
  'settings.ai.instructions': { kind: 'text', max: 2000 },
  'settings.search.engine': { kind: 'enum', values: ['prism', 'google', 'bing', 'duckduckgo', 'yahoo'] },
  'settings.search.personalize': { kind: 'bool' },
  'settings.shields.adblock': { kind: 'bool' },
  'settings.shields.warnDangerous': { kind: 'bool', onlyOn: true },
  'settings.shields.scanDownloads': { kind: 'bool', onlyOn: true },
  'settings.privacy.httpsFirst': { kind: 'bool', onlyOn: true },
  'settings.privacy.blockThirdPartyCookies': { kind: 'bool' },
  'settings.startup.restore': { kind: 'bool' },
  'settings.startup.sleepAfter': { kind: 'number', min: 0, max: 600 },
  'settings.notify.desktop': { kind: 'bool' },
  'settings.language': { kind: 'text', max: 30 }
}

function getPath(obj: unknown, keys: string[]): unknown {
  return keys.reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj)
}
/** { a: { b: v } } from ["a", "b"], merged onto the current value so siblings stay. */
function patchFor(current: unknown, keys: string[], value: unknown): Record<string, unknown> {
  const [k, ...rest] = keys
  const cur = (current as Record<string, unknown>)?.[k]
  return { [k]: rest.length ? { ...(cur as object), ...patchFor(cur, rest, value) } : value }
}

export interface PrismToolDeps {
  config: ConfigStore
  tabs: TabManager
  library: Library
  history: History
  downloads: Downloads
  spaces: Spaces
  notify: Notifier
  /** Tell an open editor that Claude changed this file, so it reloads. */
  changed?: (kind: 'doc' | 'sheet' | 'slides', id: string) => void
}

/** Tools for running the browser itself: bookmarks, tabs, settings, workflows, docs, widgets. */
export function createPrismTools(d: PrismToolDeps): BrowserTool[] {
  const { config, tabs, library } = d
  const tools: BrowserTool[] = [
    {
      name: 'prism_help',
      tier: 'read',
      internalOnly: true,
      description:
        "Prism's own user guide: exact steps, menu names, settings and shortcuts for using Prism (connecting Google, Briefcase, Runnit, SmartBox, widgets, split view, permissions, sync…). " +
        'Call it before answering any question about how to use or fix Prism. Pass the question or a topic.',
      shape: { question: z.string() },
      summarize: (a) => `Look up Prism help: ${String(a.question).slice(0, 80)}`,
      async run(a) {
        return { content: [{ type: 'text', text: lookup(String(a.question)) }] }
      }
    },
    {
      name: 'bookmarks',
      tier: 'read',
      description: 'List the bookmarks bar.',
      shape: {},
      summarize: () => 'List bookmarks',
      async run() {
        return text(config.bookmarks.map((b, i) => `${i + 1}. ${b.title} — ${b.url}`).join('\n') || 'No bookmarks yet.')
      }
    },
    {
      name: 'edit_dashboard',
      tier: 'navigate',
      internalOnly: true,
      description:
        "Change the user's Prism Dashboard (prism://hub). add: cards with a title and either body (Markdown, for something fixed like a goal or a checklist) or flow (the name of a read-only step workflow whose output shows live, e.g. one you made with save_flow). " +
        'remove: ids of added cards. hide / show: built-in cards (needs-you, tasks, coming-up, tracking, learning, runs). order: card ids top to bottom.',
      shape: {
        add: z.array(z.object({ title: z.string().max(80), body: z.string().max(4000).optional(), flow: z.string().optional(), input: z.string().optional() })).optional(),
        remove: z.array(z.string()).optional(),
        hide: z.array(z.string()).optional(),
        show: z.array(z.string()).optional(),
        order: z.array(z.string()).optional()
      },
      summarize: (a) =>
        `Prism Dashboard: ${[a.add && `add ${(a.add as { title: string }[]).map((c) => `“${c.title}”`).join(', ')}`, a.remove && 'remove cards', a.hide && 'hide cards', a.show && 'show cards', a.order && 'reorder'].filter(Boolean).join(', ')}`,
      async run(a) {
        const cur = config.layout.dashboard ?? { hidden: [], order: [], cards: [] }
        let cards = [...cur.cards]
        for (const c of (a.add as { title: string; body?: string; flow?: string; input?: string }[]) ?? []) {
          if (!c.body && !c.flow) continue
          cards.push({ id: `card-${Date.now().toString(36)}${cards.length}`, title: c.title, body: c.body, flow: c.flow, input: c.input, added: Date.now() })
        }
        const rm = new Set((a.remove as string[]) ?? [])
        cards = cards.filter((c) => !rm.has(c.id))
        const hidden = new Set(cur.hidden)
        for (const h of (a.hide as string[]) ?? []) hidden.add(h)
        for (const s of (a.show as string[]) ?? []) hidden.delete(s)
        const next = { hidden: [...hidden], order: (a.order as string[]) ?? cur.order, cards }
        config.updateLayout({ dashboard: next })
        return text(`Prism Dashboard updated: ${cards.length} added card(s): ${cards.map((c) => `${c.id} "${c.title}"`).join(', ') || 'none'}. Hidden: ${next.hidden.join(', ') || 'none'}.`)
      }
    },
    {
      name: 'edit_bookmarks',
      tier: 'navigate',
      description: 'Add, remove or rename bookmarks on the bookmarks bar. Use url to identify existing ones. Add "prism://hub", "prism://downloads" or a prism://doc/<id> link to make a button for a Prism page.',
      shape: {
        add: z.array(z.object({ title: z.string(), url: z.string() })).optional(),
        remove: z.array(z.string()).optional().describe('URLs to remove'),
        rename: z.array(z.object({ url: z.string(), title: z.string() })).optional()
      },
      summarize: (a) =>
        [a.add && `add ${(a.add as unknown[]).length}`, a.remove && `remove ${(a.remove as unknown[]).length}`, a.rename && `rename ${(a.rename as unknown[]).length}`]
          .filter(Boolean)
          .join(', ')
          .replace(/^./, (c) => `Bookmarks: ${c}`),
      async run(a) {
        let list = [...config.bookmarks]
        const ok = (u: string): boolean => /^(https?:\/\/|prism:\/\/)/.test(u)
        for (const b of (a.add as { title: string; url: string }[]) ?? []) if (ok(b.url) && !list.some((x) => x.url === b.url)) list.push({ id: '', title: b.title.slice(0, 60), url: b.url })
        const rm = new Set((a.remove as string[]) ?? [])
        list = list.filter((b) => !rm.has(b.url))
        for (const r of (a.rename as { url: string; title: string }[]) ?? []) list = list.map((b) => (b.url === r.url ? { ...b, title: r.title.slice(0, 60) } : b))
        config.setBookmarks(list)
        config.reload()
        return text(`Bookmarks bar now has ${list.length} items.`)
      }
    },
    {
      name: 'manage_tabs',
      tier: 'navigate',
      description:
        "Organize the user's tabs (not their contents): switch to, close, group, ungroup, or split two tabs side by side. Tab ids come from list_tabs. " +
        'To open a page for the user use open_for_user.',
      shape: {
        action: z.enum(['activate', 'close', 'group', 'ungroup', 'split', 'unsplit']),
        tabIds: z.array(z.number().int()).optional(),
        groupName: z.string().optional()
      },
      summarize: (a) => `${String(a.action).replace(/^./, (c) => c.toUpperCase())} tab${((a.tabIds as unknown[]) ?? []).length === 1 ? '' : 's'} ${((a.tabIds as number[]) ?? []).join(', ')}`,
      async run(a) {
        const ids = ((a.tabIds as number[]) ?? []).filter((id) => tabs.get(id))
        switch (a.action) {
          case 'activate':
            if (!ids[0]) return fail('Which tab?')
            tabs.activate(ids[0])
            break
          case 'close':
            ids.forEach((id) => tabs.close(id))
            break
          case 'group':
            if (ids.length < 1) return fail('Give the tabs to group.')
            tabs.group(ids, String(a.groupName ?? 'Group').slice(0, 24))
            break
          case 'ungroup':
            tabs.ungroup(ids)
            break
          case 'split':
            if (ids.length !== 2) return fail('Split needs two tab ids.')
            tabs.activate(ids[0])
            tabs.splitWith(ids[1])
            break
          case 'unsplit':
            tabs.unsplit()
            break
        }
        return text('Done.')
      }
    },
    {
      name: 'get_settings',
      tier: 'read',
      description: 'Read the Prism settings Claude is allowed to see and change (appearance, layout, answer style, search, protection, tabs). Secrets are never included.',
      shape: {},
      summarize: () => 'Read settings',
      async run() {
        const root = { theme: { preset: config.theme.preset }, layout: config.layout, settings: config.settings }
        const presets = config.presets.map((p) => p.name).join(', ')
        return text(
          Object.entries(SETTINGS)
            .map(([k, r]) => `${k} = ${JSON.stringify(getPath(root, k.split('.')))}${r.kind === 'enum' ? ` (${r.values.join(' | ')})` : ''}${r.kind === 'bool' && r.onlyOn ? ' (Claude can only turn this on)' : ''}`)
            .join('\n') + `\nAvailable theme presets: ${presets}`
        )
      }
    },
    {
      name: 'change_setting',
      tier: 'navigate',
      description: 'Change one Prism setting from get_settings. Passwords, keys, accounts and sync can never be changed by Claude.',
      shape: { key: z.string(), value: z.union([z.string(), z.number(), z.boolean()]) },
      summarize: (a) => `Set ${String(a.key)} to ${JSON.stringify(a.value)}`,
      async run(a) {
        const key = String(a.key)
        const rule = SETTINGS[key]
        if (!rule) return fail(`Claude can't change ${key}. The user can, in Settings.`)
        let v = a.value
        if (rule.kind === 'enum' && !rule.values.includes(String(v))) return fail(`Use one of: ${rule.values.join(', ')}`)
        if (rule.kind === 'bool') {
          v = v === true || v === 'true'
          if (rule.onlyOn && !v) return fail('Claude can only turn this protection on. The user can turn it off in Settings.')
        }
        if (rule.kind === 'number') v = Math.max(rule.min, Math.min(rule.max, Number(v) || 0))
        if (rule.kind === 'text') v = String(v).slice(0, rule.max)
        const [area, ...keys] = key.split('.')
        if (area === 'theme') {
          if (!config.presets.some((p) => p.name === v)) return fail(`No preset named ${String(v)}.`)
          config.setPreset(String(v))
        } else if (area === 'layout') config.updateLayout(patchFor(config.layout, keys, v) as Partial<Layout>)
        else config.updateSettings(patchFor(config.settings, keys, v) as Partial<Settings>)
        config.reload()
        return text(`Set ${key} to ${JSON.stringify(v)}.`)
      }
    },
    {
      name: 'read_workflow',
      tier: 'read',
      description: 'Read a prompt workflow (workflows/<name>.md) so you can improve it.',
      shape: { name: z.string() },
      summarize: (a) => `Read the workflow /${String(a.name)}`,
      async run(a) {
        const wf = config.workflow(String(a.name))
        if (!wf || !fs.existsSync(wf.file)) return fail(`No prompt workflow named ${String(a.name)}. Step workflows: use list_flows.`)
        return text(fs.readFileSync(wf.file, 'utf8'))
      }
    },
    {
      name: 'save_workflow',
      tier: 'navigate',
      description:
        'Create or replace a prompt workflow: Markdown with frontmatter (name, title, description, input, tools: [..], optional minSeconds, maxTurns, output: doc) and the prompt body using {{input}}, {{title}}, {{url}}. ' +
        'For multi-step automations prefer save_flow.',
      shape: { name: z.string().regex(/^[a-z0-9-]+$/), markdown: z.string().max(20000) },
      summarize: (a) => `Save the workflow /${String(a.name)}`,
      async run(a) {
        const name = String(a.name)
        const dir = path.join(config.dir, 'workflows')
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, `${name}.md`), String(a.markdown))
        config.reload()
        return text(`Saved /${name}.`)
      }
    },
    {
      name: 'create_presentation',
      tier: 'navigate',
      description:
        "Make a presentation (slide deck) and open it in Presentation, Prism's slides editor. Give an outline: each slide has a layout " +
        '(title, section, bullets, two-column, quote, big-number) and its text; keep bullets short (under 12 words, 3 to 5 per slide). ' +
        'Add speaker notes with the details. The user can edit everything afterwards and present or export it as PDF.',
      shape: {
        title: z.string(),
        theme: z.enum(['light', 'dark', 'paper']).optional(),
        slides: z
          .array(
            z.object({
              layout: z.enum(['title', 'section', 'bullets', 'two-column', 'quote', 'big-number']),
              title: z.string().optional(),
              subtitle: z.string().optional(),
              bullets: z.array(z.string()).optional(),
              leftTitle: z.string().optional(),
              left: z.array(z.string()).optional(),
              rightTitle: z.string().optional(),
              right: z.array(z.string()).optional(),
              quote: z.string().optional(),
              by: z.string().optional(),
              number: z.string().optional(),
              caption: z.string().optional(),
              notes: z.string().optional()
            })
          )
          .min(1)
          .max(60)
      },
      summarize: (a) => `Make a presentation "${String(a.title)}" (${(a.slides as unknown[]).length} slides)`,
      async run(a) {
        const data = buildDeck(String(a.title), a.slides as OutlineSlide[], String(a.theme ?? 'light'))
        const id = library.createPresentation(String(a.title), data)
        library.setMeta('slides', id, { source: 'claude' })
        tabs.create(`prism://slides/${id}`)
        return text(`Made the presentation (${data.slides.length} slides) and opened it. It's also in the Briefcase.`)
      }
    },
    {
      name: 'list_files',
      tier: 'read',
      description: "List the user's Prism sheets, docs and pages (id, title, kind).",
      shape: {},
      summarize: () => 'List sheets and docs',
      async run() {
        return text(library.list().map((f) => `${f.kind} ${f.id}: ${f.title}`).join('\n') || 'No files yet.')
      }
    },
    {
      name: 'edit_doc',
      tier: 'navigate',
      description:
        "Change one of the user's Prism docs (by id from the tab or list_files). Content is Markdown. mode: replace (the whole doc), append (add at the end), prepend (add at the top), " +
        'or replace_text: replace only the passage in `find` (exact text from the doc, e.g. the paragraph the user selected) with `markdown`, keeping the rest and its formatting.',
      shape: {
        id: z.string(),
        markdown: z.string(),
        mode: z.enum(['replace', 'append', 'prepend', 'replace_text']).describe('replace_text to change one passage (give find); replace only to rewrite the entire doc'),
        find: z.string().optional().describe('For replace_text: the exact text to replace'),
        title: z.string().optional()
      },
      summarize: (a) =>
        `${a.mode === 'append' ? 'Add to' : a.mode === 'prepend' ? 'Add to the top of' : a.mode === 'replace_text' || a.find ? 'Rewrite part of' : 'Rewrite all of'} the doc "${library.title('doc', String(a.id)) ?? String(a.id)}"`,
      async run(a) {
        const id = String(a.id)
        const doc = library.get('doc', id) as DocData | undefined
        if (!doc) return fail('No doc with that id.')
        const html = mdToHtml(String(a.markdown))
        let next: string
        // A passage to find always means changing just that passage, whatever mode says.
        if (a.mode === 'replace_text' || (a.find && String(a.find).trim())) {
          const found = replacePassage(doc.html, String(a.find ?? ''), html)
          if (!found) return fail("Couldn't find that exact text in the doc. Read the doc again (read_page) and copy the passage exactly, or use mode replace.")
          next = found
        } else next = a.mode === 'append' ? `${doc.html}\n${html}` : a.mode === 'prepend' ? `${html}\n${doc.html}` : html
        library.save('doc', id, { title: a.title ? String(a.title) : doc.title, html: next })
        d.changed?.('doc', id)
        return text(`Updated. It has about ${htmlToText(html).split(/\s+/).length} new words.`)
      }
    },
    {
      name: 'replace_in_doc',
      tier: 'navigate',
      description:
        "Replace one passage of a Prism doc (by id) and keep everything else as it is: the user's selected paragraph, a sentence, a section. find is the exact text now in the doc; markdown is the new text.",
      shape: { id: z.string(), find: z.string().min(1), markdown: z.string() },
      summarize: (a) => `Rewrite part of the doc "${library.title('doc', String(a.id)) ?? String(a.id)}"`,
      async run(a) {
        const id = String(a.id)
        const doc = library.get('doc', id) as DocData | undefined
        if (!doc) return fail('No doc with that id.')
        const next = replacePassage(doc.html, String(a.find), mdToHtml(String(a.markdown)))
        if (!next) return fail("Couldn't find that exact text in the doc. Read it again (read_page) and copy the passage exactly.")
        library.save('doc', id, { ...doc, html: next })
        d.changed?.('doc', id)
        return text('Replaced that passage; the rest of the doc is unchanged.')
      }
    },
    {
      name: 'new_tab_widgets',
      tier: 'navigate',
      description: "List, add or remove widgets on the user's New Tab page. 'add' takes a widget name (from list or the premade library).",
      shape: { action: z.enum(['list', 'add', 'remove']), name: z.string().optional(), instanceId: z.string().optional() },
      summarize: (a) => (a.action === 'list' ? 'List New Tab widgets' : `${a.action === 'add' ? 'Add' : 'Remove'} the ${String(a.name ?? a.instanceId)} widget`),
      async run(a) {
        const board = config.layout.home.board ?? []
        if (a.action === 'list') {
          return text(
            `On the page:\n${board.map((b) => `- ${b.widget} [${b.id}] ${b.w}x${b.h}`).join('\n') || '(none)'}\nAvailable: ${[...config.widgets, ...config.widgetLibrary].map((w) => w.name).join(', ')}`
          )
        }
        if (a.action === 'add') {
          const name = String(a.name ?? '')
          if (config.widgets.some((w) => w.name === name)) config.placeWidget(name)
          else if (config.widgetLibrary.some((w) => w.name === name)) config.addWidget(name)
          else return fail(`No widget named ${name}.`)
          return text(`Added ${name}.`)
        }
        const id = String(a.instanceId ?? '')
        const next = board.filter((b) => b.id !== id && (a.instanceId || b.widget !== a.name))
        config.updateLayout({ home: { ...config.layout.home, board: next } })
        return text(`Removed ${board.length - next.length} widget(s).`)
      }
    },
    {
      name: 'list_modules',
      tier: 'read',
      description: 'List Prism modules: installed or in the store, on or off, and which ones the user (or you) made.',
      shape: {},
      summarize: () => 'List modules',
      async run() {
        return text(
          config.modules
            .map((m) => `- ${m.id}: ${m.title}${m.installed ? (m.enabled ? ' [on]' : ' [off]') : ' [in store]'}${m.mine ? ' [yours]' : ''} — ${m.adds.join(', ')}`)
            .join('\n') || 'No modules.'
        )
      }
    },
    {
      name: 'read_module',
      tier: 'read',
      description: "Read an installed module's files (module.json, CSS, workflows, widgets) before changing it.",
      shape: { id: z.string() },
      summarize: (a) => `Read the module ${String(a.id)}`,
      async run(a) {
        return text(config.readModule(String(a.id)))
      }
    },
    {
      name: 'toggle_module',
      tier: 'navigate',
      description: 'Turn an installed module on or off, or install one from the store catalog.',
      shape: { id: z.string(), on: z.boolean() },
      summarize: (a) => `${a.on ? 'Turn on' : 'Turn off'} the module ${String(a.id)}`,
      async run(a) {
        const m = config.modules.find((x) => x.id === String(a.id))
        if (!m) return fail(`No module named ${String(a.id)}.`)
        if (!m.installed && a.on) config.installModule(m.id)
        else config.setModuleEnabled(m.id, Boolean(a.on))
        config.reload()
        return text(`${m.title} is now ${a.on ? 'on' : 'off'}.`)
      }
    },
    {
      name: 'search_history',
      tier: 'read',
      description: "Search the user's browsing history and past questions (only when they've turned history on).",
      shape: { query: z.string(), limit: z.number().int().min(1).max(50).optional() },
      summarize: (a) => `Search history for "${String(a.query)}"`,
      async run(a) {
        if (!config.settings.privacy.tracking) return fail('History is off. The user can turn it on in Settings.')
        const r = d.history.list(String(a.query), Number(a.limit ?? 20))
        return text([...r.visits.map((v) => `visit ${new Date(v.time).toLocaleString()}: ${v.title} — ${v.url}`), ...r.prompts.map((p) => `asked ${new Date(p.time).toLocaleString()}: ${p.text}`)].join('\n') || 'Nothing found.')
      }
    },
    {
      name: 'downloads',
      tier: 'read',
      description: "List recent downloads with Prism's safety verdicts.",
      shape: {},
      summarize: () => 'List downloads',
      async run() {
        return text(d.downloads.list().slice(0, 30).map((x) => `${x.name} (${x.state}${x.report ? `, ${x.report.verdict}` : ''}) from ${x.url}`).join('\n') || 'No downloads.')
      }
    },
    {
      name: 'virtual_browser',
      tier: 'navigate',
      description: 'Create a virtual browser (separate sign-ins and cookies; throwaway ones forget everything when closed) and open a page in it.',
      shape: { name: z.string().optional(), throwaway: z.boolean().default(false), url: z.string().url().optional() },
      summarize: (a) => `Open a ${a.throwaway ? 'throwaway' : 'new'} virtual browser${a.name ? ` "${String(a.name)}"` : ''}`,
      async run(a) {
        const sp = d.spaces.create(String(a.name ?? ''), Boolean(a.throwaway))
        tabs.create(a.url && /^https?:/.test(String(a.url)) ? String(a.url) : 'prism://home', { space: sp.id })
        return text(`Opened ${sp.name}.`)
      }
    },
    {
      name: 'send_alert',
      tier: 'navigate',
      description: "Send the user a notification: in Prism, Windows, and their phone if they've set up ntfy.",
      shape: { title: z.string().max(120), body: z.string().max(1000) },
      summarize: (a) => `Send an alert: ${String(a.title)}`,
      async run(a) {
        await d.notify.send({ title: String(a.title), body: String(a.body) })
        return text('Sent.')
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

/**
 * Replace one passage of a doc: text that appears as-is in the HTML is swapped inline; otherwise the
 * paragraphs (or list items, headings) whose text makes up the passage are replaced as a block.
 */
export function replacePassage(docHtml: string, find: string, newHtml: string): string | null {
  const want = find.replace(/\s+/g, ' ').trim()
  if (!want) return null
  const inline = newHtml.replace(/^\s*<p>([\s\S]*)<\/p>\s*$/, '$1')
  const at = docHtml.indexOf(want)
  if (at >= 0 && !/^<(ul|ol|h\d|blockquote)/.test(newHtml.trim())) return docHtml.slice(0, at) + inline + docHtml.slice(at + want.length)
  const blocks = [...docHtml.matchAll(/<(p|li|h[1-6]|blockquote|div)\b[^>]*>[\s\S]*?<\/\1>/gi)]
  const textOf = (h: string): string => h.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim()
  for (let i = 0; i < blocks.length; i++) {
    let joined = ''
    for (let j = i; j < blocks.length; j++) {
      joined = `${joined} ${textOf(blocks[j][0])}`.trim()
      if (!want.startsWith(joined.slice(0, Math.min(joined.length, want.length))) && !joined.includes(want)) break
      if (joined.includes(want) || joined === want) {
        const start = blocks[i].index!
        const end = blocks[j].index! + blocks[j][0].length
        return docHtml.slice(0, start) + newHtml + docHtml.slice(end)
      }
    }
  }
  return null
}
