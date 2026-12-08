import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { ApprovalDecision, ApprovalRequest, ApprovalSource } from '@shared/types'

/**
 * Asks the user before Claude navigates, clicks or types. A "scope" is one dock chat, one run,
 * or the external MCP connection; "allow for this scope" covers later calls of the same tool.
 */
export class ApprovalCenter extends EventEmitter {
  private pending = new Map<string, { req: ApprovalRequest; resolve: (d: ApprovalDecision) => void }>()
  private scopeAllows = new Map<string, Set<string>>()

  async check(opts: {
    scope: string
    source: ApprovalSource
    requester: string
    tool: string
    summary: string
    input: Record<string, unknown>
    signal?: AbortSignal
    preview?: string
    /** Ask every time: "allow for this chat" isn't offered and earlier choices don't count. */
    onceOnly?: boolean
  }): Promise<boolean> {
    if (!opts.onceOnly && this.scopeAllows.get(opts.scope)?.has(opts.tool)) return true
    const req: ApprovalRequest = {
      id: randomUUID(),
      source: opts.source,
      requester: opts.requester,
      tool: opts.tool,
      summary: opts.summary,
      input: opts.input,
      preview: opts.preview,
      onceOnly: opts.onceOnly
    }
    const decision = await new Promise<ApprovalDecision>((resolve) => {
      this.pending.set(req.id, { req, resolve })
      opts.signal?.addEventListener('abort', () => this.respond(req.id, 'deny'), { once: true })
      this.emit('change', this.list())
    })
    if (decision === 'scope' && !opts.onceOnly) {
      if (!this.scopeAllows.has(opts.scope)) this.scopeAllows.set(opts.scope, new Set())
      this.scopeAllows.get(opts.scope)!.add(opts.tool)
    }
    return decision !== 'deny'
  }

  respond(id: string, decision: ApprovalDecision): void {
    const entry = this.pending.get(id)
    if (!entry) return
    this.pending.delete(id)
    entry.resolve(decision)
    this.emit('change', this.list())
  }

  /** Forget the "allow for this chat/run" choices made in a scope. */
  clearScope(scope: string): void {
    this.scopeAllows.delete(scope)
  }

  denyAll(): void {
    for (const id of [...this.pending.keys()]) this.respond(id, 'deny')
  }

  list(): ApprovalRequest[] {
    return [...this.pending.values()].map((p) => p.req)
  }
}
