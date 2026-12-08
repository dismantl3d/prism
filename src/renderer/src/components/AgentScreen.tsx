import { useEffect, useRef, useState } from 'react'
import type { AgentActivity } from '@shared/types'
import { ChevronDownIcon, ChevronRightIcon, CursorIcon, ExternalIcon, StopIcon } from './icons'

const ACTIVE_MS = 45_000
const host = (url: string): string => {
  try {
    return new URL(url).host || url
  } catch {
    return url
  }
}

/**
 * "Claude's screen": while Claude works in a page (its own hidden browser, or a tab you handed
 * over) the dock shows a live picture of that page and the steps it takes, with Stop.
 */
export function AgentScreen({ onStop }: { onStop: () => void }) {
  const { prism } = window
  const [steps, setSteps] = useState<AgentActivity[]>([])
  const [frame, setFrame] = useState<string | null>(null)
  const [open, setOpen] = useState(true)
  const [now, setNow] = useState(Date.now())
  const last = steps[steps.length - 1]
  const lastRef = useRef(last)
  lastRef.current = last

  useEffect(
    () =>
      prism.agentView.onActivity((a) => {
        // Reading a user tab without acting in it isn't "using the screen".
        if (!a.agent && ['read_page', 'screenshot', 'find'].includes(a.tool)) return
        setSteps((s) => [...s.filter((x) => Date.now() - x.at < 10 * 60_000).slice(-30), a])
        setNow(Date.now())
      }),
    []
  )

  const active = Boolean(last && now - last.at < ACTIVE_MS)

  // Refresh the picture about once a second while it's on screen and Claude is active.
  useEffect(() => {
    if (!active || !open || !last) return
    let stop = false
    const tick = async (): Promise<void> => {
      const l = lastRef.current
      if (!l || stop) return
      const img = await prism.agentView.frame(l.tabId)
      if (!stop && img) setFrame(img)
    }
    void tick()
    const t = setInterval(() => {
      setNow(Date.now())
      void tick()
    }, 1000)
    return () => {
      stop = true
      clearInterval(t)
    }
  }, [active, open, last?.tabId])

  if (!last || !active) return null
  const recent = steps.filter((s) => s.tabId === last.tabId).slice(-5)

  return (
    <section className="agent-screen" aria-label="Claude's screen">
      <header>
        <button className="agent-screen-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? <ChevronDownIcon size={13} /> : <ChevronRightIcon size={13} />}
          <span className="agent-live" aria-hidden="true" />
          <strong>{last.agent ? "Claude's browser" : 'Your tab'}</strong>
          <span className="muted">{host(last.url)}</span>
        </button>
        <span className="spacer" />
        {last.agent ? (
          <button className="icon-button small" title="Open this page in a tab" aria-label="Open this page in a tab" onClick={() => void prism.agentView.openTab(last.tabId)}>
            <ExternalIcon size={13} />
          </button>
        ) : (
          <button className="link small-text" onClick={() => void prism.tabs.setControl(last.tabId, false)}>
            Take back control
          </button>
        )}
        <button
          className="ghost small danger"
          onClick={() => {
            if (last.source === 'run') void prism.claude.cancel(last.scope)
            else onStop()
          }}
        >
          <StopIcon size={11} /> Stop
        </button>
      </header>
      {open && (
        <>
          <div className="agent-frame">
            {frame ? <img src={frame} alt={`What Claude sees: ${last.title || host(last.url)}`} /> : <div className="agent-frame-empty muted">Loading the page…</div>}
          </div>
          <ol className="agent-steps">
            {recent.map((s, i) => (
              <li key={`${s.at}-${i}`} className={`${s.ok ? '' : 'bad'}${i === recent.length - 1 ? ' current' : ''}`}>
                <CursorIcon size={11} />
                <span>{s.summary}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  )
}
