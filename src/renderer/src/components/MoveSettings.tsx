import { useEffect, useState } from 'react'
import type { ChromeProfile, DriveFile, LoginInfo, PasswordHealth, PrismConfig, SiteData, SitePermission } from '@shared/types'
import { faviconFor } from '../state'
import { CheckIcon, DocIcon, DownloadIcon, SearchIcon, SheetIcon, TrashIcon } from './icons'
import { SiteIcon } from './TabIcon'
import { toast } from './Toasts'

const row = (label: string, desc: string, control: React.ReactNode) => (
  <div className="set-row">
    <div className="set-label">
      <span>{label}</span>
      <small>{desc}</small>
    </div>
    <div className="set-control">{control}</div>
  </div>
)
const toggle = (label: string, on: boolean, set: (v: boolean) => void) => (
  <button role="switch" aria-checked={on} aria-label={label} className={`toggle${on ? ' on' : ''}`} onClick={() => set(!on)}>
    <span />
  </button>
)

// ---------- Google account and Drive ----------

/**
 * Google refuses sign-in inside embedded browsers like Prism ("This browser or app may not be secure").
 * Connect with Google is Google's supported way for desktop apps: the user signs in in their normal browser.
 */
export function GoogleSection({ config }: { config: PrismConfig }) {
  const { prism } = window
  const g = config.google
  const s = config.settings.google
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [setup, setSetup] = useState(!g.builtIn && (!g.oauthReady || !g.hasSecret))
  const [id, setId] = useState(s.clientId)
  // The saved secret never comes back from the main process; this field only takes a new one.
  const [secret, setSecret] = useState('')
  const [saved, setSaved] = useState(false)
  const waiting = busy || Boolean(g.waiting)

  const connect = async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    const r = await prism.google.connect()
    setBusy(false)
    if (r.error) setError(r.error)
  }
  // Google's own pages need a Google sign-in, which only works in the user's normal browser.
  const open = (url: string): void => void prism.google.openExternal(url)
  const save = async (): Promise<void> => {
    const r = await prism.google.setClient(id.trim(), secret.trim() || undefined)
    if (r.error) return setError(r.error)
    setSecret('')
    setSaved(true)
    setError(undefined)
    setTimeout(() => setSaved(false), 2500)
    if (secret.trim() || g.hasSecret) setSetup(false)
  }

  const connectButton = (label: string) =>
    waiting ? (
      <>
        <span className="muted small-text">Waiting for your browser…</span>
        <button className="ghost small" onClick={() => void prism.google.cancel()}>
          Cancel
        </button>
      </>
    ) : (
      <button className="primary small" disabled={!g.oauthReady} onClick={() => void connect()}>
        {label}
      </button>
    )

  return (
    <>
      <div className="set-card">
        <div className="set-row">
          {g.oauth || g.expired ? (
            <>
              <span className="google-avatar">{g.photo ? <img src={g.photo} alt="" /> : (g.name ?? g.email ?? 'G').slice(0, 1).toUpperCase()}</span>
              <div className="set-label">
                <span>{g.name ?? 'Google account'}</span>
                <small>
                  {g.email ?? 'Connected'}
                  {g.expired ? ' · Google ended Prism’s access. Reconnect to keep using Drive.' : g.drive ? ' · Drive connected' : ' · Connected'}
                </small>
              </div>
              <div className="set-control">
                {g.expired && connectButton('Reconnect')}
                {!waiting && (
                  <button className="ghost small" onClick={() => confirm('Disconnect your Google account from Prism?') && void prism.google.disconnect()}>
                    Disconnect
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <span className="google-avatar empty">G</span>
              <div className="set-label">
                <span>Connect with Google</span>
                <small>
                  Google's page opens in your usual browser. Sign in and allow access there, then come back. (Google blocks signing in
                  inside apps like Prism, which is why it doesn't happen in a tab.) Prism gets your name and email; Drive, Gmail and
                  Calendar are asked for separately, the first time you use them.
                </small>
              </div>
              <div className="set-control">{connectButton('Connect with Google')}</div>
            </>
          )}
        </div>
        {error && <p className="error set-error">{error}</p>}
        <div className="set-row stack">
          <button className="link-button oauth-toggle" aria-expanded={setup} onClick={() => setSetup((v) => !v)}>
            {g.builtIn
              ? 'Advanced: use your own Google Cloud client'
              : g.oauthReady && g.hasSecret
                ? 'Change the Google connection setup'
                : 'One-time setup: add your Google OAuth client'}
          </button>
          {setup && (
            <div className="oauth-setup">
              <p className="muted small-text">These Google Cloud pages open in your usual browser, since they need you signed in to Google.</p>
              <ol>
                <li>
                  In{' '}
                  <button className="link-button" onClick={() => open('https://console.cloud.google.com/apis/library/drive.googleapis.com')}>
                    Google Cloud → Google Drive API
                  </button>
                  , pick your project and press Enable.
                </li>
                <li>
                  In{' '}
                  <button className="link-button" onClick={() => open('https://console.cloud.google.com/auth/audience')}>
                    Google Auth Platform → Audience
                  </button>
                  , add your Google account under Test users.
                </li>
                <li>
                  In{' '}
                  <button className="link-button" onClick={() => open('https://console.cloud.google.com/auth/clients')}>
                    Google Auth Platform → Clients
                  </button>
                  , open your Desktop app client and copy its client ID and secret here.
                </li>
              </ol>
              <form
                className="oauth-fields"
                onSubmit={(e) => {
                  e.preventDefault()
                  void save()
                }}
              >
                <input placeholder="Client ID (…apps.googleusercontent.com)" aria-label="Client ID" value={id} onChange={(e) => setId(e.target.value)} />
                <input
                  type="password"
                  autoComplete="off"
                  placeholder={g.hasSecret ? 'Client secret (saved; paste to replace)' : 'Client secret'}
                  aria-label="Client secret"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                />
                <button className="primary small" type="submit" disabled={!/\.apps\.googleusercontent\.com$/.test(id.trim())}>
                  {saved ? 'Saved' : 'Save'}
                </button>
              </form>
              <p className="muted small-text">
                The secret is encrypted with your Windows account and kept out of your Prism folder, so it never syncs or shows on screen
                again.
              </p>
            </div>
          )}
        </div>
        {row(
          'Sign in to Google in Prism tabs',
          'Google blocks sign-in inside apps like Prism. With this on, Prism’s tabs look to sites like Chrome tabs, so you can sign in to Google and use “Sign in with Google” on other sites. Google could stop this working at any time; turn it off if sign-in misbehaves.',
          toggle('Sign in to Google in Prism tabs', s.signInCompat !== false, (signInCompat) =>
            void prism.config.updateSettings({ google: { ...s, signInCompat } })
          )
        )}
        {row(
          'Prism Search',
          "Your searches run with your own Google cookies, just like google.com. Claude's searches stay in its separate profile.",
          null
        )}
      </div>
      {(g.oauth || g.expired) && <GoogleCheck />}
    </>
  )
}

/** "Why can't I connect?": each step of the Google connection, checked live. */
function GoogleCheck() {
  const { prism } = window
  const [steps, setSteps] = useState<{ step: string; ok: boolean; detail: string }[]>()
  const [busy, setBusy] = useState(false)
  const run = (): void => {
    setBusy(true)
    void prism.google
      .diagnose()
      .then(setSteps)
      .finally(() => setBusy(false))
  }
  useEffect(run, [])
  const linkify = (t: string): React.ReactNode => {
    const m = /(https:\/\/\S+?)([.,)]?)(\s|$)/.exec(t)
    if (!m) return t
    return (
      <>
        {t.slice(0, m.index)}
        <button className="link" onClick={() => void (/^https:\/\/[a-z.]*google\.com\//.test(m[1]) ? prism.google.openExternal(m[1]) : prism.tabs.create(m[1]))}>
          {m[1].replace(/^https:\/\//, '').slice(0, 60)}
        </button>
        {t.slice(m.index + m[1].length)}
      </>
    )
  }
  return (
    <section className="set-group pw-group">
      <div className="pw-head">
        <h2>Connection check</h2>
        <span className="spacer" />
        <button className="ghost small" disabled={busy} onClick={run}>
          {busy ? 'Checking…' : 'Check again'}
        </button>
      </div>
      <div className="set-card">
        {!steps && <div className="set-row"><span className="muted">Checking…</span></div>}
        {steps?.map((s) => (
          <div key={s.step} className={`set-row check-row ${s.ok ? 'ok' : 'bad'}`}>
            <span className="check-mark" aria-label={s.ok ? 'Working' : 'Problem'}>{s.ok ? '✓' : '!'}</span>
            <div className="set-label">
              <span>{s.step}</span>
              <small>{linkify(s.detail)}</small>
            </div>
          </div>
        ))}
      </div>
      <p className="set-note">
        Files from Drive now go to your <button className="link" onClick={() => void prism.tabs.create('prism://briefcase')}>Briefcase</button>.
      </p>
    </section>
  )
}

// ---------- Moving from Chrome ----------

export function ChromeImportSection() {
  const { prism } = window
  const [profiles, setProfiles] = useState<ChromeProfile[]>()
  const [dir, setDir] = useState('')
  const [what, setWhat] = useState({ bookmarks: true, history: true })
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string>()
  useEffect(() => {
    void prism.chrome.profiles().then((p) => {
      setProfiles(p)
      setDir(p[0]?.dir ?? '')
    })
  }, [])

  return (
    <>
      <div className="set-card">
        {profiles && profiles.length === 0 ? (
          <div className="set-row">
            <span className="muted">Chrome isn't installed for this Windows account, so there's nothing to bring over.</span>
          </div>
        ) : (
          <>
            {row(
              'Chrome profile',
              'Prism reads it on this computer only when you press Import.',
              <select aria-label="Chrome profile" value={dir} onChange={(e) => setDir(e.target.value)}>
                {(profiles ?? []).map((p) => (
                  <option key={p.dir} value={p.dir}>
                    {p.name}
                    {p.email ? ` (${p.email})` : ''}
                  </option>
                ))}
              </select>
            )}
            {row('Bookmarks', 'Added to your bookmarks bar; duplicates are skipped.', toggle('Import bookmarks', what.bookmarks, (v) => setWhat({ ...what, bookmarks: v })))}
            {row(
              'History',
              'Your recent browsing (up to 5,000 pages). This turns on Prism history.',
              toggle('Import history', what.history, (v) => setWhat({ ...what, history: v }))
            )}
            <div className="set-row">
              <span className="muted small-text">{result ?? 'If Chrome is open, history may be busy: close Chrome first.'}</span>
              <span className="spacer" />
              <button
                className="primary small"
                disabled={!dir || busy || (!what.bookmarks && !what.history)}
                onClick={async () => {
                  setBusy(true)
                  const r = await prism.chrome.import(dir, what)
                  setBusy(false)
                  setResult(
                    r.error ??
                      [r.bookmarks !== undefined && `${r.bookmarks} bookmarks`, r.history !== undefined && `${r.history} pages of history`].filter(Boolean).join(' and ') +
                        ' imported.'
                  )
                }}
              >
                <DownloadIcon size={14} /> {busy ? 'Importing…' : 'Import'}
              </button>
            </div>
          </>
        )}
      </div>
      <p className="set-note">Passwords from Chrome: Settings → Passwords and autofill → Import passwords.</p>
    </>
  )
}

// ---------- Security, cookies and site data ----------

const PERMISSION_LABEL: Record<string, string> = {
  media: 'Camera and microphone',
  geolocation: 'Location',
  notifications: 'Notifications',
  'clipboard-read': 'Clipboard',
  'display-capture': 'Screen sharing',
  midi: 'MIDI devices'
}

export function SecuritySection({ config }: { config: PrismConfig }) {
  const { prism } = window
  const p = config.settings.privacy
  const set = (patch: Partial<typeof p>): void => void prism.config.updateSettings({ privacy: { ...p, ...patch } })
  const [perms, setPerms] = useState<SitePermission[]>([])
  const [health, setHealth] = useState<PasswordHealth & { logins: LoginInfo[] }>()
  const [leakedLogins, setLeakedLogins] = useState<LoginInfo[]>([])
  const [checking, setChecking] = useState(false)
  const loadPerms = (): void => void prism.permissions.list().then(setPerms)
  useEffect(() => {
    loadPerms()
    void prism.passwords.health().then(setHealth)
  }, [])

  return (
    <>
      <div className="set-card">
        {row('Always use secure connections', 'Load pages over https when the site offers it, and warn before plain http.', toggle('HTTPS-first', p.httpsFirst, (v) => set({ httpsFirst: v })))}
        {row(
          'Block third-party cookies',
          'Sites can’t track you through cookies set by other sites they embed. A few sign-in and payment pages may need it off.',
          toggle('Block third-party cookies', p.blockThirdPartyCookies, (v) => set({ blockThirdPartyCookies: v }))
        )}
        {row('Clear cookies and site data when Prism closes', 'You’ll be signed out of sites each time.', toggle('Clear on exit', p.clearOnExit, (v) => set({ clearOnExit: v })))}
      </div>

      <section className="set-group pw-group">
        <div className="pw-head">
          <h2>Password checkup</h2>
          <span className="spacer" />
          <button
            className="ghost small"
            disabled={checking}
            onClick={async () => {
              setChecking(true)
              const r = await prism.passwords.leaked()
              setChecking(false)
              if (r.error) return toast(r.error)
              setHealth((h) => (h ? { ...h, leaked: r.leaked } : h))
              setLeakedLogins(r.logins ?? [])
            }}
          >
            {checking ? 'Checking…' : 'Check for leaked passwords'}
          </button>
        </div>
        <p className="set-note">The leak check uses Have I Been Pwned: only the first 5 characters of a scrambled (hashed) form of each password are sent, never the password.</p>
        <div className="set-card">
          {health &&
            [
              { label: 'Leaked in a data breach', ids: health.leaked, desc: 'Change these first.' },
              { label: 'Reused', ids: health.reused.flat(), desc: 'The same password on more than one site.' },
              { label: 'Weak', ids: health.weak, desc: 'Short or easy to guess. Prism suggests strong ones on sign-up forms.' }
            ]
              .filter((x) => x.ids !== undefined)
              .map((x) => {
                const list = (x.ids ?? []).map((id) => health.logins.find((l) => l.id === id) ?? leakedLogins.find((l) => l.id === id)).filter((l): l is LoginInfo => Boolean(l))
                const head = (
                  <>
                    <span className={`check-dot${list.length ? ' bad' : ''}`} aria-hidden="true">
                      {!list.length && <CheckIcon size={12} />}
                    </span>
                    <div className="set-label">
                      <span>
                        {x.label}: {list.length}
                      </span>
                      <small>{x.desc}</small>
                    </div>
                  </>
                )
                return list.length ? (
                  <details key={x.label} className="checkup-group">
                    <summary className="set-row">
                      {head}
                      <span className="set-control muted small-text">Show sites</span>
                    </summary>
                    <ul className="checkup-list">
                      {list.map((l) => (
                        <li key={l.id}>
                          <SiteIcon src={faviconFor(l.origin)} size={16} />
                          <span className="pw-site">{l.origin.replace(/^https?:\/\/(www\.)?/, '')}</span>
                          <span className="pw-user muted">{l.username || 'No username'}</span>
                          <button className="link-button" onClick={() => void prism.tabs.create(l.origin)}>
                            Go to site
                          </button>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <div key={x.label} className="set-row">
                    {head}
                  </div>
                )
              })}
        </div>
        {health && <p className="set-note">Open the <button className="link-button" onClick={async () => void prism.tabs.navigate((await prism.tabs.state()).activeId, 'prism://passwords')}>password manager</button> to change a password Prism saved, after you’ve changed it on the site.</p>}
      </section>

      <section className="set-group pw-group">
        <div className="pw-head">
          <h2>Site permissions</h2>
        </div>
        <p className="set-note">Sites ask before using your camera, microphone, location, notifications or clipboard. Your answers are remembered here.</p>
        <div className="set-card">
          {perms.length === 0 && (
            <div className="set-row">
              <span className="muted">No site has asked yet.</span>
            </div>
          )}
          {perms.map((x) => (
            <div key={x.origin + x.permission} className="set-row perm-row">
              <SiteIcon src={faviconFor(x.origin)} size={16} />
              <span className="pw-site">{x.origin.replace(/^https?:\/\/(www\.)?/, '')}</span>
              <span className="pw-user">{PERMISSION_LABEL[x.permission] ?? x.permission}</span>
              <select
                aria-label={`${PERMISSION_LABEL[x.permission] ?? x.permission} for ${x.origin}`}
                value={x.decision}
                onChange={async (e) => {
                  await prism.permissions.set(x.origin, x.permission, e.target.value as 'allow' | 'block' | 'ask')
                  loadPerms()
                }}
              >
                <option value="allow">Allowed</option>
                <option value="block">Blocked</option>
                <option value="ask">Ask again</option>
              </select>
            </div>
          ))}
        </div>
      </section>

      <SiteDataSection />
    </>
  )
}

export function SiteDataSection() {
  const { prism } = window
  const [list, setList] = useState<SiteData[]>()
  const [q, setQ] = useState('')
  const load = (): void => void prism.siteData.list().then(setList)
  useEffect(load, [])
  const shown = (list ?? []).filter((s) => !q || s.site.includes(q.toLowerCase()))
  return (
    <section className="set-group pw-group">
      <div className="pw-head">
        <h2>Cookies and site data</h2>
        <span className="muted small-text">{list?.length ?? 0} sites</span>
        <span className="spacer" />
        <label className="search-input">
          <SearchIcon size={14} />
          <input value={q} placeholder="Search sites" aria-label="Search sites" onChange={(e) => setQ(e.target.value)} />
        </label>
        <button
          className="ghost small"
          disabled={!list?.length}
          onClick={async () => {
            if (!confirm('Delete all cookies and site data? You’ll be signed out of every site.')) return
            await prism.siteData.clearAll()
            load()
            toast('Cleared all cookies and site data')
          }}
        >
          Clear all
        </button>
      </div>
      <p className="set-note">Cookies, local storage, IndexedDB and cached files that sites keep in Prism. Clearing a site signs you out of it.</p>
      <div className="set-card site-data">
        {list && shown.length === 0 && (
          <div className="set-row">
            <span className="muted">{q ? 'No sites match.' : 'No site data yet.'}</span>
          </div>
        )}
        {shown.slice(0, 200).map((s) => (
          <div key={s.site} className="set-row perm-row">
            <SiteIcon src={faviconFor(`https://${s.site}`)} size={16} />
            <span className="pw-site">{s.site}</span>
            <span className="pw-user muted small-text">
              {s.cookies} cookie{s.cookies === 1 ? '' : 's'}
              {s.session ? `, ${s.session} for this session` : ''}
            </span>
            <button
              className="icon-button"
              aria-label={`Clear data for ${s.site}`}
              onClick={async () => {
                await prism.siteData.clear(s.site)
                load()
                toast(`Cleared ${s.site}`)
              }}
            >
              <TrashIcon size={15} />
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}
