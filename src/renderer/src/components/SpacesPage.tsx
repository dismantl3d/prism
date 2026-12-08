import { useState } from 'react'
import type { PrismConfig } from '@shared/types'
import { GlobeIcon, PlusIcon, TrashIcon } from './icons'

/** prism://spaces: virtual browsers, each with its own sign-ins and cookies. */
export function SpacesPage({ config }: { config: PrismConfig }) {
  const { prism } = window
  const [name, setName] = useState('')
  const create = (): void => {
    if (!name.trim()) return
    void prism.spaces.create(name.trim(), false).then(() => setName(''))
  }
  return (
    <div className="page spaces-page">
      <div className="page-head">
        <span className="page-icon"><GlobeIcon size={22} /></span>
        <h1>Virtual browsers</h1>
      </div>
      <p className="muted">Separate browsers inside Prism, each with its own sign-ins, cookies and site data: one for work, one for school, one for shopping. Throwaway ones forget everything when you close them.</p>
      <section className="set-group">
        <div className="set-card">
          {config.spaces.length === 0 && (
            <div className="set-row">
              <span className="muted">No virtual browsers yet.</span>
            </div>
          )}
          {config.spaces.map((sp) => (
            <div key={sp.id} className="set-row">
              <span className="space-dot" style={{ background: sp.color }} aria-hidden="true" />
              <div className="set-label">
                <span>{sp.name}</span>
                <small>{sp.ephemeral ? 'Throwaway: forgets everything when closed' : 'Keeps its sign-ins'}</small>
              </div>
              <div className="set-control">
                <button className="ghost small" onClick={() => void prism.tabs.createIn('', sp.id)}>New tab</button>
                <button
                  className="icon-button small"
                  aria-label={`Delete ${sp.name}`}
                  onClick={() => {
                    if (confirm(`Delete ${sp.name}? Its sign-ins and site data are erased.`)) void prism.spaces.remove(sp.id)
                  }}
                >
                  <TrashIcon size={14} />
                </button>
              </div>
            </div>
          ))}
          <form
            className="set-row"
            onSubmit={(e) => {
              e.preventDefault()
              create()
            }}
          >
            <div className="set-label">
              <span>New virtual browser</span>
            </div>
            <div className="set-control">
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Work, School, Shopping…" aria-label="Name" />
              <button className="primary small" type="submit" disabled={!name.trim()}>
                <PlusIcon size={14} /> Create
              </button>
              <button className="ghost small" type="button" onClick={() => void prism.spaces.create('', true)}>
                Throwaway
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  )
}
