import { session, type Session } from 'electron'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import type { PermissionAsk, SiteData, SitePermission } from '@shared/types'
import type { AdBlock, Reputation } from './shields'

/** Permissions a site gets without asking: harmless, or needed for normal pages to work. */
const ALWAYS = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'window-management', 'keyboardLock'])
/** Permissions Prism asks about once per site. Anything else is refused. */
const ASK: Record<string, string> = {
  media: 'use your camera or microphone',
  geolocation: 'know your location',
  notifications: 'show notifications',
  'clipboard-read': 'see what you copy',
  midi: 'use your MIDI devices',
  'display-capture': 'share your screen',
  idleDetection: 'know when you are away',
  hid: 'use your input devices',
  serial: 'use serial devices',
  usb: 'use USB devices'
}

/** "news.bbc.co.uk" → "bbc.co.uk": good enough to tell first- from third-party. */
function site(host: string): string {
  const parts = host.replace(/^\./, '').toLowerCase().split('.')
  if (parts.length <= 2) return parts.join('.')
  const two = parts.slice(-2).join('.')
  return /^(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(two) ? parts.slice(-3).join('.') : two
}
const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}
const isLocal = (host: string): boolean => host === 'localhost' || /^\d+(\.\d+){3}$/.test(host) || host.endsWith('.localhost') || host.endsWith('.local')

/**
 * Security and site data for the user's own browser profile:
 * - asks before sites use the camera, microphone, location, notifications and similar, and remembers the answer
 * - optionally blocks third-party cookies
 * - HTTPS-first: plain http pages are tried over https, falling back with a "Not secure" warning
 * - lists, and clears, cookies and stored site data (local storage, IndexedDB, cache)
 */
export class SiteSecurity extends EventEmitter {
  private ses: Session
  private decisions: Record<string, Record<string, 'allow' | 'block'>> = {}
  private pending = new Map<string, (ok: boolean) => void>()
  /** Hosts where the https upgrade failed this session, so they load over http. */
  private httpOnly = new Set<string>()

  /** Ads and trackers blocked, per page (web contents id). */
  blocked = new Map<number, number>()

  constructor(
    partition: string,
    private file: string,
    private opts: () => { blockThirdParty: boolean; httpsFirst: boolean; adblock: boolean; allowAds: string[]; warnDangerous: boolean; pdfViewer?: boolean },
    /** Requests from Prism's hidden search windows that can be skipped (fonts, images on All…). */
    private skip: (d: Electron.OnBeforeRequestListenerDetails) => boolean,
    private shields?: { adblock: AdBlock; reputation: Reputation }
  ) {
    super()
    this.ses = session.fromPartition(partition)
    try {
      this.decisions = JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      this.decisions = {}
    }

    this.ses.setPermissionRequestHandler((wc, permission, callback, details) => {
      if (ALWAYS.has(permission)) return callback(true)
      const what = ASK[permission]
      const origin = (() => {
        try {
          return new URL(details.requestingUrl || wc.getURL()).origin
        } catch {
          return ''
        }
      })()
      if (!what || !/^https?:/.test(origin)) return callback(false)
      const saved = this.decisions[origin]?.[permission]
      if (saved) return callback(saved === 'allow')
      const id = randomUUID()
      this.pending.set(id, (ok) => {
        this.decide(origin, permission, ok ? 'allow' : 'block')
        callback(ok)
      })
      this.emit('ask', { id, origin, permission, what } satisfies PermissionAsk)
    })
    this.ses.setPermissionCheckHandler((_wc, permission, origin) => {
      if (ALWAYS.has(permission)) return true
      return this.decisions[origin]?.[permission] === 'allow'
    })

    this.install()
    if (this.shields) void this.shields.adblock.load().then(() => this.shields?.adblock.cosmetics(this.ses))
  }

