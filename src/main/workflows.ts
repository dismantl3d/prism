import type { WorkflowInfo } from '@shared/types'

/** Tools a workflow gets when its frontmatter doesn't list any. */
export const DEFAULT_WORKFLOW_TOOLS = ['list_tabs', 'read_page', 'screenshot', 'scroll']

export interface WorkflowDef extends WorkflowInfo {
  body: string
  /** Tool-call budget for long workflows (default 20). */
  maxTurns?: number
}

/**
 * A workflow is a Markdown file:
 *
 *   ---
 *   name: sum
 *   title: Summarize this page
 *   description: A short summary of the current tab
 *   input: optional focus for the summary
 *   tools: [read_page, screenshot]
 *   minSeconds: 180        (optional: keep working at least this long)
 *   maxTurns: 60           (optional: tool-call budget, default 20)
 *   output: doc            (optional: save the answer as a Prism doc)
 *   ---
 *   Summarize {{title}} ({{url}}). Focus: {{input}}
 */
export function parseWorkflow(text: string, file: string, fallbackName: string): WorkflowDef {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
  const meta: Record<string, string> = {}
  let body = text
  if (m) {
    body = m[2]
    for (const line of m[1].split(/\r?\n/)) {
      const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line)
      if (kv) meta[kv[1].toLowerCase()] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2')
    }
  }
  const name = (meta.name || fallbackName).toLowerCase().replace(/[^a-z0-9_-]/g, '-')
  const tools = meta.tools
    ? meta.tools
        .replace(/^\[|\]$/g, '')
        .split(',')
        .map((t) => t.trim().replace(/^(["'])(.*)\1$/, '$2'))
        .filter(Boolean)
    : DEFAULT_WORKFLOW_TOOLS
  return {
    name,
    title: meta.title || name,
    description: meta.description || '',
    input: meta.input || undefined,
    tools,
    file,
    minSeconds: meta.minseconds ? Math.min(1800, Math.max(0, Number(meta.minseconds) || 0)) || undefined : undefined,
    maxTurns: meta.maxturns ? Math.min(200, Math.max(1, Number(meta.maxturns) || 20)) : undefined,
    output: meta.output === 'doc' ? 'doc' : undefined,
    body: body.trim()
  }
}

export function renderWorkflow(
  wf: WorkflowDef,
  vars: { input: string; url: string; title: string }
): string {
  const values: Record<string, string> = {
    input: vars.input || '(none given)',
    url: vars.url,
    title: vars.title,
    date: new Date().toDateString()
  }
  return wf.body.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, key: string) => values[key] ?? all)
}

export const NEW_WORKFLOW_TEMPLATE = `---
name: my-workflow
title: My workflow
description: What this workflow does, in one line
input: what to type after /my-workflow (delete this line if it takes no input)
tools: [read_page, screenshot, search_google, open_tab, close_tab]
---
You are running the "My workflow" routine in Prism.

The user is on "{{title}}" ({{url}}). Their input: {{input}}

Steps:
1. ...
2. ...

Finish with a short Markdown answer.
`
