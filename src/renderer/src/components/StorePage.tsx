import { useState } from 'react'
import type { ModuleInfo, PrismConfig } from '@shared/types'
import { BagIcon, BookIcon, CheckIcon, CodeIcon, EyeIcon, LearnIcon, MoonIcon, PaletteIcon, PuzzleIcon, SearchIcon, SparkIcon, TabsIcon, TextSizeIcon, TrashIcon } from './icons'

const MODULE_ICONS: Record<string, typeof PuzzleIcon> = {
  palette: PaletteIcon,
  moon: MoonIcon,
  book: BookIcon,
  tabs: TabsIcon,
  eye: EyeIcon,
  text: TextSizeIcon,
  search: SearchIcon,
  code: CodeIcon,
  learn: LearnIcon,
  puzzle: PuzzleIcon
}

/** A cover per module: its own icon on a tint drawn from its id, so the store isn't a wall of identical tiles. */
function Cover({ m }: { m: ModuleInfo }) {
  const Icon = MODULE_ICONS[m.icon] ?? PuzzleIcon
  let h = 0
  for (const ch of m.id) h = (h * 31 + ch.charCodeAt(0)) % 360
  return (
    <span className="module-cover" style={{ ['--hue' as string]: String(h) }} aria-hidden="true">
      <Icon size={22} />
    </span>
  )
}

/** prism://store: modules that change how Prism looks and works, without touching its core files. */
export function StorePage({ config, onAsk }: { config: PrismConfig; onAsk: (prompt: string) => void }) {
  const { prism } = window
  const [tab, setTab] = useState<'browse' | 'installed' | 'mine'>('browse')
  const [idea, setIdea] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const list = tab === 'installed' ? config.modules.filter((m) => m.installed) : tab === 'mine' ? config.modules.filter((m) => m.mine) : config.modules.filter((m) => !m.mine)
  const act = async (id: string, fn: () => Promise<unknown>): Promise<void> => {
    setBusy(id)
    try {
      await fn()
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="page store-page">
      <div className="page-head">
        <span className="page-icon"><BagIcon size={22} /></span>
        <h1>Prism Store</h1>
      </div>
      <p className="muted lead-text">
        Modules add themes, interface styles, workflows, widgets and search shortcuts. They live in <code>modules/</code> in your Prism folder,
        so you can switch them off or remove them any time.
      </p>

      <form
        className="create-module"
        onSubmit={(e) => {
          e.preventDefault()
          if (!idea.trim()) return
          onAsk(`Create a Prism module and install it with save_module: ${idea.trim()}`)
          setIdea('')
        }}
      >
        <SparkIcon size={18} />
        <div className="create-module-text">
          <strong>Make your own with Claude</strong>
          <input value={idea} placeholder="e.g. “a solarized dark theme with rounder tabs, and a /recipe workflow”" onChange={(e) => setIdea(e.target.value)} />
        </div>
        <button className="primary" type="submit" disabled={!idea.trim()}>Create module</button>
      </form>

      <div className="segmented" role="tablist" aria-label="Show">
        <button role="tab" aria-selected={tab === 'browse'} className={tab === 'browse' ? 'on' : ''} onClick={() => setTab('browse')}>
          All modules
        </button>
        <button role="tab" aria-selected={tab === 'installed'} className={tab === 'installed' ? 'on' : ''} onClick={() => setTab('installed')}>
          Installed ({config.modules.filter((m) => m.installed).length})
        </button>
        <button role="tab" aria-selected={tab === 'mine'} className={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>
          Your Modules ({config.modules.filter((m) => m.mine).length})
        </button>
      </div>

      {list.length === 0 && (
        <p className="empty-note">{tab === 'mine' ? 'Modules you or Claude make show up here. Describe one above to start.' : 'No modules installed yet.'}</p>
      )}
      <div className="module-grid">
        {list.map((m) => (
          <article key={m.id} className={`module${m.enabled ? ' enabled' : ''}`}>
            <Cover m={m} />
            <div className="module-body">
              <h2>{m.title}</h2>
              <p>{m.description}</p>
              <ul className="module-adds">
                {m.adds.map((a) => <li key={a}>{a}</li>)}
              </ul>
              <span className="module-meta">{m.author} · v{m.version}</span>
            </div>
            <div className="module-actions">
              {!m.installed ? (
                <button className="primary small" disabled={busy === m.id} onClick={() => void act(m.id, () => prism.modules.install(m.id))}>
                  Install
                </button>
              ) : (
                <>
                  <label className="switch">
                    <input type="checkbox" checked={m.enabled} onChange={(e) => void act(m.id, () => prism.modules.enable(m.id, e.target.checked))} />
                    <span>{m.enabled ? 'On' : 'Off'}</span>
                  </label>
                  <button
                    className="icon-button"
                    aria-label={`Remove ${m.title}`}
                    disabled={busy === m.id}
                    onClick={() => confirm(`Remove ${m.title}? Its files are deleted from your Prism folder.`) && void act(m.id, () => prism.modules.uninstall(m.id))}
                  >
                    <TrashIcon size={15} />
                  </button>
                </>
              )}
              {m.enabled && <span className="module-on"><CheckIcon size={13} /> Active</span>}
            </div>
          </article>
        ))}
      </div>
    </div>
  )
}
