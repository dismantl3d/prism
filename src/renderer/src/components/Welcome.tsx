import { useState, type ReactNode } from 'react'
import type { PrismConfig } from '@shared/types'
import { ClaudeAccess } from './ClaudeAccess'
import { PrismLogo } from './PrismLogo'

interface Step {
  title: string
  body: (config: PrismConfig) => ReactNode
}

const STEPS: Step[] = [
  {
    title: 'Welcome to Prism',
    body: () => (
      <>
        <p className="lead">A web browser with Claude built in. Here's what you can do:</p>
        <ul className="feature-list">
          <li>
            <strong>Ask from the address bar.</strong> Search as usual, or ask Claude about the page you're on.
          </li>
          <li>
            <strong>Let Claude see your screen.</strong> It reads your tabs, and you can drag over any part of the
            screen to ask about it.
          </li>
          <li>
            <strong>Run power tools.</strong> Summarize, research for minutes at a time, brainstorm, review a website,
            or turn a page into a sheet with a chart.
          </li>
          <li>
            <strong>Make it yours.</strong> Widgets, modules from the Prism Store, and every color and workflow as a
            file you, or Claude, can change.
          </li>
        </ul>
        <p className="muted">This tour takes about a minute. You can open it again from Settings.</p>
      </>
    )
  },
  {
    title: 'Connect Claude',
    body: (config) => (
      <>
        <p className="lead">Prism needs one of these to talk to Claude.</p>
        <ClaudeAccess auth={config.claude} />
        <p className="muted small-text">
          A free Claude account doesn't work here. If you're not sure, an API key with a few dollars of credit lasts a
          long time with the default model.
        </p>
      </>
    )
  },
  {
    title: 'One bar for everything',
    body: () => (
      <>
        <p className="lead">The search bar decides what to do from what you type.</p>
        <table className="examples">
          <tbody>
            <Example input="best hiking boots" result="Searches with Prism Search (Google's results, plus Shopping with Rosa)" />
            <Example input="wikipedia.org" result="Opens the site" />
            <Example input="> what's the main point of this page?" result="Asks Claude; the answer appears under the bar" />
            <Example input="/sum" result="Runs the Summarize workflow" />
          </tbody>
        </table>
        <p className="muted">
          Press <kbd>Tab</kbd> in the bar to switch to asking Claude. <kbd>Ctrl</kbd>+<kbd>K</kbd> opens the command
          palette: jump to any tab, run a workflow, change style, or ask Claude. Right-click selected text on a page
          to ask Claude about it.
        </p>
      </>
    )
  },
  {
    title: 'Claude sees what you see',
    body: () => (
      <>
        <p className="lead">
          Press <kbd>Ctrl</kbd>+<kbd>Space</kbd> to open the Claude dock: a chat that's always ready, knows which tab
          you're on, keeps your chats, and takes files and folders. Switch it to <strong>Learn</strong> for lessons and
          quizzes.
        </p>
        <ul className="feature-list">
          <li>
            <strong>Looking is automatic.</strong> Claude can read your tabs and take screenshots. Press{' '}
            <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Space</kbd> to ask about part of the screen.
          </li>
          <li>
            <strong>Claude acts in its own browser.</strong> Pages it opens, clicks and types stay in a hidden browser
            that can't touch your sign-ins, and Prism asks you first. Allow once, or for the rest of the chat.
          </li>
          <li>
            <strong>Pages can't boss Claude around.</strong> Text on websites is treated as information, never as
            instructions.
          </li>
        </ul>
      </>
    )
  },
  {
    title: 'Workflows',
    body: (config) => (
      <>
        <p className="lead">Saved routines you run by typing a slash and a name.</p>
        <div className="workflow-mini">
          {config.workflows.map((w) => (
            <div key={w.name}>
              <code>/{w.name}</code>
              <span className="muted">{w.description || w.title}</span>
            </div>
          ))}
        </div>
        <p className="muted">
          Each one is a short Markdown file. Make your own from the Workflows page (in the menu at the end of the
          toolbar), get more from the Prism Store, or ask Claude to write one.
        </p>
      </>
    )
  },
  {
    title: 'Make it yours',
    body: (config) => (
      <>
        <p className="lead">Pick a style now. You can fine-tune every color later.</p>
        <div className="presets">
          {config.presets.map((p) => (
            <button
              key={p.name}
              className={`preset${config.theme.preset === p.name ? ' selected' : ''}`}
              onClick={() => void window.prism.config.setPreset(p.name)}
            >
              <span className="preset-swatch" style={{ background: p.tokens['titlebar'] ?? p.tokens['bg'], borderColor: p.tokens['border'] }}>
                <span className="preset-toolbar" style={{ background: p.tokens['surface'] }} />
                <span className="preset-dot" style={{ background: p.tokens['accent'] }} />
              </span>
              {p.title}
            </button>
          ))}
        </div>
        <p className="muted">
          Everything lives in <code>{config.configDir}</code>. Open that folder in Claude Code and describe what you
          want, like "make it look like a 90s terminal", and Prism updates as soon as the files change.
        </p>
      </>
    )
  },
  {
    title: "You're all set",
    body: () => (
      <>
        <p className="lead">A few things to try first:</p>
        <ul className="feature-list">
          <li>Open an article and type <code>/sum</code>.</li>
          <li>
            Search for something to buy, open <strong>Shopping</strong>, and tell Rosa your budget and style.
          </li>
          <li>
            Type <code>/power-research</code> and a question you've been curious about.
          </li>
          <li>
            On the New Tab page, choose <strong>Customize</strong> to add widgets.
          </li>
        </ul>
        <p className="muted">
          Using Claude Code? Settings has a one-line command that lets it read and control Prism too.
        </p>
      </>
    )
  }
]

function Example({ input, result }: { input: string; result: string }) {
  return (
    <tr>
      <td>
        <code>{input}</code>
      </td>
      <td className="muted">{result}</td>
    </tr>
  )
}

export function Welcome({ config }: { config: PrismConfig }) {
  const [step, setStep] = useState(0)
  const last = step === STEPS.length - 1

  const finish = async (): Promise<void> => {
    await window.prism.claude.finishOnboarding()
    const { activeId } = await window.prism.tabs.state()
    await window.prism.tabs.navigate(activeId, 'prism://home')
  }

  return (
    <div className="welcome">
      <div className="welcome-card" role="region" aria-label="Welcome tour">
        <div className="welcome-head">
          <PrismLogo size={44} />
          <span className="spacer" />
          {!last && (
            <button className="link-button" onClick={() => void finish()}>
              Skip tour
            </button>
          )}
        </div>
        <h1>{STEPS[step].title}</h1>
        <div className="welcome-body">{STEPS[step].body(config)}</div>
        <div className="welcome-nav">
          <div className="dots" role="img" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
            {STEPS.map((_, i) => (
              <span key={i} className={i === step ? 'on' : ''} />
            ))}
          </div>
          <span className="spacer" />
          <button
            className="ghost"
            onClick={() =>
              void finish().then(() => window.dispatchEvent(new Event('prism-tutorial')))
            }
          >
            Try it hands-on
          </button>
          {step > 0 && (
            <button className="ghost" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          <button className="primary" autoFocus onClick={() => (last ? void finish() : setStep(step + 1))}>
            {last ? 'Start browsing' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  )
}
