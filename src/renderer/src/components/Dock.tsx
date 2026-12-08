import { Working } from './Working'
import { AgentScreen } from './AgentScreen'
import { useEffect, useRef, useState } from 'react'
import type { Attachment, ChatInfo, ChatMode, DockStatus, TabInfo } from '@shared/types'
import { formatBytes, type DockMessage } from '../state'
import { CopyButton, ErrorLine, SaveAsDocButton, Stats, ToolChips, UiBlocks } from './AnswerPanel'
import {
  BackIcon,
  ChatIcon,
  ClipIcon,
  CloseIcon,
  FileIcon,
  FolderIcon,
  ImageIcon,
  LearnIcon,
  LensIcon,
  PlusIcon,
  SendIcon,
  StopIcon,
  TrashIcon
} from './icons'
import { Markdown } from './Markdown'
import { toast } from './Toasts'
import { SiteIcon } from './TabIcon'
import { Tip } from './Tip'

interface Props {
  messages: DockMessage[]
  status: DockStatus
  statusMessage?: string
  activeTab?: TabInfo
  width: number
  focusSignal: number
  /** Start a message for the user to finish (e.g. "Edit my widget…"). */
  seed: { n: number; text: string }
  /** Called once the dock has taken the seeded text, so reopening the dock doesn't bring it back. */
  onSeedUsed?: () => void
  chats: ChatInfo[]
  chat?: ChatInfo
  mode: ChatMode
  pending: Attachment[]
  onPending: (list: Attachment[]) => void
  onSend: (text: string, attachments: Attachment[]) => void
  onMode: (mode: ChatMode) => void
  /** Manual asks before each action; Auto only for sensitive ones. */
  permissionMode: 'manual' | 'auto'
  onPermissionMode: (mode: 'manual' | 'auto') => void
  onLens: () => void
  onClose: () => void
  onResize: (width: number) => void
  /** Shrink to a slim rail; Claude keeps working. */
  onCollapse?: () => void
  /** Drawn inside a page (Prism Dashboard) instead of beside it. */
  embedded?: boolean
}

const STATUS_LABEL: Record<DockStatus, string> = {
  starting: 'Starting…',
  ready: 'Ready',
  busy: 'Working…',
  error: 'Needs attention'
}

/** Starters for an empty chat: about the page when one is open, general ones otherwise. */
const SUGGESTIONS: Record<ChatMode, { page: string[]; none: string[] }> = {
  chat: {
    page: ['Summarize this page', 'Review this website: design, speed and code', 'Find the key facts on this page'],
    none: ['Research a topic for me', 'Help me plan a trip', 'Explain something I am curious about']
  },
  learn: {
    page: ['Teach me the topic of this page', 'Quiz me on this page', 'Make me a two-week study plan for this subject'],
    none: ['Teach me the basics of a new topic', 'Quiz me on something I am studying', 'Make me a study schedule']
  }
}

