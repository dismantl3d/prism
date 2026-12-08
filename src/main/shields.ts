import { ElectronBlocker } from '@ghostery/adblocker-electron'
import { ipcMain, type Session } from 'electron'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { parse } from 'tldts-experimental'
import type { SiteReport } from '@shared/types'
import { adblockPreloadPath } from './paths'

/**
 * Ad and tracker blocking with the community filter lists (EasyList, EasyPrivacy, uBlock Origin's
 * lists), compiled once and cached on disk so startup stays fast, then refreshed in the background
 * when the cache is more than a day old (sites like YouTube change their ads weekly). Network
 * blocking is wired into SiteSecurity's request handler. Cosmetic filtering (hiding leftover ad
 * boxes) uses the blocker's own preload script; scriptlets (the filter lists' small page scripts,
 * e.g. the ones that strip YouTube's video ads) run from Prism's `adblock` frame preload, once per
 * frame and before the page's own scripts.
 *
 * The blocker's built-in handler injects scriptlets into the top page each time any frame asks,
 * so on pages with many iframes (YouTube) the same JSON/fetch hooks wrapped each other until the
 * page's own code overflowed the stack: missing view counts, dead players. Hence our own handlers.
 */
export class AdBlock {
  blocker?: ElectronBlocker
  private ready?: Promise<void>
  private ipcDone = false
  private refreshing = false

  /** Whether blocking applies to a page (the setting is on and the site isn't on the allow list). */
  enabledFor: (url: string) => boolean = () => true

  constructor(private cacheFile: string) {}

  load(): Promise<void> {
    this.ready ??= ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, {
      path: this.cacheFile,
      read: fs.promises.readFile,
      write: fs.promises.writeFile
    })
      .then((b) => {
        this.blocker = b
        void this.refreshIfStale()
      })
      .catch((err) => console.error('[adblock] lists could not load:', (err as Error).message))
    return this.ready
  }

  /** Download fresh lists when the cache is older than a day; the old ones keep working meanwhile. */
  private async refreshIfStale(): Promise<void> {
    if (this.refreshing) return
    try {
      const age = Date.now() - fs.statSync(this.cacheFile).mtimeMs
      if (age < 24 * 3600_000) return
    } catch {
      return // no cache file: it was just downloaded
    }
    this.refreshing = true
    try {
      const fresh = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch)
      await fs.promises.writeFile(this.cacheFile, fresh.serialize())
      this.blocker = fresh
    } catch (err) {
      console.error('[adblock] could not refresh the lists:', (err as Error).message) // offline: keep the cached ones
    } finally {
      this.refreshing = false
    }
  }

  private hostParts(url: string): { hostname: string; domain: string } | null {
    try {
      const u = new URL(url)
      if (!/^https?:$/.test(u.protocol)) return null
      const parsed = parse(url)
      return { hostname: parsed.hostname || u.hostname, domain: parsed.domain || '' }
    } catch {
      return null
    }
  }

  /** The filter lists' scriptlets for a frame, as one script (empty when none apply). */
  scriptlets(url: string): string {
    const b = this.blocker
    const h = this.hostParts(url)
    if (!b || !h || !this.enabledFor(url)) return ''
    const { active, scripts } = b.getCosmeticsFilters({
      url,
      ...h,
      getBaseRules: false,
      getInjectionRules: true,
      getExtendedRules: false,
      getRulesFromHostname: true,
      getRulesFromDOM: false
    })
    if (active === false || !scripts.length) return ''
    // Each scriptlet in its own try, so one that throws doesn't stop the rest.
    return scripts.map((s) => `try{${s}}catch(e){}`).join('\n')
  }

  /** Cosmetic filtering for a browser profile. */
  cosmetics(ses: Session): void {
    if (!this.blocker) return
    if (!this.ipcDone) {
      this.ipcDone = true
      // Element hiding only: scriptlets come from the adblock preload (see the class comment).
      ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', (e, url: string, msg?: { classes?: string[]; hrefs?: string[]; ids?: string[]; lifecycle?: string }) => {
        const b = this.blocker
        const h = this.hostParts(url)
        if (!b || !h || !this.enabledFor(url)) return
        const first = msg === undefined
        const { active, styles } = b.getCosmeticsFilters({
          url,
          ...h,
          classes: msg?.classes,
          hrefs: msg?.hrefs,
          ids: msg?.ids,
          getBaseRules: first,
          getInjectionRules: false,
          getExtendedRules: false,
          getRulesFromHostname: first,
          getRulesFromDOM: !first,
          callerContext: { frameId: e.frameId, processId: e.processId, lifecycle: msg?.lifecycle }
        })
        if (active !== false && styles.length > 0) void e.sender.insertCSS(styles, { cssOrigin: 'user' }).catch(() => {})
      })
      ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', () => this.blocker?.config.enableMutationObserver ?? false)
      ipcMain.on('adblock:scriptlets', (e, url: string) => {
        try {
          e.returnValue = this.scriptlets(String(url ?? ''))
        } catch {
          e.returnValue = ''
        }
      })
    }
    const require = createRequire(import.meta.url)
    ses.registerPreloadScript({ type: 'frame', filePath: require.resolve('@ghostery/adblocker-electron-preload') })
    ses.registerPreloadScript({ type: 'frame', filePath: adblockPreloadPath() })
  }
}

