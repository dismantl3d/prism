import { Working } from './Working'
import { useEffect, useState } from 'react'
import { mdToHtml } from '@shared/mdToHtml'
import type { UiPayload } from '@shared/types'
import type { RunView } from '../state'
import { TOOL_LABELS, formatStats } from '../state'
import { CloseIcon, DocIcon, ExternalIcon, PageIcon, SheetIcon, SparkIcon, StopIcon } from './icons'
import { Markdown } from './Markdown'
import { Quiz } from './Quiz'
import { Tip } from './Tip'
import { openPrismAccount } from './ClaudeAccess'

export function ToolChips({ tools }: { tools: RunView['tools'] }) {
  if (!tools.length) return null
  return (
    <div className="tool-chips" aria-label="What Claude did">
      {tools.map((t, i) => (
        <Tip key={i} label={t.detail} placement="top">
          <span className="chip" tabIndex={0}>
            {TOOL_LABELS[t.name] ?? t.name}
          </span>
        </Tip>
      ))}
    </div>
  )
}

/** "5.6 s · ≈ $0.002" under a finished answer. */
export function Stats({ stats }: { stats: RunView['stats'] }) {
  const text = formatStats(stats)
  if (!text) return null
  return (
    <Tip label="Time to answer, and the estimated cost of this answer" placement="top">
      <span className="stats" tabIndex={0}>
        {text}
      </span>
    </Tip>
  )
}