function when(t: number): string {
  const d = Date.now() - t
  if (d < 60_000) return 'Just now'
  if (d < 3600_000) return `${Math.round(d / 60_000)} min ago`
  if (d < 86400_000) return `${Math.round(d / 3600_000)} h ago`
  return new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function AttachmentChip({ a, onRemove }: { a: Attachment; onRemove?: () => void }) {
  const Icon = a.kind === 'folder' ? FolderIcon : a.kind === 'image' ? ImageIcon : FileIcon
  return (
    <span className={`attachment${a.thumb ? ' has-thumb' : ''}`}>
      {a.thumb ? <img src={a.thumb} alt="" /> : <Icon size={15} />}
      <span className="attachment-text">
        <span className="attachment-name">{a.name}</span>
        <span className="attachment-meta">
          {a.kind === 'folder' ? `${a.files ?? 0} files` : a.kind === 'pdf' ? `PDF · ${formatBytes(a.size)}` : formatBytes(a.size)}
        </span>
      </span>
      {onRemove && (
        <button className="attachment-remove" aria-label={`Remove ${a.name}`} onClick={onRemove}>
          <CloseIcon size={11} />
        </button>
      )}
    </span>
  )
}

export function Dock(props: Props) {
  const { messages, status, statusMessage, activeTab, width, focusSignal, chats, chat, mode, pending } = props
  const [draft, setDraft] = useState('')
  const [showChats, setShowChats] = useState(false)
  const [attachMenu, setAttachMenu] = useState(false)
  const [dropping, setDropping] = useState(false)
  const [hidden, setHidden] = useState<Set<string>>(() => new Set())
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const { prism } = window

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight })
  }, [messages])

  useEffect(() => {
    input.current?.focus()
  }, [focusSignal])

  useEffect(() => {
    if (!props.seed.n || !props.seed.text) return
    setShowChats(false)
    setDraft(props.seed.text)
    props.onSeedUsed?.()
    requestAnimationFrame(() => {
      const el = input.current
      el?.focus()
      el?.setSelectionRange(el.value.length, el.value.length)
    })
  }, [props.seed.n])

  useEffect(() => {
    if (!attachMenu) return
    const close = (): void => setAttachMenu(false)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [attachMenu])

  // Grow the composer with its text, up to a limit.
  useEffect(() => {
    const el = input.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(180, Math.max(44, el.scrollHeight))}px`
  }, [draft])

  const send = (text = draft): void => {
    const t = text.trim()
    if (!t && !pending.length) return
    props.onSend(t, pending)
    setDraft('')
  }

  const addAttachments = (list: Attachment[]): void => props.onPending([...pending, ...list])

  const startResize = (e: React.MouseEvent): void => {
    e.preventDefault()
    const startX = e.clientX
    const startW = width
    const side = document.querySelector('.body')?.classList.contains('dock-left') ? -1 : 1
    let w = startW
    const move = (ev: MouseEvent): void => {
      w = Math.min(720, Math.max(320, startW + side * (startX - ev.clientX)))
      document.documentElement.style.setProperty('--dock-width', `${w}px`)
    }
    const up = (): void => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      props.onResize(w)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  const busy = status === 'busy'
  const learning = mode === 'learn'
  return (
    <aside
      className={`dock${dropping ? ' dropping' : ''}${props.embedded ? ' embedded' : ''}`}
      aria-label="Claude"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDropping(true)
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false)
      }}
      onDrop={async (e) => {
        e.preventDefault()
        setDropping(false)
        const files = [...e.dataTransfer.files]
        if (files.length) addAttachments(await prism.dock.attachPaths(files))
      }}
    >
      {!props.embedded && <div className="dock-resize" onMouseDown={startResize} />}
      <header className="dock-head">
        <button className={`chats-toggle${showChats ? ' on' : ''}`} aria-expanded={showChats} onClick={() => setShowChats((s) => !s)}>
          {showChats ? <BackIcon size={15} /> : <HistoryListIcon />}
          {showChats ? 'Back' : 'Chats'}
        </button>
        <div className="dock-title">
          <strong>{showChats ? 'Your chats' : (chat?.title ?? 'Claude')}</strong>
          <span className="dock-status" role="status">
            <span className={`status-dot ${status}`} aria-hidden="true" />
            {STATUS_LABEL[status]}
          </span>
        </div>
        <Tip label={learning ? 'New lesson' : 'New chat'} placement="bottom">
          <button
            className="icon-button"
            aria-label={learning ? 'New lesson' : 'New chat'}
            onClick={() => {
              setShowChats(false)
              void prism.dock.newChat(mode)
            }}
          >
            <PlusIcon />
          </button>
        </Tip>
        {props.onCollapse && !props.embedded && (
          <Tip label="Collapse (Claude keeps working)" placement="left">
            <button className="icon-button" aria-label="Collapse dock" onClick={props.onCollapse}>
              <CollapseIcon />
            </button>
          </Tip>
        )}
        {!props.embedded && (
          <Tip label="Close" shortcut="Ctrl+Space" placement="left">
            <button className="icon-button" aria-label="Close dock" onClick={props.onClose}>
              <CloseIcon />
            </button>
          </Tip>
        )}
      </header>

      {!showChats && (
        <div className="mode-switch" role="radiogroup" aria-label="Mode">
          <button role="radio" aria-checked={!learning} className={!learning ? 'on' : ''} onClick={() => props.onMode('chat')}>
            <ChatIcon size={14} /> Chat
          </button>
          <button role="radio" aria-checked={learning} className={learning ? 'on' : ''} onClick={() => props.onMode('learn')}>
            <LearnIcon size={15} /> Learn
          </button>
        </div>
      )}
      {!showChats && (
        <div className="perm-switch" role="radiogroup" aria-label="Permissions">
          <span className="perm-label">Permissions</span>
          <Tip label="Claude asks before each action" placement="bottom">
            <button role="radio" aria-checked={props.permissionMode !== 'auto'} className={props.permissionMode !== 'auto' ? 'on' : ''} onClick={() => props.onPermissionMode('manual')}>
              Manual
            </button>
          </Tip>
          <Tip label="Claude works without asking. Still asks before deleting, terminal commands, sending, or taking over your tab" placement="bottom">
            <button role="radio" aria-checked={props.permissionMode === 'auto'} className={props.permissionMode === 'auto' ? 'on auto' : ''} onClick={() => props.onPermissionMode('auto')}>
              Auto
            </button>
          </Tip>
        </div>
      )}

      {showChats ? (
        <div className="chat-list">
          <div className="chat-list-actions">
            <button
              className="ghost small"
              onClick={() => {
                setShowChats(false)
                void prism.dock.newChat('chat')
              }}
            >
              <ChatIcon size={14} /> New chat
            </button>
            <button
              className="ghost small"
              onClick={() => {
                setShowChats(false)
                void prism.dock.newChat('learn')
              }}
            >
              <LearnIcon size={15} /> New lesson
            </button>
          </div>
          {chats.length === 0 && <p className="muted chat-list-empty">No chats yet.</p>}
          {[...new Set(['', ...chats.filter((c) => !hidden.has(c.id)).map((c) => c.folder ?? '')])].map((folder) => {
            const inFolder = chats.filter((c) => !hidden.has(c.id) && (c.folder ?? '') === folder)
            if (!inFolder.length) return null
            return (
          <details key={folder || 'general'} className="chat-folder" open={!folder || inFolder.some((c) => c.id === chat?.id)}>
            <summary>
              {folder ? <FolderIcon size={14} /> : <ChatIcon size={14} />} {folder || 'Chats'} <small>{inFolder.length}</small>
            </summary>
          <ul>
            {inFolder.map((c) => (
              <li key={c.id} className={c.id === chat?.id ? 'current' : ''}>
                <button
                  className="chat-item"
                  onClick={() => {
                    setShowChats(false)
                    void prism.dock.openChat(c.id)
                  }}
                >
                  {c.mode === 'learn' ? <LearnIcon size={15} /> : <ChatIcon size={14} />}
                  <span className="chat-item-title">{c.title}</span>
                  <span className="chat-item-time">{when(c.updated)}</span>
                </button>
                <button
                  className="chat-delete"
                  aria-label={`Delete ${c.title}`}
                  onClick={() => {
                    // Hide it now; delete for good only if the user doesn't undo.
                    setHidden((h) => new Set(h).add(c.id))
                    toast(`Deleted “${c.title.slice(0, 40)}”`, {
                      undo: () => setHidden((h) => {
                        const n = new Set(h)
                        n.delete(c.id)
                        return n
                      }),
                      commit: () => void prism.dock.deleteChat(c.id)
                    })
                  }}
                >
                  <TrashIcon size={14} />
                </button>
              </li>
            ))}
          </ul>
          </details>
            )
          })}
        </div>
      ) : (
        <>
        <AgentScreen onStop={() => void window.prism.dock.stop()} />
        <div className="dock-messages" ref={scroller}>
          {messages.length === 0 && (
            <div className="dock-empty">
              <h2>{learning ? 'What do you want to learn?' : 'Ask about anything on screen'}</h2>
              <p className="muted">
                {learning
                  ? 'Claude teaches step by step, quizzes you, and can build a lesson page or a study plan for your New Tab.'
                  : 'Claude reads your tabs and works in its own private browser. It asks before it acts or saves anything.'}
              </p>
              <div className="suggestions">
                {SUGGESTIONS[mode][activeTab && !activeTab.internal ? 'page' : 'none'].map((s) => (
                  <button key={s} className="suggestion" onClick={() => send(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) =>
            m.role === 'user' ? (
              <div className="msg user" key={i}>
                {m.attachments && m.attachments.length > 0 && (
                  <div className="msg-attachments">
                    {m.attachments.map((a) => (
                      <AttachmentChip key={a.id} a={a} />
                    ))}
                  </div>
                )}
                {m.text && <div className="msg-bubble">{m.text}</div>}
              </div>
            ) : (
              <div className="msg assistant" key={i} data-done={m.done ? 'true' : 'false'}>
                <ToolChips tools={m.tools} />
                {m.text && <Markdown text={m.text} />}
                {m.ui && <UiBlocks ui={m.ui} onQuizDone={(summary) => send(summary)} />}
                {!m.done && <Working since={m.started ?? Date.now()} tools={m.tools} writing={Boolean(m.text)} compact={Boolean(m.text)} />}
                {m.error && <ErrorLine error={m.error} />}
                {m.done && !m.error && (m.text || m.tools.length > 0) && (
                  <div className="msg-foot">
                    <Stats stats={m.stats} />
                    {m.text && <CopyButton text={m.text} />}
                    {m.text.length > 600 && <SaveAsDocButton title={chat?.title ?? 'Claude'} text={m.text} />}
                  </div>
                )}
              </div>
            )
          )}
          {status === 'error' && statusMessage && <ErrorLine error={statusMessage} />}
        </div>
        </>
      )}

      {!showChats && (
        <footer className="dock-foot">
          <div className="composer">
            {pending.length > 0 && (
              <div className="composer-attachments">
                {pending.map((a) => (
                  <AttachmentChip
                    key={a.id}
                    a={a}
                    onRemove={() => {
                      void prism.dock.forgetAttachment(a.id)
                      props.onPending(pending.filter((x) => x.id !== a.id))
                    }}
                  />
                ))}
              </div>
            )}
            <textarea
              ref={input}
              rows={1}
              value={draft}
              placeholder={learning ? 'What should we learn?' : 'Message Claude…'}
              onChange={(e) => setDraft(e.target.value)}
              onPaste={async (e) => {
                const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'))
                if (!file) return
                e.preventDefault()
                const url = await new Promise<string>((r) => {
                  const fr = new FileReader()
                  fr.onload = () => r(String(fr.result))
                  fr.readAsDataURL(file)
                })
                addAttachments([await prism.dock.attachImage(url, file.name || 'Pasted image')])
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send()
                }
              }}
            />
            <div className="composer-bar">
              <div className="attach-wrap">
                <Tip label="Attach files or a folder" placement="top">
                  <button
                    className={`icon-button${attachMenu ? ' on' : ''}`}
                    aria-label="Attach"
                    aria-haspopup="menu"
                    aria-expanded={attachMenu}
                    onClick={(e) => {
                      e.stopPropagation()
                      setAttachMenu((o) => !o)
                    }}
                  >
                    <ClipIcon />
                  </button>
                </Tip>
                {attachMenu && (
                  <div className="attach-menu" role="menu">
                    <button role="menuitem" onClick={async () => addAttachments(await prism.dock.pick('files'))}>
                      <FileIcon size={15} /> Files…
                    </button>
                    <button role="menuitem" onClick={async () => addAttachments(await prism.dock.pick('folder'))}>
                      <FolderIcon size={15} /> Folder…
                    </button>
                    <button role="menuitem" onClick={props.onLens}>
                      <LensIcon size={15} /> Part of the screen <kbd>Ctrl+Shift+Space</kbd>
                    </button>
                  </div>
                )}
              </div>
              <div className="context-chip">
                {activeTab && !activeTab.internal ? (
                  <>
                    <SiteIcon src={activeTab.favicon} size={13} />
                    <span>{activeTab.title}</span>
                  </>
                ) : (
                  <span>No website open</span>
                )}
              </div>
              {busy ? (
                <button className="send-button" aria-label="Stop" onClick={() => void prism.dock.stop()}>
                  <StopIcon size={15} />
                </button>
              ) : (
                <button className="send-button" aria-label="Send" disabled={!draft.trim() && !pending.length} onClick={() => send()}>
                  <SendIcon size={16} />
                </button>
              )}
            </div>
          </div>
          {dropping && <div className="drop-hint">Drop to attach</div>}
        </footer>
      )}
    </aside>
  )
}

/** A list with a clock: past chats. */
const HistoryListIcon = () => (
  <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 6h9M4 12h6M4 18h9" />
    <circle cx="17" cy="14" r="4" />
    <path d="M17 12.3V14l1.2 1" />
  </svg>
)

const CollapseIcon = () => (
  <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M13 6l6 6-6 6M5 6l6 6-6 6" />
  </svg>
)