// ---------- Site reputation ----------

/** Well-known sites: trusted outright, and the names look-alike domains imitate. */
const POPULAR = (
  'google.com youtube.com facebook.com instagram.com whatsapp.com x.com twitter.com wikipedia.org amazon.com apple.com microsoft.com live.com ' +
  'outlook.com office.com linkedin.com netflix.com reddit.com yahoo.com bing.com github.com paypal.com ebay.com walmart.com target.com ' +
  'chase.com bankofamerica.com wellsfargo.com citi.com capitalone.com americanexpress.com discord.com twitch.tv tiktok.com spotify.com ' +
  'zoom.us dropbox.com adobe.com salesforce.com stackoverflow.com openai.com anthropic.com claude.ai cloudflare.com icloud.com ' +
  'steampowered.com epicgames.com roblox.com nytimes.com bbc.com bbc.co.uk cnn.com espn.com weather.com imdb.com quora.com pinterest.com ' +
  'booking.com airbnb.com expedia.com uber.com doordash.com shopify.com etsy.com bestbuy.com costco.com homedepot.com coinbase.com ' +
  'binance.com robinhood.com venmo.com stripe.com notion.so slack.com figma.com canva.com duolingo.com khanacademy.org coursera.org'
).split(' ')
const SUSPICIOUS_TLD = new Set(['zip', 'mov', 'xyz', 'top', 'click', 'country', 'gq', 'tk', 'ml', 'cf', 'ga', 'work', 'rest', 'support', 'icu', 'cam', 'monster', 'quest', 'sbs'])
const LURES = /(login|signin|verify|account|secure|update|wallet|support|billing|recover|unlock|gift|prize|free-?money)/

const registrable = (host: string): string => {
  const parts = host.split('.')
  const two = parts.slice(-2).join('.')
  return /^(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(two) ? parts.slice(-3).join('.') : two
}

function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 9
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return d[a.length][b.length]
}

/**
 * How trustworthy a site looks, checked automatically and cheaply on this computer:
 * a known-phishing feed (OpenPhish), look-alike domains, punycode tricks, raw IP addresses,
 * risky domain endings, https, the domain's age (public RDAP records, cached), and how often
 * the user visits it. Claude can be asked for a deeper look; this runs without it.
 */
export class Reputation {
  private phish = new Set<string>()
  private ages = new Map<string, number | null>()
  private allowed = new Set<string>()

  constructor(private visits: (host: string) => number) {
    void this.refreshFeed()
    setInterval(() => void this.refreshFeed(), 6 * 3600_000).unref()
  }

  private async refreshFeed(): Promise<void> {
    try {
      const text = await (await fetch('https://openphish.com/feed.txt')).text()
      const next = new Set<string>()
      for (const line of text.split('\n')) {
        try {
          next.add(new URL(line.trim()).hostname.replace(/^www\./, ''))
        } catch {
          /* not a URL */
        }
      }
      if (next.size) this.phish = next
    } catch {
      /* offline: keep the last list */
    }
  }

  /** The user chose to open a flagged site anyway. */
  allow(host: string): void {
    this.allowed.add(host)
  }

