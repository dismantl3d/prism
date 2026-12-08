// Runs in the user's website tabs (never in Claude's browser), in an isolated world the page can't reach.
// It notices sign-ins so Prism can offer to save the password, and offers saved logins and addresses
// when a sign-in or address field is focused. Pages never see saved data until the user picks it.
import { contextBridge, ipcRenderer } from 'electron'

// Google's sign-in refuses browsers whose `window.chrome` lacks Chrome's own parts (Electron's is
// empty). When the user's setting allows it, pages get Chrome's `loadTimes`, `csi` and `app`, as in
// every Chrome tab (see src/main/googleSignIn.ts). This runs before any of the page's scripts.
if (/^https?:$/.test(location.protocol) && ipcRenderer.sendSync('forms:chrome-compat') === true) {
  contextBridge.executeInMainWorld({
    func: () => {
      const w = window as unknown as { chrome?: Record<string, unknown> }
      const c = w.chrome ?? {}
      const nav = (): PerformanceNavigationTiming | undefined =>
        performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
      const at = (ms = 0): number => (performance.timeOrigin + ms) / 1000
      // Same names, order and shapes as Chrome's.
      if (!c.loadTimes)
        c.loadTimes = function loadTimes() {
          const n = nav()
          const proto = n?.nextHopProtocol || 'http/1.1'
          const h2 = proto === 'h2' || proto === 'h3'
          return {
            requestTime: at(n?.requestStart),
            startLoadTime: at(),
            commitLoadTime: at(n?.responseStart),
            finishDocumentLoadTime: n?.domContentLoadedEventEnd ? at(n.domContentLoadedEventEnd) : 0,
            finishLoadTime: n?.loadEventEnd ? at(n.loadEventEnd) : 0,
            firstPaintTime: at(performance.getEntriesByName('first-paint')[0]?.startTime ?? 0),
            firstPaintAfterLoadTime: 0,
            navigationType: n?.type === 'reload' ? 'Reload' : n?.type === 'back_forward' ? 'BackForward' : 'Other',
            wasFetchedViaSpdy: h2,
            wasNpnNegotiated: h2,
            npnNegotiatedProtocol: h2 ? proto : 'unknown',
            wasAlternateProtocolAvailable: false,
            connectionInfo: proto
          }
        }
      if (!c.csi)
        c.csi = function csi() {
          const n = nav()
          return {
            startE: Math.round(performance.timeOrigin),
            onloadT: Math.round(performance.timeOrigin + (n?.domContentLoadedEventEnd ?? 0)),
            pageT: performance.now(),
            tran: n?.type === 'reload' ? 16 : n?.type === 'back_forward' ? 6 : 15
          }
        }
      if (!c.app) {
        const InstallState = { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' }
        const RunningState = { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' }
        c.app = {
          isInstalled: false,
          InstallState,
          RunningState,
          getDetails: function getDetails() {
            return null
          },
          getIsInstalled: function getIsInstalled() {
            return false
          },
          installState: function installState(cb?: (s: string) => void) {
            if (typeof cb === 'function') setTimeout(() => cb(InstallState.NOT_INSTALLED), 0)
          },
          runningState: function runningState() {
            return RunningState.CANNOT_RUN
          }
        }
      }
      if (!w.chrome) w.chrome = c
    }
  })
}

type Login = { id: string; username: string }
type Address = { id: string; label: string; summary: string }
type FieldKind = 'username' | 'password' | 'name' | 'given' | 'family' | 'email' | 'tel' | 'street' | 'city' | 'region' | 'postal' | 'country' | 'org'

const TEXTY = /^(text|email|tel|search|url|)$/

function kindOf(el: HTMLInputElement): FieldKind | null {
  if (el.type === 'password') return 'password'
  if (!TEXTY.test(el.type) || el.readOnly || el.disabled) return null
  const ac = (el.autocomplete || '').toLowerCase()
  const hint = `${ac} ${el.name} ${el.id} ${el.placeholder} ${el.getAttribute('aria-label') ?? ''}`.toLowerCase()
  if (/username|login|user[\s_-]?id|account/.test(hint)) return 'username'
  if (/\bemail\b|e-mail/.test(hint) || el.type === 'email') {
    // An email box right before a password box is a username.
    const form = el.form ?? document
    return form.querySelector('input[type=password]') ? 'username' : 'email'
  }
  if (/given-name|first[\s_-]?name|fname/.test(hint)) return 'given'
  if (/family-name|last[\s_-]?name|lname|surname/.test(hint)) return 'family'
  if (/\bname\b|full[\s_-]?name/.test(hint) && !/user|company|org/.test(hint)) return 'name'
  if (/\btel\b|phone|mobile/.test(hint) || el.type === 'tel') return 'tel'
  if (/street|address-line1|address1|addr/.test(hint)) return 'street'
  if (/address-level2|\bcity\b|town/.test(hint)) return 'city'
  if (/address-level1|state|province|region|county/.test(hint)) return 'region'
  if (/postal|zip/.test(hint)) return 'postal'
  if (/country/.test(hint)) return 'country'
  if (/organization|company|\borg\b/.test(hint)) return 'org'
  return null
}

/** Set a value the way typing would, so frameworks like React notice it. */
function fill(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

// ---------- Noticing sign-ins ----------
let lastSent = ''
function capture(scope: ParentNode | null): void {
  const root = scope ?? document
  const pw = [...root.querySelectorAll<HTMLInputElement>('input[type=password]')].find((i) => i.value)
  if (!pw) return
  const inputs = [...(pw.form ?? document).querySelectorAll<HTMLInputElement>('input')]
  const idx = inputs.indexOf(pw)
  const user = inputs
    .slice(0, idx < 0 ? inputs.length : idx)
    .reverse()
    .find((i) => TEXTY.test(i.type) && i.value && i.type !== 'search')
  const key = `${user?.value ?? ''}\n${pw.value}`
  if (key === lastSent) return
  lastSent = key
  ipcRenderer.send('forms:submitted', { username: user?.value ?? '', password: pw.value })
}
document.addEventListener('submit', (e) => capture(e.target as HTMLFormElement), true)
document.addEventListener(
  'click',
  (e) => {
    const b = (e.target as Element | null)?.closest?.('button, input[type=submit], [role=button]')
    if (b) setTimeout(() => capture(b.closest('form') ?? document), 0)
  },
  true
)
document.addEventListener(
  'keydown',
  (e) => {
    const t = e.target as HTMLInputElement
    if (e.key === 'Enter' && t?.tagName === 'INPUT') setTimeout(() => capture(t.form ?? document), 0)
  },
  true
)

// ---------- Suggestions ----------
let host: HTMLDivElement | null = null
let shadow: ShadowRoot | null = null

function closeMenu(): void {
  host?.remove()
  host = null
  shadow = null
}

function menu(anchor: HTMLInputElement, items: { title: string; sub: string; pick: () => void }[], footer: string): void {
  closeMenu()
  if (!items.length) return
  host = document.createElement('div')
  host.style.cssText = 'position:absolute;z-index:2147483647;top:0;left:0'
  shadow = host.attachShadow({ mode: 'closed' })
  const r = anchor.getBoundingClientRect()
  const top = r.bottom + scrollY + 4
  const left = r.left + scrollX
  shadow.innerHTML = `<style>
    .m{position:absolute;top:${top}px;left:${left}px;min-width:${Math.max(240, r.width)}px;max-width:380px;background:#fff;color:#1f1f1f;
      border-radius:10px;box-shadow:0 4px 18px rgba(0,0,0,.2),0 0 0 1px rgba(0,0,0,.06);padding:6px 0;font:13px/1.35 'Segoe UI',system-ui,sans-serif}
    button{all:unset;box-sizing:border-box;display:flex;gap:10px;align-items:center;width:100%;padding:7px 14px;cursor:pointer}
    button:hover,button:focus{background:#eef1f5}
    .i{width:28px;height:28px;border-radius:50%;background:#eef1f5;display:grid;place-items:center;flex:none;color:#5f6368}
    .t{display:flex;flex-direction:column;min-width:0}.t b{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .t span{color:#5f6368;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .f{border-top:1px solid #e3e5e8;margin-top:4px;padding:7px 14px 2px;color:#5f6368;font-size:11.5px}
  </style><div class="m" role="listbox"></div>`
  const list = shadow.querySelector('.m')!
  const icon = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="M10.8 12.2L19 4M16 7l2 2M14 9l2 2"/></svg>`
  for (const it of items) {
    const b = document.createElement('button')
    b.setAttribute('role', 'option')
    b.innerHTML = `<span class="i">${icon}</span><span class="t"><b></b><span></span></span>`
    b.querySelector('b')!.textContent = it.title
    b.querySelector('.t span')!.textContent = it.sub
    // mousedown, so the field doesn't blur and close the menu first.
    b.addEventListener('mousedown', (e) => {
      e.preventDefault()
      it.pick()
      closeMenu()
    })
    list.appendChild(b)
  }
  const f = document.createElement('div')
  f.className = 'f'
  f.textContent = footer
  list.appendChild(f)
  document.documentElement.appendChild(host)
}

document.addEventListener(
  'focusin',
  async (e) => {
    const el = e.target as HTMLInputElement
    if (el?.tagName !== 'INPUT') return
    const kind = kindOf(el)
    if (!kind) return closeMenu()
    // A sign-up or change-password field: offer a strong password instead of saved logins.
    const scope = el.form ?? document
    const isNew =
      kind === 'password' &&
      (el.autocomplete === 'new-password' ||
        scope.querySelectorAll('input[type=password]').length >= 2 ||
        /new|confirm|sign.?up|register|create/i.test(`${el.name} ${el.id} ${el.placeholder} ${scope instanceof HTMLFormElement ? scope.action : ''}`))
    if (isNew && !el.value) {
      menu(
        el,
        [
          {
            title: 'Use a strong password',
            sub: 'Prism makes one and offers to save it after you sign up',
            pick: async () => {
              const pw = (await ipcRenderer.invoke('forms:generate')) as string | null
              if (!pw) return
              for (const p of scope.querySelectorAll<HTMLInputElement>('input[type=password]')) if (!p.value || p === el) fill(p, pw)
            }
          }
        ],
        'Suggested by Prism'
      )
      return
    }
    const offer = (await ipcRenderer.invoke('forms:suggest', kind === 'username' || kind === 'password' ? 'login' : 'address')) as {
      logins?: Login[]
      addresses?: Address[]
    } | null
    if (!offer || document.activeElement !== el) return
    if (offer.logins) {
      menu(
        el,
        offer.logins.map((l) => ({
          title: l.username || '(no username)',
          sub: '••••••••',
          pick: async () => {
            const login = (await ipcRenderer.invoke('forms:login', l.id)) as { username: string; password: string } | null
            if (!login) return
            const scope = el.form ?? document
            const pw = scope.querySelector<HTMLInputElement>('input[type=password]')
            const inputs = [...scope.querySelectorAll<HTMLInputElement>('input')]
            const user =
              kind === 'username'
                ? el
                : inputs
                    .slice(0, pw ? inputs.indexOf(pw) : inputs.length)
                    .reverse()
                    .find((i) => TEXTY.test(i.type) && i.type !== 'search' && !i.readOnly)
            if (user && login.username) fill(user, login.username)
            if (pw) fill(pw, login.password)
          }
        })),
        'Saved in Prism'
      )
    } else if (offer.addresses) {
      menu(
        el,
        offer.addresses.map((a) => ({
          title: a.label,
          sub: a.summary,
          pick: async () => {
            const full = (await ipcRenderer.invoke('forms:address', a.id)) as Record<string, string> | null
            if (!full) return
            const parts = full.name.trim().split(/\s+/)
            const values: Partial<Record<FieldKind, string>> = {
              name: full.name,
              given: parts[0] ?? '',
              family: parts.slice(1).join(' '),
              email: full.email,
              tel: full.phone,
              street: full.street,
              city: full.city,
              region: full.region,
              postal: full.postal,
              country: full.country,
              org: full.organization
            }
            for (const input of (el.form ?? document).querySelectorAll<HTMLInputElement>('input')) {
              const k = kindOf(input)
              const v = k && values[k]
              if (v && !input.value) fill(input, v)
            }
          }
        })),
        'Addresses saved in Prism'
      )
    }
  },
  true
)
document.addEventListener('focusout', () => setTimeout(closeMenu, 150), true)
addEventListener('keydown', (e) => e.key === 'Escape' && closeMenu(), true)
addEventListener('scroll', closeMenu, true)
