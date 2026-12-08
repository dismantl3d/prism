import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { FlowDef } from '@shared/types'
import type { BrowserTool } from './browserTools'
import { validate, type Flows } from './flows'
import type { Reputation } from './shields'
import type { Skills } from './skills'
import type { Trackers } from './tracker'

const text = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }] })
const fail = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }], isError: true })

const step: z.ZodType = z.lazy(() =>
  z
    .object({
      id: z.string().regex(/^[a-z][a-z0-9_]*$/i),
      type: z.enum(['search', 'open', 'claude', 'extract', 'forEach', 'if', 'save', 'notify', 'track'])
    })
    .passthrough()
)

/** Tools for price tracking, step workflows, skills and site checks. */
export function createPowerTools(d: { trackers: Trackers; flows: Flows; skills: Skills; reputation: Reputation }): BrowserTool[] {
  const tools: BrowserTool[] = [
    {
      name: 'track_price',
      tier: 'navigate',
      description:
        'Start tracking a price: a product page URL, or a search query for things like gold, flights or concert tickets. ' +
        'Prism checks it on a schedule and alerts the user (in Prism and on their phone) at the target price, on drops, and at all-time lows.',
      shape: {
        name: z.string().describe('Short name, e.g. "Sony WH-1000XM6" or "Gold (1 oz)"'),
        url: z.string().url().optional().describe('Product or ticket page, when there is one'),
        query: z.string().optional().describe('What to search for when there is no single page'),
        kind: z.enum(['product', 'tickets', 'commodity', 'other']).optional(),
        target: z.number().positive().optional().describe('Alert when the price is at or below this'),
        everyHours: z.number().min(1).max(168).optional().describe('Hours between checks (default 6)')
      },
      summarize: (a) => `Track the price of ${String(a.name)}${a.target ? ` (alert at ${String(a.target)})` : ''}`,
      async run(a) {
        const t = d.trackers.add({
          name: String(a.name),
          url: a.url as string | undefined,
          query: a.query as string | undefined,
          kind: a.kind as never,
          target: a.target as number | undefined,
          every: a.everyHours as number | undefined
        })
        return text(`Tracking "${t.name}" every ${t.every} hours. The first check is running now; it shows in the Prism Dashboard under Tracking.`)
      }
    },
    {
      name: 'list_trackers',
      tier: 'read',
      description: "List the user's price trackers with their latest price, lowest price and target.",
      shape: {},
      summarize: () => 'List price trackers',
      async run() {
        const list = d.trackers.all()
        if (!list.length) return text('No price trackers yet.')
        return text(
          list
            .map((t) => {
              const p = t.history.map((h) => h.price)
              return `- ${t.name} [${t.id}]: now ${p.length ? p[p.length - 1] : '?'} ${t.currency}, low ${p.length ? Math.min(...p) : '?'}, target ${t.target ?? 'none'}${t.error ? ` (last check: ${t.error})` : ''}`
            })
            .join('\n')
        )
      }
    },
    {
      name: 'list_flows',
      tier: 'read',
      description: 'List the step workflows the user has (name, what it does, what input it takes).',
      shape: {},
      summarize: () => 'List workflows',
      async run() {
        return text(d.flows.list.map((f) => `- ${f.name}: ${f.description}${f.input ? ` (input: ${f.input})` : ''}`).join('\n') || 'No workflows yet.')
      }
    },
    {
      name: 'run_flow',
      tier: 'navigate',
      description: 'Run one of the user\'s step workflows and return its output.',
      shape: { name: z.string(), input: z.string().optional() },
      summarize: (a) => `Run the workflow ${String(a.name)}`,
      async run(a) {
        const run = await d.flows.runToEnd(String(a.name), String(a.input ?? ''))
        if (run.status !== 'done') return fail(run.error ?? `The workflow ${run.status}.`)
        return text(`Workflow finished.\n${(run.output ?? '').slice(0, 12000)}`)
      }
    },
    {
      name: 'save_flow',
      tier: 'navigate',
      description:
        'Create or replace a step workflow (saved as flows/<name>.flow.json). Steps run in order; each has an id and a type:\n' +
        '- search {query, kind?: all|videos|images|shopping, limit?} → list of {title,url,snippet}\n' +
        '- open {url, chars?} → page text (read in Claude\'s private browser)\n' +
        '- claude {prompt} → text (one quick Claude call, no tools)\n' +
        '- extract {from: step id, fields: [..]} → JSON object or list\n' +
        '- forEach {items: step id, limit?, steps: [...]} → runs steps with {{item}}, {{index}}\n' +
        '- if {value, op: contains|equals|below|above|empty|notEmpty, compare?, then: [...], else?: [...]}\n' +
        '- save {as: doc|sheet, title, content} (sheet content: a step id with a list of objects)\n' +
        '- notify {title, body} (in Prism, desktop, and phone if set up)\n' +
        '- track {name, url?, query?, target?}\n' +
        'Templates: {{input}}, {{date}}, {{stepId}}, {{stepId.0.url}}, {{item.title}}. ' +
        'Prefer plain steps over claude steps; use claude only where judgment or writing is needed. Optional schedule: {every: hour|day|week, at?: "08:00", enabled, input?}.',
      shape: {
        name: z.string().regex(/^[a-z0-9-]+$/),
        title: z.string(),
        description: z.string(),
        input: z.string().optional().describe('What the user types after /name'),
        schedule: z.object({ every: z.enum(['hour', 'day', 'week']), at: z.string().optional(), enabled: z.boolean(), input: z.string().optional() }).optional(),
        steps: z.array(step).min(1),
        testInput: z.string().optional().describe('Input for the test run (defaults to schedule.input)')
      },
      summarize: (a) => `Save the workflow ${String(a.name)}${(a.schedule as { at?: string; every?: string } | undefined)?.every ? ` (runs every ${String((a.schedule as { every: string }).every)})` : ''}`,
      async run(a) {
        const { testInput, ...rest } = a as unknown as FlowDef & { testInput?: string }
        const def = rest as FlowDef
        // Check and test it first (no alerts, files or trackers), so a broken workflow is never saved.
        const problems = validate(def)
        if (problems.length) return fail(`Not saved. Fix these and call save_flow again:\n- ${problems.join('\n- ')}`)
        const t = await d.flows.test(def, String(testInput ?? def.schedule?.input ?? ''))
        const steps = t.steps.map((s) => `${s.status === 'done' ? 'ok' : s.status}: ${s.label}${s.detail ? ` → ${s.detail}` : ''}`).join('\n')
        if (t.status !== 'done') return fail(`Not saved: the test run failed.\n${steps}\nError: ${t.error}\nFix the workflow and call save_flow again.`)
        const saved = d.flows.save(def)
        return text(
          `Tested and saved /${saved.name}.\nTest run:\n${steps}\nWhat the user gets:\n${(t.output ?? '').slice(0, 2500)}\n` +
            'If that output is not what the user asked for (empty, generic, wrong format), fix the workflow and save it again before replying.'
        )
      }
    },
    {
      name: 'use_skill',
      tier: 'read',
      internalOnly: true,
      description: 'Load the instructions of one of the user\'s skills (listed in your system prompt).',
      shape: { name: z.string() },
      summarize: (a) => `Use the ${String(a.name)} skill`,
      async run(a) {
        const body = d.skills.get(String(a.name))
        return body ? text(body) : fail(`No enabled skill named ${String(a.name)}.`)
      }
    },
    {
      name: 'save_skill',
      tier: 'navigate',
      description: 'Save a reusable skill: short instructions Claude follows for a kind of task (skills/<name>.md).',
      shape: { name: z.string(), title: z.string(), description: z.string(), instructions: z.string() },
      summarize: (a) => `Save the skill ${String(a.title)}`,
      async run(a) {
        d.skills.save(String(a.name), String(a.title), String(a.description), String(a.instructions))
        return text('Saved. It shows in the Prism Dashboard under Skills.')
      }
    },
    {
      name: 'check_site',
      tier: 'read',
      description: 'Check how trustworthy a website is: domain age, phishing lists, look-alike names, HTTPS. Returns a 0-100 score with reasons.',
      shape: { url: z.string() },
      summarize: (a) => `Check ${String(a.url)}`,
      async run(a) {
        const r = await d.reputation.check(String(a.url))
        if (!r) return fail('That is not a web address.')
        return text(`${r.host}: ${r.score}/100 (${r.verdict})\n${r.signals.map((s) => `${s.good ? '+' : '-'} ${s.text}`).join('\n')}`)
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
