import { useEffect, useState } from 'react'
import type { DownloadItem, FileReport, FileView, PrismConfig, Verdict } from '@shared/types'
import { formatBytes, hostOf } from '../state'
import { toast } from './Toasts'
import { CheckIcon, CloseIcon, DownloadIcon, EyeIcon, FileIcon, FolderIcon, ShieldIcon, TrashIcon } from './icons'

const VERDICT: Record<Verdict, string> = { safe: 'Looks safe', unknown: 'Not verified', caution: 'Be careful', danger: 'Dangerous' }

const clean = (err: unknown): string => String((err as Error).message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** prism://downloads: what you downloaded, each file checked before you open it. */
export function DownloadsPage({ config }: { config: PrismConfig }) {
  const { prism } = window
  const [list, setList] = useState<DownloadItem[]>([])
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => {
    void prism.downloads.list().then(setList)
    return prism.downloads.onChange(setList)
  }, [])
  return (
    <div className="page downloads-page">
      <div className="page-head">
        <span className="page-icon"><DownloadIcon size={22} /></span>
        <h1>Downloads</h1>
        <span className="spacer" />
        {list.some((d) => d.state !== 'progressing') && (
          <button className="ghost small" onClick={() => void prism.downloads.clear()}>Clear list</button>
        )}
      </div>
      {!config.settings.shields.scanDownloads && (
        <div className="notice">
          <p>Downloads aren't being checked.</p>
          <button className="primary small" onClick={() => void prism.config.updateSettings({ shields: { ...config.settings.shields, scanDownloads: true } })}>Check them</button>
        </div>
      )}
      {list.length === 0 ? (
        <p className="muted">Files you download show up here.</p>
      ) : (
        <ul className="download-list">
          {list.map((d) => (
            <DownloadRow key={d.id} d={d} expanded={open === d.id} onToggle={() => setOpen(open === d.id ? null : d.id)} sandbox={config.sandbox} />
          ))}
        </ul>
      )}
      <SafetyCheck sandbox={config.sandbox} compact />
    </div>
  )
}