  /**
   * One request handler per profile (Electron allows only one per event), doing, in order:
   * skip what hidden search windows don't need, warn before known-dangerous sites, upgrade to
   * https, then block ads and trackers.
   */
  install(): void {
    this.ses.webRequest.onBeforeRequest((d, cb) => {
      if (this.skip(d)) return cb({ cancel: true })
      const o = this.opts()
      if (d.resourceType === 'mainFrame') {
        if (o.warnDangerous && this.shields?.reputation.isDangerous(d.url)) {
          this.emit('dangerous', d.webContentsId, d.url)
          return cb({ cancel: true })
        }
        if (o.httpsFirst && d.url.startsWith('http://')) {
          const host = hostOf(d.url)
          if (host && !isLocal(host) && !this.httpOnly.has(host)) return cb({ redirectURL: d.url.replace(/^http:/, 'https:') })
        }
        if (d.webContentsId !== undefined) this.blocked.set(d.webContentsId, 0)
        return cb({})
      }
      const blocker = this.shields?.adblock.blocker
      if (!o.adblock || !blocker) return cb({})
      let top = ''
      try {
        top = d.frame?.top?.url ?? ''
      } catch {
        top = ''
      }
      if (o.allowAds.includes(site(hostOf(top || d.referrer || '')))) return cb({})
      blocker.onBeforeRequest(d, (r: Electron.CallbackResponse) => {
        if ((r.cancel || r.redirectURL) && d.webContentsId !== undefined) {
          this.blocked.set(d.webContentsId, (this.blocked.get(d.webContentsId) ?? 0) + 1)
          this.emit('blocked', d.webContentsId)
          // A blocked frame or image leaves an empty box behind: tell the page to collapse it.
          if (d.resourceType === 'subFrame' || d.resourceType === 'image') this.emit('blocked-element', d.webContentsId, d.url)
        }
        cb(r)
      })
    })
    const thirdParty = (d: { url: string; resourceType: string; frame?: Electron.WebFrameMain | null; referrer?: string }): boolean => {
      if (!this.opts().blockThirdParty || d.resourceType === 'mainFrame') return false
      let top = ''
      try {
        top = d.frame?.top?.url ?? ''
      } catch {
        top = ''
      }
      top = top || d.referrer || ''
      const a = hostOf(top)
      const b = hostOf(d.url)
      return Boolean(a && b && site(a) !== site(b))
    }
    this.ses.webRequest.onBeforeSendHeaders((d, cb) => {
      let headers = d.requestHeaders
      if (thirdParty(d)) {
        headers = { ...headers }
        delete headers.Cookie
        delete headers.cookie
      }
      cb({ requestHeaders: headers })
    })
    this.ses.webRequest.onHeadersReceived((d, cb) => {
      // A PDF opening in a tab goes to Prism's PDF viewer instead (downloads, marked attachment, don't).
      if (d.resourceType === 'mainFrame' && this.opts().pdfViewer && d.webContentsId !== undefined && /^https?:/.test(d.url)) {
        const h = Object.fromEntries(Object.entries(d.responseHeaders ?? {}).map(([k, v]) => [k.toLowerCase(), v.join(',')]))
        if (/application\/(x-)?pdf/i.test(h['content-type'] ?? '') && !/attachment/i.test(h['content-disposition'] ?? '') && (d.statusCode ?? 200) < 300) {
          this.emit('pdf', d.webContentsId, d.url)
          return cb({ cancel: true })
        }
      }
      let headers = d.responseHeaders
      let stripped = false
      if (thirdParty(d) && headers) {
        const kept: Record<string, string[]> = {}
        for (const [k, v] of Object.entries(headers)) if (k.toLowerCase() !== 'set-cookie') kept[k] = v
        headers = kept
        stripped = true
      }
      const blocker = this.shields?.adblock.blocker
      if (blocker && this.opts().adblock && (d.resourceType === 'mainFrame' || d.resourceType === 'subFrame')) {
        // Filter lists can add CSP rules that stop some ad scripts.
        return blocker.onHeadersReceived({ ...d, responseHeaders: headers }, (r: Electron.HeadersReceivedResponse) =>
          cb(r.responseHeaders || !stripped ? r : { ...r, responseHeaders: headers })
        )
      }
      cb(stripped ? { responseHeaders: headers } : {})
    })
  }

  /** The https upgrade of this page failed: load it over http and remember for this session. */
  httpsFailed(url: string): string | null {
    if (!url.startsWith('https://')) return null
    const host = hostOf(url)
    if (!host || this.httpOnly.has(host)) return null
    this.httpOnly.add(host)
    return url.replace(/^https:/, 'http:')
  }

  answer(id: string, allow: boolean): void {
    this.pending.get(id)?.(allow)
    this.pending.delete(id)
  }

  private decide(origin: string, permission: string, d: 'allow' | 'block'): void {
    this.decisions[origin] = { ...(this.decisions[origin] ?? {}), [permission]: d }
    this.save()
  }

  permissions(): SitePermission[] {
    return Object.entries(this.decisions).flatMap(([origin, perms]) =>
      Object.entries(perms).map(([permission, decision]) => ({ origin, permission, what: ASK[permission] ?? permission, decision }))
    )
  }

  setPermission(origin: string, permission: string, decision: 'allow' | 'block' | 'ask'): void {
    if (decision === 'ask') {
      delete this.decisions[origin]?.[permission]
      if (this.decisions[origin] && !Object.keys(this.decisions[origin]).length) delete this.decisions[origin]
    } else this.decisions[origin] = { ...(this.decisions[origin] ?? {}), [permission]: decision }
    this.save()
  }

  private save(): void {
    fs.writeFileSync(this.file, JSON.stringify(this.decisions))
  }

  /** Sites with cookies stored, grouped by site. */
  async siteData(): Promise<SiteData[]> {
    const cookies = await this.ses.cookies.get({})
    const by = new Map<string, SiteData>()
    for (const c of cookies) {
      const s = site(c.domain ?? '')
      if (!s) continue
      const e = by.get(s) ?? { site: s, cookies: 0, session: 0 }
      e.cookies++
      if (c.session) e.session++
      by.set(s, e)
    }
    return [...by.values()].sort((a, b) => b.cookies - a.cookies)
  }

  /** Remove a site's cookies and everything it stored (local storage, IndexedDB, cache…). */
  async clearSite(s: string): Promise<void> {
    for (const c of await this.ses.cookies.get({})) {
      if (site(c.domain ?? '') !== s) continue
      const host = (c.domain ?? '').replace(/^\./, '')
      await this.ses.cookies.remove(`${c.secure ? 'https' : 'http'}://${host}${c.path ?? '/'}`, c.name).catch(() => {})
    }
    for (const origin of [`https://${s}`, `https://www.${s}`, `http://${s}`, `http://www.${s}`]) {
      await this.ses.clearStorageData({ origin }).catch(() => {})
    }
  }

  async clearAll(): Promise<void> {
    await this.ses.clearStorageData()
    await this.ses.clearCache()
  }
}
