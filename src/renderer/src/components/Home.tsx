import { useState } from 'react'
import { engineName, type OmniboxAction } from '@shared/omnibox'
import type { PrismConfig } from '@shared/types'
import { allWorkflows } from '../state'
import { BagIcon, CheckIcon, PencilIcon, SparkIcon } from './icons'
import { ServicePanel } from './Launcher'
import { Omnibar } from './Omnibar'
import { PrismLogo } from './PrismLogo'
import { Tip } from './Tip'
import { WidgetBoard } from './WidgetBoard'

interface Props {
  config: PrismConfig
  onAction: (action: OmniboxAction, raw: string) => void
  onAsk: (prompt: string) => void
  onDraft: (text: string) => void
}

const FAVORITES = ['sum', 'power-research', 'brainstorm', 'extract', 'rate-site']
/** Five workflows on New Tab: the flagship ones first, then whatever else exists. */
function pinned<T extends { name: string }>(list: T[]): T[] {
  return [...list].sort((a, b) => (FAVORITES.indexOf(a.name) + 1 || 99) - (FAVORITES.indexOf(b.name) + 1 || 99)).slice(0, 5)
}

function greetingFor(config: PrismConfig): string {
  const g = config.layout.home.greeting
  const name = config.profile.nickname || config.profile.firstName
  if (g !== 'What are we exploring today?' || !name) return g
  const h = new Date().getHours()
  return `${h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'}, ${name}`
}

/** A 3×3 grid of dots: Prism's services. */
const Waffle = () => (
  <svg width={20} height={20} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    {[5, 12, 19].flatMap((y) => [5, 12, 19].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r={2.1} />))}
  </svg>
)

/** The New Tab page: a compact search area, so most of the page is the widget board. */
export function Home({ config, onAction, onAsk, onDraft }: Props) {
  const [editing, setEditing] = useState(false)
  const [services, setServices] = useState(false)
  const engine = config.settings.search.engine
  const workflows = allWorkflows(config)
  const go = (url: string): void => onAction({ kind: 'navigate', url }, url)

  return (
    <div className="home compact">
      <div className="home-corner">
        <Tip label="Prism services" placement="left">
          <button className="icon-button round home-waffle" aria-label="Prism services" aria-haspopup="dialog" aria-expanded={services} onClick={() => setServices(true)}>
            <Waffle />
          </button>
        </Tip>
      </div>
      <div className="home-inner">
        <div className="home-hero">
          <PrismLogo size={30} />
          <h1 className="home-greeting">{greetingFor(config)}</h1>
        </div>
        {workflows.length > 0 && (
          <div className="home-workflows" aria-label="Workflows">
            {pinned(workflows).map((w) => (
              <Tip key={w.name} label={w.description || w.title}>
                <button className="chip button" onClick={() => onAction({ kind: 'workflow', name: w.name, input: '' }, `/${w.name}`)}>
                  /{w.name}
                </button>
              </Tip>
            ))}
            {workflows.length > 5 && (
              <button className="chip button quiet-chip" onClick={() => go('prism://hub/workflows')}>
                All workflows
              </button>
            )}
          </div>
        )}
        <Omnibar
          variant="hero"
          workflows={workflows}
          onAction={onAction}
          options={{ engine, shortcuts: config.searchShortcuts }}
          suggest={{ config }}
          placeholder={`Search ${engine === 'prism' ? 'with Prism Search' : engineName(engine)}, or type > to ask Claude`}
        />

        <WidgetBoard config={config} editing={editing} onAskClaude={onAsk} onDraft={onDraft} />
      </div>

      <div className="home-actions" role="toolbar" aria-label="New Tab">
        <Tip label="Prism Dashboard" placement="top">
          <button className="icon-button round" aria-label="Prism Dashboard" onClick={() => go('prism://hub')}>
            <SparkIcon size={17} />
          </button>
        </Tip>
        <Tip label="Prism Store" placement="top">
          <button className="icon-button round" aria-label="Prism Store" onClick={() => go('prism://store')}>
            <BagIcon size={17} />
          </button>
        </Tip>
        <Tip label={editing ? 'Done customizing' : 'Customize widgets'} placement="top">
          <button className={`icon-button round${editing ? ' on' : ''}`} aria-label={editing ? 'Done customizing' : 'Customize widgets'} aria-pressed={editing} onClick={() => setEditing((e) => !e)}>
            {editing ? <CheckIcon size={17} /> : <PencilIcon size={17} />}
          </button>
        </Tip>
      </div>
      {services && <ServicePanel go={go} onDock={() => onDraft('')} onClose={() => setServices(false)} />}
    </div>
  )
}
