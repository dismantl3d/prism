import { useEffect, useState } from 'react'
import type { PrismConfig, SiteReport, TabInfo } from '@shared/types'
import { hostOf } from '../state'
import { CheckIcon, CloseIcon } from './icons'

const VERDICT = { trusted: 'Trusted site', ok: 'No problems found', caution: 'Be careful here', danger: 'Likely dangerous' }

/** The site's reputation and Prism's protections, from the shield button in the toolbar. */
export function ShieldsPanel({ tab, config, onClose, go }: { tab: TabInfo; config: PrismConfig; onClose: () => void; go: (url: string) => void }) {
  const { prism } = window
  const [report, setReport] = useState<SiteReport | null | undefined>(undefined)
  const host = hostOf(tab.url)
  const site = host.split('.').slice(-2).join('.')
  const shields = config.settings.shields
  const adsAllowed = shields.allowAds.includes(site)
  useEffect(() => {
    void prism.site.report(tab.url).then(setReport)
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [tab.url])

  return (
    <>
      <div className="popover-scrim" onMouseDown={onClose} />
      <div className="shields-panel" role="dialog" aria-label={`Protection for ${host}`}>
        <div className="shields-head">
          <strong>{host}</strong>
          <button className="icon-button small" aria-label="Close" onClick={onClose}><CloseIcon size={13} /></button>
        </div>
        {report === undefined ? (
          <p className="muted">Checking…</p>
        ) : report ? (
          <div className={`rep ${report.verdict}`}>
            <div className="rep-score" aria-label={`Score ${report.score} of 100`}>
              <svg viewBox="0 0 36 36" aria-hidden="true">
                <circle cx="18" cy="18" r="15.5" className="rep-track" />
                <circle cx="18" cy="18" r="15.5" className="rep-fill" strokeDasharray={`${(report.score / 100) * 97.4} 97.4`} />
              </svg>
              <span>{report.score}</span>
            </div>
            <div>
              <strong>{VERDICT[report.verdict]}</strong>
              <ul className="rep-signals">
                {report.signals.slice(0, 5).map((s, i) => (
                  <li key={i} className={s.good ? 'good' : 'bad'}>
                    {s.good ? <CheckIcon size={11} /> : <span className="finding-dot" aria-hidden="true" />} {s.text}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}
        <div className="shields-rows">
          <div className="shields-row">
            <span>
              Ads and trackers
              <small>{shields.adblock && !adsAllowed ? `${tab.blocked ?? 0} blocked on this page` : 'Allowed on this site'}</small>
            </span>
            <button
              role="switch"
              aria-checked={shields.adblock && !adsAllowed}
              aria-label="Block ads and trackers on this site"
              disabled={!shields.adblock}
              className={`toggle${shields.adblock && !adsAllowed ? ' on' : ''}`}
              onClick={() => void prism.site.allowAds(site, !adsAllowed)}
            >
              <span />
            </button>
          </div>
          <div className="shields-row">
            <span>
              Connection
              <small>{tab.url.startsWith('https:') ? 'Encrypted (HTTPS)' : 'Not encrypted: don’t enter passwords'}</small>
            </span>
          </div>
        </div>
        <button className="link shields-more" onClick={() => { onClose(); go('prism://settings/security') }}>Security settings</button>
      </div>
    </>
  )
}
