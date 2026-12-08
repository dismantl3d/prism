import { useState } from 'react'
import type { PrismConfig } from '@shared/types'
import { PasswordsSection } from './AccountSettings'
import { HistoryPage } from './HistoryPage'
import { SecuritySection } from './MoveSettings'
import { toast } from './Toasts'
import { ShieldIcon } from './icons'

type Tab = 'history' | 'data' | 'cookies' | 'passwords'
const TABS: { id: Tab; label: string }[] = [
  { id: 'history', label: 'History' },
  { id: 'data', label: 'Data' },
  { id: 'cookies', label: 'Cookies' },
  { id: 'passwords', label: 'Passwords' }
]

const RANGES: { label: string; ms: number }[] = [
  { label: 'Last hour', ms: 3600_000 },
  { label: 'Last 24 hours', ms: 86400_000 },
  { label: 'Last 7 days', ms: 7 * 86400_000 },
  { label: 'All time', ms: 0 }
]

/** prism://security: history, browsing data, cookies and passwords in one place. */
export function SecurityPage({ config, tab, go }: { config: PrismConfig; tab?: string; go: (url: string) => void }) {
  const current = (TABS.some((t) => t.id === tab) ? tab : 'history') as Tab
  return (
    <div className="page security-page">
      <div className="page-head">
        <span className="page-icon"><ShieldIcon size={22} /></span>
        <h1>Security</h1>
      </div>
      <div className="hub-tabs" role="tablist" aria-label="Security">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={current === t.id} className={current === t.id ? 'on' : ''} onClick={() => go(`prism://security/${t.id}`)}>
            {t.label}
          </button>
        ))}
      </div>
      {current === 'history' && <HistoryPage config={config} go={go} embedded />}
      {current === 'data' && <ClearData config={config} />}
      {current === 'cookies' && (
        <div className="security-cookies">
          <SecuritySection config={config} />
        </div>
      )}
      {current === 'passwords' && <PasswordsSection config={config} go={go} />}
    </div>
  )
}

function ClearData({ config }: { config: PrismConfig }) {
  const { prism } = window
  const [range, setRange] = useState(1)
  const [what, setWhat] = useState({ history: true, downloads: false, site: false })
  const [busy, setBusy] = useState(false)
  const clear = async (): Promise<void> => {
    setBusy(true)
    const ms = RANGES[range].ms
    const done: string[] = []
    if (what.history) {
      await (ms ? prism.history.clearSince(Date.now() - ms) : prism.history.clear())
      done.push('history')
    }
    if (what.downloads) {
      await prism.downloads.clear()
      done.push('download list')
    }
    if (what.site) {
      await prism.siteData.clearAll()
      done.push('cookies and site data')
    }
    setBusy(false)
    toast(done.length ? `Cleared ${done.join(', ')}` : 'Nothing selected')
  }
  const p = config.settings.privacy
  return (
    <div className="clear-data">
      <div className="set-card">
        <div className="set-row">
          <div className="set-label"><span>Time range</span></div>
          <div className="set-control">
            <select aria-label="Time range" value={range} onChange={(e) => setRange(Number(e.target.value))}>
              {RANGES.map((r, i) => (
                <option key={r.label} value={i}>{r.label}</option>
              ))}
            </select>
          </div>
        </div>
        {(
          [
            ['history', 'Browsing history', 'Pages you visited and questions you asked Claude'],
            ['downloads', 'Download list', 'Only the list; your files stay where they are'],
            ['site', 'Cookies and site data', 'Signs you out of most sites (always clears all time)']
          ] as const
        ).map(([k, label, desc]) => (
          <label key={k} className="set-row clear-row">
            <input type="checkbox" checked={what[k]} onChange={(e) => setWhat({ ...what, [k]: e.target.checked })} />
            <div className="set-label">
              <span>{label}</span>
              <small>{desc}</small>
            </div>
          </label>
        ))}
        <div className="set-row">
          <span className="spacer" />
          <button className="primary small" disabled={busy} onClick={() => void clear()}>{busy ? 'Clearing…' : 'Clear data'}</button>
        </div>
      </div>
      <div className="set-card" style={{ marginTop: 16 }}>
        <div className="set-row">
          <div className="set-label">
            <span>Clear cookies and site data when Prism closes</span>
            <small>You’ll be signed out of sites each time.</small>
          </div>
          <div className="set-control">
            <button role="switch" aria-checked={p.clearOnExit} aria-label="Clear on exit" className={`toggle${p.clearOnExit ? ' on' : ''}`} onClick={() => void prism.config.updateSettings({ privacy: { ...p, clearOnExit: !p.clearOnExit } })}>
              <span />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
