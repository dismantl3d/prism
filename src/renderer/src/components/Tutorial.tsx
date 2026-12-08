import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CheckIcon, CloseIcon } from './icons'

/** What the tutorial watches to know a step is done. Counters only ever go up. */
export interface TourSignals {
  url: string
  readable: boolean
  answers: number
  dockOpen: boolean
  dockSent: number
  readerOpen: boolean
  lensOpened: number
  tabCount: number
  groups: number
}

interface Step {
  title: string
  body: ReactNode
  /** The UI element to point at. */
  target?: string
  /** Done when this is true, given the signals now and when the step began. */
  done?: (now: TourSignals, start: TourSignals) => boolean
  action?: { label: string; run: () => void }
}

const kbd = (k: string): ReactNode => <kbd>{k}</kbd>

/**
 * The hands-on tour: a coach bar under the toolbar that points at the real controls and moves on
 * only when you've done the step yourself. It runs in a throwaway virtual browser, so nothing is kept.
 */
export function Tutorial({ signals, onExit }: { signals: TourSignals; onExit: () => void }) {
  const { prism } = window
  const steps: Step[] = [
    {
      title: 'Welcome to your practice browser',
      body: <>This is a throwaway virtual browser: try anything. When you finish, it's erased, with no history or sign-ins left behind.</>
    },
    {
      title: 'Search the web',
      body: <>Click the address bar, type something like <em>how do rainbows form</em>, and press {kbd('Enter')}.</>,
      target: '.toolbar .omnibar',
      done: (n) => n.url.startsWith('prism://search')
    },
    {
      title: 'Ask Claude from the address bar',
      body: <>Start with {kbd('>')} to ask Claude instead of searching, e.g. <em>&gt; why is the sky blue</em>, then {kbd('Enter')}. The answer appears right under the toolbar.</>,
      target: '.toolbar .omnibar',
      done: (n, s) => n.answers > s.answers
    },
    {
      title: 'Open the Claude panel',
      body: <>Click the sparkle button on the right of the toolbar, or press {kbd('Ctrl')}+{kbd('Space')}.</>,
      target: '.claude-button',
      done: (n) => n.dockOpen
    },
    {
      title: 'Chat about what you see',
      body: <>In the panel, ask something about this page, like <em>Summarize this</em>, and send it.</>,
      target: '.dock textarea',
      done: (n, s) => n.dockSent > s.dockSent
    },
    {
      title: 'Open an article',
      body: <>Open any article, or use the sample.</>,
      action: { label: 'Open a sample article', run: () => void prism.tabs.state().then((t) => prism.tabs.navigate(t.activeId, 'https://en.wikipedia.org/wiki/Rainbow')) },
      done: (n) => n.readable
    },
    {
      title: 'Read without clutter',
      body: <>Click the book icon in the toolbar for reading mode. Try a different text size or <em>Read aloud</em>.</>,
      target: '[aria-label="Reading mode"]',
      done: (n) => n.readerOpen
    },
    {
      title: 'Ask about part of the screen',
      body: <>Close reading mode, then press {kbd('Ctrl')}+{kbd('Shift')}+{kbd('Space')} (or the lens button) and drag over something on the page.</>,
      target: '[aria-label="Ask about part of the screen"]',
      done: (n, s) => n.lensOpened > s.lensOpened
    },
    {
      title: 'Organize tabs',
      body: <>Open another tab with {kbd('Ctrl')}+{kbd('T')}, then right-click a tab and choose <em>Add Tab to New Group</em>.</>,
      target: '.tabs',
      done: (n) => n.groups > 0
    },
    {
      title: 'Meet the Prism Dashboard',
      body: <>Workflows, skills, price tracking and learning live here. Open it from the ⋮ menu, or the house button next to the Claude button in the toolbar.</>,
      done: (n) => n.url.startsWith('prism://hub')
    },
    {
      title: "You're all set",
      body: <>That's the tour. Close the practice browser and everything you did here disappears.</>
    }
  ]

  const [i, setI] = useState(0)
  const start = useRef<TourSignals>(signals)
  const step = steps[i]
  const last = i === steps.length - 1

  // Remember where the counters were when each step began.
  useEffect(() => {
    start.current = signals
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i])

  // Move on by itself once the user has done the step.
  useEffect(() => {
    if (step.done?.(signals, start.current)) {
      const t = setTimeout(() => setI((x) => Math.min(x + 1, steps.length - 1)), 700)
      return () => clearTimeout(t)
    }
    return undefined
  })

  // Point at the control this step is about.
  useEffect(() => {
    if (!step.target) return
    const el = document.querySelector(step.target)
    el?.classList.add('tour-target')
    return () => el?.classList.remove('tour-target')
  }, [i, step.target, signals.dockOpen, signals.url])

  const complete = Boolean(step.done?.(signals, start.current))
  return (
    <div className="tour" role="dialog" aria-label="Interactive tutorial" aria-live="polite">
      <span className="tour-count">
        {i + 1}/{steps.length}
      </span>
      <div className="tour-text">
        <strong>
          {complete && <CheckIcon size={14} />} {step.title}
        </strong>
        <span>{step.body}</span>
      </div>
      <div className="tour-bar" aria-hidden="true">
        <span style={{ width: `${((i + (complete ? 1 : 0)) / (steps.length - 1)) * 100}%` }} />
      </div>
      {step.action && !complete && (
        <button className="ghost small" onClick={step.action.run}>
          {step.action.label}
        </button>
      )}
      {!step.done || last ? (
        <button className="primary small" onClick={() => (last ? onExit() : setI(i + 1))}>
          {last ? 'Close practice browser' : i === 0 ? 'Start' : 'Next'}
        </button>
      ) : (
        <button className="ghost small" onClick={() => setI(i + 1)}>
          Skip step
        </button>
      )}
      {!last && (
        <button className="icon-button small" aria-label="End tutorial" title="End tutorial" onClick={onExit}>
          <CloseIcon size={13} />
        </button>
      )}
    </div>
  )
}