function DownloadRow({ d, expanded, onToggle, sandbox }: { d: DownloadItem; expanded: boolean; onToggle: () => void; sandbox: boolean }) {
  const { prism } = window
  const pct = d.total ? Math.round((d.received / d.total) * 100) : 0
  const v = d.report?.verdict
  return (
    <li className={`download ${d.state}${v ? ` v-${v}` : ''}`}>
      <span className="download-icon"><FileIcon size={20} /></span>
      <div className="download-main">
        <button className="download-name" disabled={d.state !== 'completed'} onClick={() => void prism.downloads.open(d.id).then((err) => err && toast(err))}>
          {d.name}
        </button>
        <small className="muted">
          {d.state === 'progressing'
            ? `${formatBytes(d.received)} of ${formatBytes(d.total) || '?'}`
            : d.state === 'completed'
              ? `${formatBytes(d.total || d.received)} · ${hostOf(d.url)}`
              : d.state === 'cancelled' ? 'Cancelled' : 'Failed'}
        </small>
        {d.state === 'progressing' && (
          <div className="download-bar" role="progressbar" aria-valuenow={pct} aria-valuemax={100}>
            <span style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
      {d.checking && <span className="verdict checking">Checking…</span>}
      {v && (
        <button className={`verdict ${v}`} onClick={onToggle} aria-expanded={expanded}>
          {VERDICT[v]}
        </button>
      )}
      <div className="download-actions">
        {d.state === 'progressing' ? (
          <button className="icon-button small" aria-label="Cancel" onClick={() => void prism.downloads.cancel(d.id)}><CloseIcon size={14} /></button>
        ) : (
          <>
            {d.state === 'completed' && <button className="icon-button small" aria-label="Show in folder" onClick={() => void prism.downloads.show(d.id)}><FolderIcon size={15} /></button>}
            <button
              className="icon-button small"
              aria-label={v === 'danger' ? 'Delete file' : 'Remove from list'}
              onClick={() => void prism.downloads.remove(d.id, v === 'danger')}
            >
              <TrashIcon size={14} />
            </button>
          </>
        )}
      </div>
      {expanded && d.report && (
        <div className="download-report">
          <Report report={d.report} sandbox={sandbox} />
        </div>
      )}
    </li>
  )
}

function Report({ report, sandbox }: { report: FileReport; sandbox: boolean }) {
  const { prism } = window
  const [view, setView] = useState<FileView | null>(null)
  return (
    <div className="file-report">
      <div className={`report-verdict ${report.verdict}`}>
        <ShieldIcon size={18} />
        <strong>{VERDICT[report.verdict]}</strong>
        <span className="muted">{report.type} · {formatBytes(report.size)}</span>
      </div>
      <ul className="findings">
        {report.findings.map((f, i) => (
          <li key={i} className={f.level}>
            {f.level === 'good' ? <CheckIcon size={13} /> : <span className="finding-dot" aria-hidden="true" />}
            {f.text}
          </li>
        ))}
        {report.findings.length === 0 && <li className="info">Nothing unusual found.</li>}
      </ul>
      <details className="report-hash">
        <summary>Fingerprint</summary>
        <code>{report.sha256}</code>
      </details>
      <div className="row">
        <button className="ghost small" onClick={() => void prism.safety.view(report.path).then(setView).catch((e) => toast(clean(e)))}>
          <EyeIcon size={14} /> Look inside
        </button>
        {report.executable && sandbox && (
          <button className="ghost small" onClick={() => void prism.safety.sandbox(report.path).then(() => toast('Opening Windows Sandbox. Everything in it is erased when you close it.')).catch((e) => toast(clean(e)))}>
            Run in sandbox
          </button>
        )}
      </div>
      {view && <Viewer view={view} />}
    </div>
  )
}

function Viewer({ view }: { view: FileView }) {
  return (
    <div className="file-viewer">
      {view.kind === 'image' ? (
        <img src={view.data} alt={view.name} />
      ) : view.kind === 'archive' ? (
        <ul className="archive-list">
          {(view.entries ?? []).map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : (
        <pre className={view.kind}>{view.data}</pre>
      )}
      {view.truncated && <p className="muted">Showing the start of the file.</p>}
    </div>
  )
}

/** Check any file on your computer: drop it here or pick it. Nothing is opened or run. */
export function SafetyCheck({ sandbox, compact }: { sandbox: boolean; compact?: boolean }) {
  const { prism } = window
  const [report, setReport] = useState<FileReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const check = (file: string | null): void => {
    if (!file) return
    setBusy(true)
    setReport(null)
    prism.safety
      .check(file)
      .then(setReport)
      .catch((e) => toast(clean(e)))
      .finally(() => setBusy(false))
  }
  return (
    <section className={`safety${compact ? ' compact' : ' page'}`}>
      {!compact && (
        <div className="page-head">
          <span className="page-icon"><ShieldIcon size={22} /></span>
          <h1>Check a file</h1>
        </div>
      )}
      {compact && <h2>Check a file</h2>}
      <div
        className={`drop-zone${over ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          const f = e.dataTransfer.files[0]
          if (f) check(prism.safety.pathOf(f))
        }}
      >
        <p>{busy ? 'Checking…' : 'Drop a file here to check it before you open it'}</p>
        <button className="ghost small" disabled={busy} onClick={() => void prism.safety.pick().then(check)}>Choose a file</button>
        {!compact && <small className="muted">Prism reads the file's real type, signature and contents, and asks Microsoft Defender. It never opens or runs it.</small>}
      </div>
      {report && (
        <div className="card">
          <div className="safety-name"><FileIcon size={16} /> {report.name}</div>
          <Report report={report} sandbox={sandbox} />
        </div>
      )}
    </section>
  )
}

/** prism://warning: shown instead of a page on a phishing list or impersonating a well-known site. */
export function WarningPage({ url, go, canBack }: { url: string; go: (url: string) => void; canBack: boolean }) {
  const { prism } = window
  const host = hostOf(url)
  const [more, setMore] = useState(false)
  return (
    <div className="warning-page">
      <div className="warning-card">
        <ShieldIcon size={40} />
        <h1>This site may steal your information</h1>
        <p>
          <strong>{host}</strong> is on a list of phishing sites or is pretending to be a site you know. It could try to get your passwords,
          payment details or other information.
        </p>
        <div className="row">
          <button className="primary" onClick={() => (canBack ? void prism.tabs.back() : go('prism://home'))}>Go back to safety</button>
          <button className="ghost small" onClick={() => setMore(!more)}>Details</button>
        </div>
        {more && (
          <p className="warning-more">
            If you're sure this is wrong, you can{' '}
            <button className="link danger" onClick={() => void prism.site.proceed(url)}>visit {host} anyway</button>. Prism won't warn again for it this session.
          </p>
        )}
      </div>
    </div>
  )
}