  /** The fast check used before a page loads: only strong signals block. */
  isDangerous(url: string): boolean {
    try {
      const u = new URL(url)
      const host = u.hostname.replace(/^www\./, '')
      if (this.allowed.has(host) || !/^https?:$/.test(u.protocol)) return false
      // Only strong signals block a page: a phishing listing, or a famous name used as someone else's subdomain.
      return this.phish.has(host) || this.lookalike(host)?.strong === true
    } catch {
      return false
    }
  }

  private lookalike(host: string): { site: string; strong: boolean } | null {
    const reg = registrable(host)
    if (POPULAR.includes(reg)) return null
    const name = reg.split('.')[0]
    for (const p of POPULAR) {
      // paypal.com.secure-login.io: a famous name used as a subdomain of someone else's site
      if (host.startsWith(`${p}.`) || host.includes(`.${p}.`)) return { site: p, strong: true }
    }
    for (const p of POPULAR) {
      const pn = p.split('.')[0]
      if (pn.length >= 6 && name !== pn && distance(name, pn) <= 1) return { site: p, strong: false }
    }
    return null
  }

  private async age(reg: string): Promise<number | null> {
    if (this.ages.has(reg)) return this.ages.get(reg) ?? null
    try {
      const res = await fetch(`https://rdap.org/domain/${reg}`, { signal: AbortSignal.timeout(4000) })
      const data = (await res.json()) as { events?: { eventAction: string; eventDate: string }[] }
      const reg_ = data.events?.find((e) => e.eventAction === 'registration')?.eventDate
      const days = reg_ ? Math.floor((Date.now() - Date.parse(reg_)) / 86400_000) : null
      this.ages.set(reg, days)
      return days
    } catch {
      this.ages.set(reg, null)
      return null
    }
  }

  async check(url: string): Promise<SiteReport | null> {
    let u: URL
    try {
      u = new URL(url)
    } catch {
      return null
    }
    if (!/^https?:$/.test(u.protocol)) return null
    const host = u.hostname.replace(/^www\./, '')
    const reg = registrable(host)
    const signals: SiteReport['signals'] = []
    let score = 60
    const add = (good: boolean, text: string, points: number): void => {
      signals.push({ good, text })
      score += points
    }
    if (this.phish.has(host)) add(false, 'Listed as a phishing site by OpenPhish', -80)
    const like = this.lookalike(host)
    if (like) add(false, like.strong ? `Pretends to be ${like.site}` : `The name is one letter off from ${like.site}`, like.strong ? -60 : -30)
    if (POPULAR.includes(reg)) add(true, 'A widely used, well-known site', 30)
    if (u.protocol === 'https:') add(true, 'Encrypted connection (https)', 5)
    else add(false, 'Not encrypted (http): others on the network can see and change the page', -15)
    if (/^\d+(\.\d+){3}$/.test(host)) add(false, 'Uses a bare IP address instead of a name', -20)
    if (host.split('.').some((p) => p.startsWith('xn--'))) add(false, 'Uses look-alike characters in the name (punycode)', -25)
    if (SUSPICIOUS_TLD.has(reg.split('.').pop() ?? '')) add(false, `Ends in .${reg.split('.').pop()}, a domain ending often used for scams`, -15)
    if (LURES.test(host) && !POPULAR.includes(reg)) add(false, 'The address uses words common in scams (login, verify, wallet…)', -10)
    if ((host.match(/-/g) ?? []).length >= 3 || host.split('.').length >= 5) add(false, 'An unusually long or complicated address', -8)
    const visits = this.visits(host)
    if (visits >= 5) add(true, `You've visited it ${visits} times`, 10)
    const days = await this.age(reg)
    if (days !== null) {
      if (days < 30) add(false, `The domain was registered ${days} day${days === 1 ? '' : 's'} ago`, -25)
      else if (days > 365 * 3) add(true, `The domain has existed for ${Math.floor(days / 365)} years`, 10)
    }
    score = Math.max(0, Math.min(100, score))
    const verdict: SiteReport['verdict'] = score >= 80 ? 'trusted' : score >= 50 ? 'ok' : score >= 25 ? 'caution' : 'danger'
    return { host, score, verdict, signals, ageDays: days ?? undefined }
  }
}
