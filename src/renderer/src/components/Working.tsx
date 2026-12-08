import { useEffect, useState } from 'react'
import { TOOL_LABELS, type ToolChip } from '../state'

const clock = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`
}

/** What Claude is doing right now, in words: the latest step, or "Thinking" / "Writing". */
export function activity(tools: ToolChip[], writing: boolean): string {
  const last = tools[tools.length - 1]
  if (writing) return 'Writing'
  if (!last) return 'Thinking'
  const label = TOOL_LABELS[last.name] ?? last.name
  const detail = last.detail && last.detail !== label ? last.detail : ''
  return detail ? `${label} · ${detail}` : label
}

/** Three dots, what's happening, and how long it's been. Shown the moment you send. */
export function Working({ since, tools, writing = false, compact = false }: { since: number; tools: ToolChip[]; writing?: boolean; compact?: boolean }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  return (
    <div className={`working${compact ? ' compact' : ''}`} role="status" aria-live="polite">
      <span className="typing" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="working-what">{activity(tools, writing)}</span>
      <span className="working-time">{clock(Date.now() - since)}</span>
    </div>
  )
}
