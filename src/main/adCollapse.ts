import { webContents } from 'electron'

/** Common ad slots that stay as empty boxes once their ads are blocked. */
export const AD_SLOT_CSS = `
ins.adsbygoogle, .adsbygoogle, [id^="google_ads_iframe"], [id^="div-gpt-ad"], [id^="gpt-ad"], [data-google-query-id],
[data-ad-slot], [data-ad-unit], [data-adunit], [data-ad-placeholder], .ad-slot, .ad-unit, .ad-container, .ad-wrapper, .ad-banner,
.advertisement, .sponsored-ad, .GoogleActiveViewElement, iframe[src*="doubleclick.net"], iframe[src*="googlesyndication"],
iframe[src*="amazon-adsystem"], iframe[id^="google_ads"], div[id^="taboola-"], div[id^="outbrain_"], .OUTBRAIN, .trc_related_container
{ display: none !important; }`

const WORLD = 1005

/** Hide the element that loaded a blocked URL, then any ad-sized wrappers it leaves empty. */
const collapse = (url: string): string => `(() => {
  const url = ${JSON.stringify(url)};
  const hits = [...document.querySelectorAll('iframe, img, embed, object')].filter((el) => (el.src || el.data || '') === url);
  for (let el of hits) {
    el.style.setProperty('display', 'none', 'important');
    // Walk up while the wrapper now shows nothing else (an ad container keeping its reserved size).
    for (let i = 0; i < 4 && el.parentElement && el.parentElement !== document.body; i++) {
      const p = el.parentElement;
      if ((p.innerText || '').trim().length > 0 || p.querySelector('img:not([style*="none"]), video, canvas')) break;
      p.style.setProperty('display', 'none', 'important');
      el = p;
    }
  }
  return hits.length;
})()`

/** Batch blocked URLs per page and collapse them shortly after (pages add ad frames in bursts). */
export class AdCollapser {
  private pending = new Map<number, Set<string>>()
  private timers = new Map<number, NodeJS.Timeout>()

  add(wcId: number, url: string): void {
    const set = this.pending.get(wcId) ?? new Set<string>()
    set.add(url)
    this.pending.set(wcId, set)
    if (this.timers.has(wcId)) return
    this.timers.set(
      wcId,
      setTimeout(() => {
        this.timers.delete(wcId)
        const urls = [...(this.pending.get(wcId) ?? [])]
        this.pending.delete(wcId)
        const wc = webContents.fromId(wcId)
        if (!wc || wc.isDestroyed()) return
        for (const u of urls) void wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: collapse(u) }]).catch(() => {})
      }, 400)
    )
  }
}
