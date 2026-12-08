import { useEffect, useState } from 'react'
import type { AddressEntry, LoginInfo, PrismConfig } from '@shared/types'
import { faviconFor } from '../state'
import { CheckIcon, ChevronRightIcon, DownloadIcon, KeyIcon, PencilIcon, PlusIcon, SearchIcon, TrashIcon, UploadIcon, UserIcon } from './icons'
import { SiteIcon } from './TabIcon'
import { Tip } from './Tip'
import { toast } from './Toasts'

const toggleRow = (label: string, desc: string, on: boolean, set: (v: boolean) => void) => (
  <div className="set-row">
    <div className="set-label">
      <span>{label}</span>
      <small>{desc}</small>
    </div>
    <div className="set-control">
      <button role="switch" aria-checked={on} aria-label={label} className={`toggle${on ? ' on' : ''}`} onClick={() => set(!on)}>
        <span />
      </button>
    </div>
  </div>
)

const EMPTY_ADDRESS: AddressEntry = { id: '', label: '', name: '', organization: '', email: '', phone: '', street: '', city: '', region: '', postal: '', country: '' }
const ADDRESS_FIELDS: [keyof AddressEntry, string, string][] = [
  ['label', 'Label', 'Home, Work…'],
  ['name', 'Full name', ''],
  ['email', 'Email', ''],
  ['phone', 'Phone', ''],
  ['street', 'Street address', ''],
  ['city', 'City', ''],
  ['region', 'State or region', ''],
  ['postal', 'ZIP or postal code', ''],
  ['country', 'Country', ''],
  ['organization', 'Company', '']
]

const errText = (e: unknown): string => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** Opens the password manager with Windows Hello. Resolves true once it's open. */
export async function unlockVault(): Promise<boolean> {
  const r = await window.prism.vault.unlock().catch((e) => ({ ok: false, error: errText(e) }))
  if (!r.ok && r.error) toast(r.error)
  return r.ok
}

/**
 * Settings → Passwords and autofill: the switches, a way into the password manager (which opens
 * only with Windows Hello), and moving passwords in and out.
 */