/** Copy with a moment of confirmation, so the click visibly did something. */
export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1400)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <button
      className="ghost small"
      onClick={() => {
        void window.prism.copy(text)
        setCopied(true)
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}

/** Save an answer as an editable Prism doc. */
export function SaveAsDocButton({ title, text }: { title: string; text: string }) {
  return (
    <button
      className="ghost small"
      onClick={async () => {
        const id = await window.prism.files.create('doc', title.slice(0, 80))
        await window.prism.files.save('doc', id, { title: title.slice(0, 80), html: mdToHtml(text) })
        void window.prism.tabs.create(`prism://doc/${id}`)
      }}
    >
      Open as doc
    </button>
  )
}

/** An error from Claude, with a one-click fix when the problem is signing in. */
export function ErrorLine({ error }: { error: string }) {
  const needsSignIn = error.startsWith("Prism isn't connected")
  return (
    <div className="error-line" role="alert">
      <p className="error">{error}</p>
      {needsSignIn && (
        <div className="row tight">
          <button className="primary small" onClick={() => void openPrismAccount()}>
            Sign in to Prism
          </button>
          <button
            className="ghost small"
            onClick={async () =>
              window.prism.tabs.navigate((await window.prism.tabs.state()).activeId, 'prism://settings/claude')
            }
          >
            Add API key
          </button>
        </div>
      )}
    </div>
  )
}

const OPENED_ICON = { sheet: SheetIcon, doc: DocIcon, page: PageIcon, widget: PageIcon, module: PageIcon, plan: DocIcon }
const OPENED_LABEL = { sheet: 'Sheet', doc: 'Doc', page: 'Page', widget: 'Widget on New Tab', module: 'Module', plan: 'Learning plan on New Tab' }

/** Quizzes and "made you a sheet" cards that tools attach to an answer. */
export function UiBlocks({ ui, onQuizDone }: { ui: UiPayload[]; onQuizDone?: (summary: string) => void }) {
  return (
    <>
      {ui.map((u, i) => {
        if (u.type === 'quiz') return <Quiz key={i} quiz={u.quiz} onDone={onQuizDone} />
        if (u.type === 'opened') {
          const Icon = OPENED_ICON[u.what]
          return (
            <button key={i} className="made-card" onClick={() => void window.prism.tabs.create(u.url)}>
              <span className="made-icon">
                <Icon size={18} />
              </span>
              <span className="made-text">
                <strong>{u.title}</strong>
                <span>{OPENED_LABEL[u.what]}</span>
              </span>
              <ExternalIcon />
            </button>
          )
        }
        if (u.type === 'mail-draft') {
          // A draft Claude wrote: it opens in SmartBox's compose window to check and send. Nothing is sent from here.
          const d = u.draft
          const q = new URLSearchParams({ compose: '1', to: d.to.map((a) => a.email).join(', '), cc: d.cc.map((a) => a.email).join(', '), su: d.subject, md: d.body })
          if (d.replyTo) q.set('reply', d.replyTo)
          return (
            <div key={i} className="made-card mail-draft-card">
              <span className="made-icon">
                <DocIcon size={18} />
              </span>
              <span className="made-text">
                <strong>{d.subject || 'Email draft'}</strong>
                <span>Draft{d.to.length ? ` to ${d.to.map((a) => a.name || a.email).join(', ')}` : ''} · not sent</span>
                <span className="mail-draft-body">{d.body.slice(0, 400)}</span>
              </span>
              <button className="primary small" onClick={() => void window.prism.tabs.create(`prism://smartbox?${q.toString()}`)}>
                Review in SmartBox
              </button>
            </div>
          )
        }
        if (u.type === 'mail-open') {
          return (
            <button key={i} className="made-card" onClick={() => void window.prism.tabs.create(`prism://smartbox?open=${encodeURIComponent(u.id)}`)}>
              <span className="made-icon">
                <DocIcon size={18} />
              </span>
              <span className="made-text">
                <strong>Open the email</strong>
                <span>In SmartBox</span>
              </span>
              <ExternalIcon />
            </button>
          )
        }
        return null
      })}
    </>
  )
}

const DOCK = '[[DOCK]]'

export function AnswerPanel({ run, onClose, onDock }: { run: RunView; onClose: () => void; onDock: (prompt: string) => void }) {
  // The search-bar Claude hands bigger questions to the dock instead of answering them.
  const trimmed = run.text.trim()
  const toDock = trimmed.startsWith(DOCK) || (run.running && trimmed.length > 0 && DOCK.startsWith(trimmed))
  const stop = (): void => void window.prism.claude.cancel(run.id)
  const close = (): void => {
    if (run.running) stop()
    onClose()
  }
  return (
    <section
      className="answer"
      aria-live="polite"
      aria-label="Claude's answer"
      data-running={run.running ? 'true' : 'false'}
      onKeyDown={(e) => e.key === 'Escape' && close()}
    >
      <header>
        <span className="answer-badge">
          <SparkIcon size={14} />
        </span>
        <span className="answer-title">{run.title}</span>
        <span className="spacer" />
        {!run.running && <Stats stats={run.stats} />}
        {run.running ? (
          <button className="ghost small" onClick={stop}>
            <StopIcon size={14} /> Stop
          </button>
        ) : (
          run.text && !toDock && (
            <>
              <SaveAsDocButton title={run.title} text={run.text} />
              <CopyButton text={run.text} />
            </>
          )
        )}
        <Tip label="Close" shortcut="Esc" placement="left">
          <button className="icon-button" aria-label="Close answer" onClick={close}>
            <CloseIcon />
          </button>
        </Tip>
      </header>
      <div className="answer-body">
        {toDock ? (
          !run.running || trimmed.startsWith(DOCK) ? (
            <div className="answer-dock">
              <p>
                <strong>This one's better in the Claude dock.</strong> There Claude can take several steps, use more tools, and you can follow up.
              </p>
              <button
                className="primary small"
                autoFocus
                onClick={() => {
                  onDock(run.title)
                  close()
                }}
              >
                <SparkIcon size={13} /> Continue in the dock
              </button>
            </div>
          ) : (
            <Working since={run.started} tools={run.tools} writing={false} compact={false} />
          )
        ) : (
          <>
            <ToolChips tools={run.tools} />
            {run.text && <Markdown text={run.text} />}
            {run.running && <Working since={run.started} tools={run.tools} writing={Boolean(run.text)} compact={Boolean(run.text)} />}
          </>
        )}
        <UiBlocks ui={run.ui} />
        {run.error && <ErrorLine error={run.error} />}
      </div>
    </section>
  )
}
