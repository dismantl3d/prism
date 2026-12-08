/**
 * A per-key sliding-window limiter, per server instance. Good enough for the account API; the AI
 * gateway (phase 4) adds limits shared across instances in Firestore.
 */
export class RateLimiter {
  private hits = new Map<string, number[]>()
  private max: number
  private windowMs: number

  constructor(max: number, windowMs: number) {
    this.max = max
    this.windowMs = windowMs
  }

  /** Records a hit; returns how many ms to wait when over the limit, else 0. */
  hit(key: string, now = Date.now()): number {
    const from = now - this.windowMs
    const list = (this.hits.get(key) ?? []).filter((t) => t > from)
    if (list.length >= this.max) {
      this.hits.set(key, list)
      return list[0] + this.windowMs - now
    }
    list.push(now)
    this.hits.set(key, list)
    if (this.hits.size > 50_000) this.sweep(now)
    return 0
  }

  private sweep(now: number): void {
    const from = now - this.windowMs
    for (const [k, v] of this.hits) if (!v.some((t) => t > from)) this.hits.delete(k)
  }
}