export function PasswordsSection({ config, go }: { config: PrismConfig; go: (url: string) => void }) {
  const { prism } = window
  const s = config.settings.passwords
  const [count, setCount] = useState<number>()
  const [csv, setCsv] = useState<{ count: number; file: string } | null>(null)
  useEffect(() => {
    void prism.passwords.list().then((d) => setCount(d.locked ? d.count : d.logins.length))
  }, [])

  return (
    <>
      <section className="set-group">
        <h2>Saving and filling</h2>
        <div className="set-card">
          {toggleRow('Offer to save passwords', 'After you sign in to a site, Prism asks whether to save the password.', s.offerToSave, (offerToSave) =>
            void prism.config.updateSettings({ passwords: { ...s, offerToSave } })
          )}
          {toggleRow('Autofill', 'Suggest saved sign-ins and addresses when you click into a form.', s.autofill, (autofill) =>
            void prism.config.updateSettings({ passwords: { ...s, autofill } })
          )}
        </div>
      </section>

      <section className="set-group">
        <h2>Password manager</h2>
        <p className="set-note">Opens only after Windows Hello: your computer’s PIN, fingerprint or face. Claude, its browser, modules and connected apps can never read what’s inside.</p>
        <div className="set-card">
          <button className="set-row set-link" onClick={() => go('prism://passwords')}>
            <KeyIcon size={18} />
            <div className="set-label">
              <span>Passwords</span>
              <small>{count === undefined ? '' : `${count} saved`}</small>
            </div>
            <ChevronRightIcon size={16} />
          </button>
          <button className="set-row set-link" onClick={() => go('prism://passwords/addresses')}>
            <UserIcon size={18} />
            <div className="set-label">
              <span>Addresses and contact info</span>
              <small>Filled into checkout and sign-up forms when you pick one</small>
            </div>
            <ChevronRightIcon size={16} />
          </button>
        </div>
      </section>

      <section className="set-group">
        <h2>Import and export</h2>
        <div className="set-card">
          <div className="set-row">
            <div className="set-label">
              <span>Import passwords</span>
              <small>
                {csv ? `${csv.count} passwords imported and encrypted.` : <>From a CSV file. In Chrome: <code>chrome://password-manager/settings</code> → Export passwords.</>}
              </small>
            </div>
            <div className="set-control">
              {csv ? (
                <button
                  className="ghost small"
                  onClick={async () => {
                    await prism.passwords.deleteFile(csv.file)
                    setCsv(null)
                    toast('Deleted the exported file')
                  }}
                >
                  <TrashIcon size={14} /> Delete the CSV file
                </button>
              ) : (
                <button
                  className="ghost small"
                  onClick={async () => {
                    const r = await prism.passwords.importCsv()
                    if (!r) return
                    if (r.error) toast(r.error)
                    else {
                      setCsv({ count: r.imported ?? 0, file: r.file ?? '' })
                      setCount((c) => (c ?? 0) + (r.imported ?? 0))
                    }
                  }}
                >
                  <DownloadIcon size={14} /> Choose file…
                </button>
              )}
            </div>
          </div>
          {csv && <p className="set-note warn-note">That file holds your passwords in plain text. Delete it now that they’re in Prism.</p>}
          <div className="set-row">
            <div className="set-label">
              <span>Export passwords</span>
              <small>Saves every password to a CSV file other browsers and password managers can import. Asks for Windows Hello first.</small>
            </div>
            <div className="set-control">
              <button
                className="ghost small"
                onClick={async () => {
                  if (!confirm('The exported file holds your passwords in plain text. Anyone who opens it can read them. Export anyway?')) return
                  if (!(await unlockVault())) return
                  const r = await prism.passwords.export()
                  if (!r) return
                  if (r.error) toast(r.error === 'locked' ? 'Open the password manager first.' : r.error)
                  else toast(`Exported ${r.exported} passwords. Delete the file once you’ve imported it.`)
                }}
              >
                <UploadIcon size={14} /> Export…
              </button>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}

/** prism://passwords: the password manager itself, locked until Windows Hello. */
export function PasswordManager({ config, tab, go }: { config: PrismConfig; tab?: string; go: (url: string) => void }) {
  const { prism } = window
  const [open, setOpen] = useState<boolean>()
  const [busy, setBusy] = useState(false)
  const current = tab === 'addresses' ? 'addresses' : 'passwords'
  const check = (): void => void prism.vault.status().then((s) => setOpen(s.open))
  useEffect(() => {
    check()
    // Locks itself after a few minutes away; the page follows.
    const t = setInterval(check, 20_000)
    return () => clearInterval(t)
  }, [])

  const unlock = async (): Promise<void> => {
    setBusy(true)
    const ok = await unlockVault()
    setBusy(false)
    if (ok) setOpen(true)
  }

  return (
    <div className="page pw-manager">
      <div className="page-head">
        <span className="page-icon"><KeyIcon size={22} /></span>
        <h1>Password manager</h1>
        <span className="spacer" />
        {open && (
          <button
            className="ghost small"
            onClick={async () => {
              await prism.vault.lock()
              setOpen(false)
            }}
          >
            Lock
          </button>
        )}
      </div>
      {open === false && (
        <div className="pw-locked">
          <span className="pw-lock-icon" aria-hidden="true"><KeyIcon size={30} /></span>
          <h2>Locked</h2>
          <p className="muted">Confirm it’s you with your computer’s PIN, fingerprint or face to see your saved passwords and addresses.</p>
          <button className="primary" disabled={busy} onClick={() => void unlock()}>
            {busy ? 'Waiting for Windows Hello…' : 'Unlock with Windows Hello'}
          </button>
        </div>
      )}
      {open && (
        <>
          <div className="hub-tabs" role="tablist" aria-label="Password manager">
            <button role="tab" aria-selected={current === 'passwords'} className={current === 'passwords' ? 'on' : ''} onClick={() => go('prism://passwords')}>
              Passwords
            </button>
            <button role="tab" aria-selected={current === 'addresses'} className={current === 'addresses' ? 'on' : ''} onClick={() => go('prism://passwords/addresses')}>
              Addresses
            </button>
          </div>
          {current === 'passwords' ? <PasswordList onLocked={() => setOpen(false)} /> : <AddressList config={config} onLocked={() => setOpen(false)} />}
        </>
      )}
    </div>
  )
}

function PasswordList({ onLocked }: { onLocked: () => void }) {
  const { prism } = window
  const [data, setData] = useState<{ logins: LoginInfo[]; never: string[]; available: boolean }>()
  const [q, setQ] = useState('')
  const [shown, setShown] = useState<Record<string, string>>({})
  const [copied, setCopied] = useState<string | null>(null)
  const [adding, setAdding] = useState<{ site: string; username: string; password: string; error?: string } | null>(null)
  const load = (): void =>
    void prism.passwords.list().then((d) => {
      if (d.locked) onLocked()
      else setData(d)
    })
  useEffect(load, [])

  const logins = (data?.logins ?? []).filter((l) => !q || `${l.origin} ${l.username}`.toLowerCase().includes(q.toLowerCase()))
  const site = (origin: string): string => origin.replace(/^https?:\/\/(www\.)?/, '')

  return (
    <section className="set-group pw-group">
      <div className="pw-head">
        <span className="muted small-text">{data?.logins.length ?? 0} saved</span>
        <span className="spacer" />
        <label className="search-input">
          <SearchIcon size={14} />
          <input value={q} placeholder="Search passwords" aria-label="Search passwords" onChange={(e) => setQ(e.target.value)} />
        </label>
        <button className="ghost small" onClick={() => setAdding({ site: '', username: '', password: '' })}>
          <PlusIcon size={14} /> Add
        </button>
      </div>
      {data && !data.available && <p className="error">Windows can't encrypt data for this account, so Prism won't save passwords.</p>}
      <div className="set-card">
        {adding && (
          <form
            className="pw-add"
            onSubmit={async (e) => {
              e.preventDefault()
              const r = await prism.passwords.add(adding.site, adding.username, adding.password)
              if (r.error) setAdding({ ...adding, error: r.error })
              else {
                setAdding(null)
                load()
              }
            }}
          >
            <input autoFocus placeholder="Site (example.com)" aria-label="Site" value={adding.site} onChange={(e) => setAdding({ ...adding, site: e.target.value })} />
            <input placeholder="Username or email" aria-label="Username" value={adding.username} onChange={(e) => setAdding({ ...adding, username: e.target.value })} />
            <input type="password" placeholder="Password" aria-label="Password" value={adding.password} onChange={(e) => setAdding({ ...adding, password: e.target.value })} />
            <button className="primary small" type="submit">Save</button>
            <button className="ghost small" type="button" onClick={() => setAdding(null)}>Cancel</button>
            {adding.error && <p className="error">{adding.error}</p>}
          </form>
        )}
        {logins.length === 0 && !adding && (
          <div className="set-row">
            <span className="muted">{q ? 'No saved passwords match.' : 'No saved passwords yet. Sign in to a site and Prism will offer to save it.'}</span>
          </div>
        )}
        {logins.map((l) => (
          <div key={l.id} className="set-row pw-row">
            <SiteIcon src={faviconFor(l.origin)} size={18} />
            <span className="pw-site">{site(l.origin)}</span>
            <span className="pw-user">{l.username || <span className="muted">No username</span>}</span>
            <span className="pw-secret">{shown[l.id] ?? '••••••••••'}</span>
            <Tip label={shown[l.id] ? 'Hide password' : 'Show password'} placement="top">
              <button
                className="icon-button"
                aria-label={shown[l.id] ? 'Hide password' : 'Show password'}
                onClick={async () => {
                  if (shown[l.id]) return setShown(({ [l.id]: _h, ...rest }) => rest)
                  const pw = await prism.passwords.reveal(l.id)
                  if (pw) setShown((m) => ({ ...m, [l.id]: pw }))
                  else load()
                }}
              >
                <KeyIcon size={15} />
              </button>
            </Tip>
            <Tip label="Copy password" placement="top">
              <button
                className="icon-button"
                aria-label="Copy password"
                onClick={async () => {
                  await prism.passwords.copy(l.id)
                  setCopied(l.id)
                  setTimeout(() => setCopied(null), 1400)
                }}
              >
                {copied === l.id ? <CheckIcon size={15} /> : <CopyGlyph />}
              </button>
            </Tip>
            <Tip label="Delete" placement="top">
              <button
                className="icon-button"
                aria-label={`Delete the password for ${site(l.origin)}`}
                onClick={async () => {
                  if (!confirm(`Delete the saved password for ${site(l.origin)}?`)) return
                  await prism.passwords.remove(l.id)
                  load()
                }}
              >
                <TrashIcon size={15} />
              </button>
            </Tip>
          </div>
        ))}
      </div>
      {data && data.never.length > 0 && (
        <details className="never-list">
          <summary>Never saved for {data.never.length} site{data.never.length === 1 ? '' : 's'}</summary>
          {data.never.map((o) => (
            <div key={o} className="never-row">
              <span>{site(o)}</span>
              <button
                className="link-button"
                onClick={async () => {
                  await prism.passwords.allow(o)
                  load()
                }}
              >
                Allow again
              </button>
            </div>
          ))}
        </details>
      )}
    </section>
  )
}

function AddressList({ config, onLocked }: { config: PrismConfig; onLocked: () => void }) {
  const { prism } = window
  const [addresses, setAddresses] = useState<AddressEntry[]>([])
  const [editing, setEditing] = useState<AddressEntry | null>(null)
  const load = (): void =>
    void prism.vault.status().then((s) => {
      if (!s.open) return onLocked()
      void prism.addresses.list().then(setAddresses)
    })
  useEffect(load, [])
  return (
    <section className="set-group">
      <div className="pw-head">
        <span className="muted small-text">{addresses.length} saved</span>
        <span className="spacer" />
        <button className="ghost small" onClick={() => setEditing({ ...EMPTY_ADDRESS, name: [config.profile.firstName, config.profile.lastName].filter(Boolean).join(' '), email: config.profile.email })}>
          <PlusIcon size={14} /> Add
        </button>
      </div>
      <div className="set-card">
        {editing && (
          <form
            className="address-form"
            onSubmit={async (e) => {
              e.preventDefault()
              await prism.addresses.save(editing)
              setEditing(null)
              load()
            }}
          >
            {ADDRESS_FIELDS.map(([key, label, ph]) => (
              <label key={key} className={`field${key === 'street' ? ' wide' : ''}`}>
                <span>{label}</span>
                <input placeholder={ph} value={editing[key]} onChange={(e) => setEditing({ ...editing, [key]: e.target.value })} />
              </label>
            ))}
            <div className="address-actions">
              <button className="primary small" type="submit">Save address</button>
              <button className="ghost small" type="button" onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </form>
        )}
        {addresses.length === 0 && !editing && (
          <div className="set-row">
            <span className="muted">No addresses yet.</span>
          </div>
        )}
        {addresses.map((a) => (
          <div key={a.id} className="set-row">
            <div className="set-label">
              <span>{a.label || a.name || 'Address'}</span>
              <small>{[a.name, a.street, a.city, a.region, a.postal, a.email, a.phone].filter(Boolean).join(' · ')}</small>
            </div>
            <div className="set-control">
              <button className="icon-button" aria-label={`Edit ${a.label || 'address'}`} onClick={() => setEditing(a)}>
                <PencilIcon size={15} />
              </button>
              <button
                className="icon-button"
                aria-label={`Delete ${a.label || 'address'}`}
                onClick={async () => {
                  await prism.addresses.remove(a.id)
                  load()
                }}
              >
                <TrashIcon size={15} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

const CopyGlyph = () => (
  <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
  </svg>
)
