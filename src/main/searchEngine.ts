import { BrowserWindow, ipcMain, session } from 'electron'
import { EventEmitter } from 'node:events'
import type { Product, SearchKind, SearchResults, WebResult } from '@shared/types'
import { AGENT_PARTITION } from './agentBrowser'
import { searchPreloadPath } from './paths'

const WORLD_ID = 1002
const CACHE_MS = 10 * 60_000
/** How long to keep watching a results page for Google's AI Overview after the results are back. */
const OVERVIEW_WAIT_MS = 9000

const UDM: Record<SearchKind, string> = { all: '', images: '&udm=2', videos: '&udm=7', shorts: '&udm=39', shopping: '&udm=28' }

/**
 * Shared page helpers. Google wraps many result links in its own redirects (`/url?q=…`, or opaque
 * `/goto?url=…`). `resolve` unwraps what it can and keeps the redirect otherwise: following it lands
 * on the right page. The site name comes from the result's own text (its `cite`).
 */
const COMMON = `
  const clean = (s) => (s || '').replace(/\\s+/g, ' ').trim();
  // Only Google's own search pages and asset hosts are "Google": drive.google.com, support.google.com and friends are real results.
  const isGoogle = (h) => /^(www\\.)?google\\.[a-z.]+$|gstatic|googleusercontent/.test(h);
  const resolve = (a) => {
    const raw = a && a.getAttribute('href'); if (!raw || raw.startsWith('#') || raw.startsWith('javascript')) return null;
    let u; try { u = new URL(raw, location.origin) } catch { return null }
    if (!/^https?:$/.test(u.protocol)) return null;
    if (!isGoogle(u.hostname)) return u.href;
    const inner = u.searchParams.get('q') || u.searchParams.get('url') || u.searchParams.get('imgrefurl') || u.searchParams.get('adurl');
    if (inner && /^https?:/.test(inner)) return inner;
    if (u.pathname === '/goto' || u.pathname === '/url' || u.pathname === '/aclk') return u.href;
    return null;
  };
  const hostOf = (href) => { try { const h = new URL(href).hostname; return isGoogle(h) ? '' : h.replace(/^www\\./, '') } catch { return '' } };
  const citeOf = (box) => { const c = box && box.querySelector('cite'); const t = c ? clean(c.innerText) : ''; return /^(https?:\\/\\/)?([\\w-]+\\.)+[a-z]{2,}/i.test(t) ? t : '' };
  const siteFrom = (href, box, text) => hostOf(href) || (citeOf(box).split(' › ')[0] || '').replace(/^https?:\\/\\//, '').replace(/^www\\./, '') ||
    (clean(text).match(/\\b(YouTube|TikTok|Instagram|Facebook|Vimeo|Dailymotion|Reddit)\\b/) || [])[1] || '';
  /** The smallest block around an element that holds only one result (one heading, or one image). */
  const tileOf = (el, marker, max = 1) => { let box = el; while (box.parentElement && box.parentElement !== root && box.parentElement.querySelectorAll(marker).length <= max) box = box.parentElement; return box };
  const root = document.querySelector('#rso') || document.querySelector('#search') || document.body;
  const bigImg = (box) => { let best = null, area = 0; for (const im of box.querySelectorAll('img')) { const a = (im.width || 0) * (im.height || 0); const src = im.currentSrc || im.src; if (src && !src.startsWith('data:image/gif') && !/\\.svg($|\\?)|productlogos|\\/branding\\/|\\/favicon/.test(src) && a > area) { best = src; area = a } } return area >= 2500 ? best : null };
  const linkResults = () => {
    const out = []; const seen = new Set();
    for (const h of root.querySelectorAll('a h3, a [role=heading]')) {
      const a = h.closest('a'); const url = resolve(a); if (!url || seen.has(url)) continue;
      const title = clean(h.innerText); if (!title) continue;
      seen.add(url);
      const box = tileOf(a, 'h3, [role=heading]');
      const snipEl = box.querySelector('[data-sncf], .VwiC3b, [style*="line-clamp"]');
      let snippet = clean(snipEl && snipEl.innerText);
      if (!snippet) {
        const lines = (box.innerText || '').split('\\n').map(clean).filter((l) => l.length > 40 && l !== title && !/ › /.test(l));
        snippet = lines.sort((x, y) => y.length - x.length)[0] || '';
      }
      const display = citeOf(box);
      out.push({ title, url, site: siteFrom(url, box, display || box.innerText), display, snippet: snippet.slice(0, 320), box });
      if (out.length >= 20) break;
    }
    return out;
  };
`

/**
 * Reads Google's AI Overview as Markdown by walking its DOM (not innerText):
 * - Google's highlighted sentence (a <mark>, read out as "[Highlight start]…[Highlight end]") becomes **bold**.
 * - Citation chips after a sentence ("NASA (.gov) +2", buttons) become [^n] markers into `sources`.
 * - The source cards and video tiles below the answer, feedback buttons, scripts and "AI Mode
 *   replied:" are left out. The renderer turns [^n] into small clickable pills.
 * Google hides parts of the overview behind "Show more" (aria-hidden, collapsed), so visibility
 * isn't used to filter.
 */
const OVERVIEW = String.raw`(() => { ${COMMON}
  const heads = [...document.querySelectorAll('h1, h2, [role=heading], strong, div, span')].filter((e) => clean(e.textContent) === 'AI Overview' && !e.closest('a'));
  const head = heads[0];
  if (!head) return null;
  let ovRoot = head;
  for (let k = 0; k < 12 && ovRoot.parentElement; k++) { ovRoot = ovRoot.parentElement; if (clean(ovRoot.innerText || ovRoot.textContent).length > 300) break; }

  // Sources: every outgoing link (Google's /goto redirects included), titled by its label.
  const sources = [];
  const byUrl = new Map();
  const cardTitles = [];
  const siteName = (s) => clean(s).replace(/^\d{1,2}:\d{2}(:\d{2})?$/, '').replace(/[,;:]+$/, '').replace(/\s*\(\+?\d+\).*$/, '').replace(/\s*\+\s?\d+$/, '').replace(/\s*-\s*Related.*$/i, '').replace(/\s*\(\.\w+\)$/, '').trim();
  const addSource = (url, title, site) => {
    if (!url) return 0;
    if (/^\d{1,2}:\d{2}/.test(title || '')) title = '';
    const key = url.replace(/#.*$/, '');
    if (byUrl.has(key)) { const i = byUrl.get(key); if (site && !sources[i - 1].site) sources[i - 1].site = site; return i; }
    sources.push({ title: (title || site || hostOf(url) || '').slice(0, 120), url, site: site || undefined });
    byUrl.set(key, sources.length);
    return sources.length;
  };
  for (const a of ovRoot.querySelectorAll('a[href]')) {
    const u = resolve(a);
    // Google's own /goto and /url redirects lead to the source; hostOf() leaves them out, so look for them too.
    if (!u || (!hostOf(u) && !/\/(goto|url)\?/.test(u))) continue;
    // Google's own help, privacy and terms pages aren't sources.
    if (/^https?:\/\/([\w-]+\.)*google\.[a-z.]+\//.test(u) && !/\/(goto|url)\?/.test(u)) continue;
    const t = clean(a.textContent);
    const aria = clean(a.getAttribute('aria-label'));
    if (t && t.length <= 60) addSource(u, aria || t, siteName(t));
    else if (aria) { addSource(u, aria); if (!t && aria.length > 30) cardTitles.push(aria.toLowerCase().slice(0, 28)); }
  }
  const words = (s) => s.toLowerCase().split(/[\s·|,:()]+/).filter((w) => w.length >= 4 && !/^(https?|www|com|org|gov|related|results?|news)$/.test(w));
  const findSource = (label) => {
    const site = siteName(label);
    const want = words(site);
    if (!want.length) return 0;
    let best = 0; let score = 0;
    sources.forEach((s, i) => {
      const hay = (s.site + ' ' + s.title).toLowerCase();
      const n = want.filter((w) => hay.includes(w)).length;
      if (n > score) { score = n; best = i + 1; }
    });
    if (best && score >= Math.min(2, want.length)) { if (!sources[best - 1].site) sources[best - 1].site = site; return best; }
    return 0;
  };

  const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|SVG|IMG|G-IMG|VIDEO|IFRAME|TEXTAREA|INPUT|FORM|TEMPLATE)$/;
  const BLOCK = /^(P|DIV|SECTION|UL|OL|TABLE|TR|H[1-6]|BLOCKQUOTE)$/;
  const out = [];
  let boldDepth = 0;
  const walk = (n) => {
    if (n.nodeType === 3) { out.push(n.nodeValue.replace(/\[\s*Highlight (start|end)\s*\]/gi, '').replace(/\s+/g, ' ')); return; }
    if (n.nodeType !== 1) return;
    const el = n; const tag = el.tagName;
    if (SKIP.test(tag)) return;
    const role = el.getAttribute('role');
    const text = clean(el.textContent);
    const isLink = tag === 'A' || role === 'link';
    const isButton = tag === 'BUTTON' || role === 'button';
    if (isLink && text.length > 60) return;
    if (isButton) {
      const label = clean(el.getAttribute('aria-label')) || text;
      // Citation chips are real buttons labelled "Site (+2) - Related results" (or just the site).
      const chip = tag === 'BUTTON' && (/Related results$/i.test(label) || !!el.querySelector('img'));
      if (chip) {
        const name = label.replace(/\s*-\s*Related results$/i, '');
        // The chip's own link sits right beside it; use that before matching names.
        let near = null;
        for (let p = el.parentElement, k = 0; p && k < 3 && !near; p = p.parentElement, k++) near = p.querySelector('a[href*="/goto?"], a[href*="/url?"]');
        const nu = near ? resolve(near) : '';
        const i = /^Related results$/i.test(label) ? 0 : nu ? addSource(nu, clean(near.getAttribute('aria-label')) || siteName(name), siteName(name)) : findSource(name);
        if (i) out.push(' [^' + i + '] ');
        return;
      }
      // Names Google makes clickable ("Rick Grimes", "The Walking Dead") are part of the sentence.
      if (tag !== 'BUTTON' && text && text.length <= 80) {
        for (const c of el.childNodes) walk(c);
        return;
      }
      return;
    }
    if (isLink && text) {
      // An inline source link ("…commenters on Quora…") stays a link in the sentence.
      const u = resolve(el);
      out.push(u ? '[' + text.replace(/[\[\]]/g, '') + '](' + u + ')' : text);
      return;
    }
    if (tag === 'BR') { out.push('\n'); return; }
    if (tag === 'LI') out.push('\n- ');
    else if (/^H[1-6]$/.test(tag)) out.push('\n\n### ');
    else if (BLOCK.test(tag)) out.push('\n');
    const bold = /^(B|STRONG|MARK)$/.test(tag) && boldDepth === 0;
    const start = out.length;
    if (bold) boldDepth++;
    for (const c of el.childNodes) walk(c);
    if (bold) {
      boldDepth--;
      // Spaces at the edges go outside the ** so the words around it keep theirs ("called **Rayleigh scattering**.").
      const inner = out.splice(start).join('');
      const t = inner.trim();
      out.push(t ? (/^\s/.test(inner) ? ' ' : '') + '**' + t + '**' + (/\s$/.test(inner) ? ' ' : '') : inner);
    }
    if (BLOCK.test(tag) || /^H[1-6]$/.test(tag)) out.push('\n');
  };
  for (const c of ovRoot.childNodes) walk(c);

  let md = out.join('')
    .replace(/\[\s*Highlight (start|end)\s*\]/gi, '')
    .replace(/\*\*([ \t]*)\*\*/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n+(?=[.,;:!?])/g, '');
  // Google's own sign-offs and its "If you'd like, I can…" offers belong to its chat, not to Prism's answer.
  const STOP = /^(This response was summarized with AI|AI responses may include mistakes|AI-generated answer|Dive deeper in AI Mode|Thank you|Good response|Bad response|Copied to clipboard|Show more AI Overviews|If you'?d like,? I can|Would you like me to|Want me to|\[Learn more\])/i;
  const JUNK = /^(AI Overview|AI Mode( replied:?| reply for .*)?|Listen|Show (more|less|all)|Copy|Share|Feedback|Generating|Saved time|Clear|Helpful|Comprehensive|Other|Incorrect|Inappropriate|Not working|Unhelpful|Submit|More|About this response|View related links|Thanks for letting us know.*|·|\+\s?\d+)$/i;
  const lines = [];
  for (const raw of md.split('\n')) {
    let l = raw.trim();
    if (!l) { lines.push(''); continue; }
    const plain = l.replace(/^[-#*\s]+/, '').toLowerCase();
    // The answer ends where the source cards start: a card title, or a site label like "NASA (.gov)" or "Reddit·r/…".
    if (STOP.test(plain) || cardTitles.some((t) => plain.startsWith(t)) || /^[^.!?]{2,90}\(\.[a-z]{2,4}\)$/i.test(plain) || /^[^.!?\s][^.!?]{0,40}·\S/.test(plain)) break;
    if (/^try\{|window\.\w+=|google\.\w+\(|^\(function\(/.test(l)) continue;
    l = l.replace(/^AI Mode replied:\s*/i, '');
    if (JUNK.test(l.replace(/^[-#*\s]+/, '').replace(/\*+$/, ''))) continue;
    // A short line with no sentence punctuation before a list is a subheading ("During an Emergency").
    if (/^[A-Z][^.!?:\[\]*]{2,60}$/.test(l)) l = '**' + l + '**';
    l = l.replace(/(\[\^\d+\])\s*([.,;:!?])/g, '$2 $1').replace(/\s+([.,;:!?])/g, '$1').replace(/(\[\^(\d+)\])(\s*\[\^\2\])+/g, '$1').replace(/\s{2,}/g, ' ');
    lines.push(l);
  }
  // Google's follow-up questions ("Which version do you mean?" and its answer chips) end the answer.
  const ASKS = /^#{0,3}\s*\**[^*]{3,90}\?\**$/;
  for (let i = 0; i < lines.length; i++) {
    if (!ASKS.test(lines[i])) continue;
    const rest = lines.slice(i + 1).filter(Boolean);
    if (rest.length && rest.every((x) => ASKS.test(x) || /^(- )?\*\*[^*]{1,60}\*\*$/.test(x))) { lines.length = i; break; }
  }
  md = lines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^(- )+/gm, '- ').replace(/^-\s*$/gm, '').trim();
  // A citation that landed at the start of a line belongs to the sentence before it.
  md = md.replace(/\n+((?:\s*\[\^\d+\])+)/g, (m, c) => ' ' + c.trim());
  // Google adds its copy and feedback buttons once the answer has finished streaming.
  const done = !!ovRoot.querySelector('button[aria-label="Copy text"], [aria-label="Good response"], [aria-label="Positive feedback"], [aria-label*="Thumbs up"]');
  return md.length > 60 ? { text: md.slice(0, 6000), sources: sources.slice(0, 15), cited: true, done } : null;
})()`

const SCRIPTS: Record<SearchKind, string> = {
  all: `(() => { ${COMMON}
    const web = linkResults().map(({ box, ...r }) => r);
    const related = [...new Set([...document.querySelectorAll('#botstuff a[href*="/search"], #bres a[href*="/search"]')].map((a) => clean(a.innerText)).filter((t) => t.length > 2 && t.length < 70))].slice(0, 8);
    return { web, related };
  })()`,
  images: `(() => { ${COMMON}
    const images = []; const seen = new Set();
    for (const img of root.querySelectorAll('img')) {
      const src = img.currentSrc || img.src; if (!src || src.startsWith('data:image/gif') || seen.has(src)) continue;
      if ((img.width || 0) < 70 || (img.height || 0) < 50) continue;
      seen.add(src);
      const box = tileOf(img, 'img', 3);
      const lpage = box.querySelector('[data-lpage]');
      const link = (lpage && lpage.dataset.lpage) || [...box.querySelectorAll('a[href]')].map(resolve).find(Boolean) || resolve(img.closest('a')) || '';
      const lines = (box.innerText || '').split('\\n').map(clean).filter(Boolean);
      const title = clean(img.alt) || lines[0] || '';
      const site = hostOf(link) || (lines.length > 1 ? lines[lines.length - 1] : '').slice(0, 40);
      images.push({ src, title: title.slice(0, 100), url: link, site });
      if (images.length >= 200) break;
    }
    return { images };
  })()`,
  videos: `(() => { ${COMMON}
    const videos = linkResults().map(({ box, ...r }) => {
      const text = clean(box.innerText);
      const dur = (text.match(/\\b\\d{1,2}:\\d{2}(:\\d{2})?\\b/) || [])[0];
      const meta = (box.innerText || '').split('\\n').map(clean).find((l) => / · /.test(l) && l.length < 120) || '';
      return { title: r.title, url: r.url, site: r.site || (meta.split(' · ')[0] || ''), thumb: bigImg(box), duration: dur, meta };
    });
    return { videos };
  })()`,
  shorts: `(() => { ${COMMON}
    // Each short shows up as a thumbnail link and a caption link to the same address: merge them.
    const byUrl = new Map();
    for (const a of root.querySelectorAll('a[href]')) {
      const url = resolve(a); if (!url) continue;
      const box = tileOf(a, 'img', 1);
      const e = byUrl.get(url) || { url, title: '', thumb: null, duration: '', meta: '', platform: '' };
      e.platform = e.platform || (clean((a.getAttribute('aria-label') || '') + ' ' + a.innerText).match(/\\b(YouTube|TikTok|Instagram|Facebook)\\b/) || [])[1] || '';
      const label = clean(a.getAttribute('aria-label')).replace(/\\s+by\\s+.+?\\s+on\\s+\\w+\\..*$/, '').replace(/\\s*Play on \\w+\\..*$/, '');
      const text = clean(a.innerText);
      const caption = (/ · |·/.test(text) ? text : label || text).replace(/^\\d{1,2}:\\d{2}\\s*/, '').replace(/\\s+\\d{1,2}:\\d{2}$/, '');
      if (!e.title && caption.length > 6 && !/^\\d{1,2}:\\d{2}$/.test(caption)) {
        const parts = caption.split(/\\s·\\s|·/);
        e.title = parts[0].replace(/\\s*(YouTube|TikTok|Instagram|Facebook)$/, '').trim().slice(0, 120);
        e.meta = parts.slice(1).join(' · ').trim();
      }
      e.thumb = e.thumb || bigImg(a) || bigImg(box);
      e.duration = e.duration || (clean(box.innerText).match(/\\b\\d{1,2}:\\d{2}\\b/) || [])[0] || '';
      byUrl.set(url, e);
    }
    const videos = [...byUrl.values()].filter((v) => v.title && v.thumb).slice(0, 40)
      .map(({ platform, ...v }) => ({ ...v, site: platform || siteFrom(v.url, null, v.meta) || (v.meta.split(' · ')[0] || '') }));
    return { videos };
  })()`,
  shopping: `(() => { ${COMMON}
    const price = /(?:[$€£₹¥]|US\\$|CA\\$|A\\$)\\s?\\d[\\d,]*(?:\\.\\d{2})?/;
    const products = []; const seen = new Set();
    for (const img of root.querySelectorAll('img')) {
      if ((img.width || 0) < 60) continue;
      let box = img.parentElement, text = '';
      for (let k = 0; k < 8 && box; k++) { text = box.innerText || ''; if (price.test(text)) break; box = box.parentElement; }
      if (!box || !price.test(text) || text.length > 600) continue;
      const lines = text.split('\\n').map(clean).filter(Boolean);
      const p = lines.find((l) => price.test(l));
      const title = lines.filter((l) => !price.test(l) && !/^(\\d(\\.\\d)?|\\(\\d[\\d.,kK]*\\)|Free delivery|Sale|Compare prices.*|In store|Nearby|Get it.*|Free.*returns?|\\d+% off)$/i.test(l)).sort((a, b) => b.length - a.length)[0];
      if (!title || seen.has(title)) continue;
      seen.add(title);
      const pIdx = lines.indexOf(p);
      const store = lines.slice(pIdx + 1).find((l) => !price.test(l) && l.length < 40 && l !== title && !/^\\d/.test(l)) || '';
      const rating = (text.match(/\\b([1-5]\\.\\d)\\b/) || [])[1];
      const reviews = (text.match(/\\((\\d[\\d.,]*[kK]?)\\)/) || [])[1];
      const link = [...box.querySelectorAll('a[href]')].map(resolve).find(Boolean) || '';
      products.push({ title: title.slice(0, 140), price: (p.match(price) || [''])[0], store, rating: rating ? Number(rating) : undefined, reviews, image: img.currentSrc || img.src, url: link });
      if (products.length >= 150) break;
    }
    return { products };
  })()`
}

/** What each kind waits for before it reads the page: the earliest sign its results have rendered. */
const READY: Record<SearchKind, string> = {
  all: `!!document.querySelector('#rso a h3, #rso [role=heading]') || !!document.querySelector('#botstuff')`,
  images: `[...document.querySelectorAll('#rso img, #search img')].filter((i) => i.width > 70).length >= 8`,
  videos: `!!document.querySelector('#rso a h3, #rso [role=heading]')`,
  shorts: `[...document.querySelectorAll('#rso a[href] img, #search a[href] img')].filter((i) => i.width > 60).length >= 4`,
  shopping: `/[$€£₹¥]\\s?\\d/.test((document.querySelector('#rso') || document.querySelector('#search') || document.body).innerText)`
}

const EXPAND_OVERVIEW = `(() => {
  const btn = [...document.querySelectorAll('[role=button], button, div[aria-expanded="false"]')].find((b) => /^Show more$/i.test((b.innerText || '').trim()));
  if (btn) { btn.click(); return true } return false;
})()`

/** Who a search is for: the user's results page (their profile) or Claude's search tool (its profile). */
export type SearchFor = 'user' | 'agent'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * Prism Search: Google's results, read from a hidden page and shown in Prism's own results page.
 * Google stays the engine: results, AI Overview and rankings are its.
 *
 * Speed: a warm hidden window is kept ready, pages are read as soon as their results render
 * (not when every image has loaded), fonts and media are skipped, and the AI Overview, which
 * Google streams in, arrives afterwards as an 'overview' event.
 */
const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'in', 'on', 'for', 'and', 'or', 'is', 'how', 'what', 'my', 'with', 'at', 'by', 'do', 'i'])

/**
 * Relevance on top of Google's order: results that contain every word you typed (in the title,
 * address or snippet) come first, and a site whose address matches the query ("google drive" →
 * drive.google.com) goes to the very top. Within each tier Google's order is kept.
 */
export function rank(data: SearchResults): SearchResults {
  if (!data.web?.length) return data
  const words = data.query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !STOP.has(w))
  if (!words.length) return data
  const scored = data.web.map((r, i) => {
    const title = r.title.toLowerCase()
    const addr = `${r.site} ${r.url}`.toLowerCase()
    const body = `${title} ${addr} ${(r.snippet ?? '').toLowerCase()}`
    const coverage = words.filter((w) => body.includes(w)).length / words.length
    const inTitle = words.filter((w) => title.includes(w)).length / words.length
    const host = (() => {
      try {
        return new URL(r.url).hostname.replace(/^www\./, '')
      } catch {
        return r.site
      }
    })()
    const navigational = words.every((w) => host.includes(w)) || host.replace(/\.[a-z]+$/, '').replace(/[.-]/g, '') === words.join('')
    const tier = navigational ? 3 : coverage === 1 ? 2 + inTitle * 0.5 : coverage
    return { r, i, tier }
  })
  scored.sort((a, b) => b.tier - a.tier || a.i - b.i)
  return { ...data, web: scored.map((x) => x.r) }
}

export class PrismSearch extends EventEmitter {
  private cache = new Map<string, { at: number; data: SearchResults }>()
  private products = new Map<string, Product>()
  private inflight = new Map<string, Promise<SearchResults>>()
  private idle: { win: BrowserWindow; part: string }[] = []
  /** Hidden search windows, and the kind of results each is loading. */
  private searchWindows = new Map<number, SearchKind>()

  /**
   * The user's own searches run in their own browser profile (`userPartition`), like typing into
   * google.com: Google's cookies and any robot check the user passes apply to Prism Search too.
   * Claude's searches run in its private profile and never borrow the user's.
   */
  constructor(
    private favored: () => string[],
    private userPartition: string
  ) {
    super()
    // The search preload asks what to read, then sends the results the moment the HTML is parsed.
    ipcMain.on('search:reader', (e) => {
      const kind = this.searchWindows.get(e.sender.id)
      e.returnValue = kind === 'all' || kind === 'videos' ? SCRIPTS[kind] : null
    })
    ipcMain.on('search:early', (e, _url: string, result: Partial<SearchResults> | null) => {
      this.early.get(e.sender.id)?.(result)
    })
    this.trim(AGENT_PARTITION)
    this.warm()
    setTimeout(() => this.release(this.make(userPartition), userPartition), 1500)
  }

  /** Waiting for a hidden window's early read, by web contents id. */
  private early = new Map<number, (r: Partial<SearchResults> | null) => void>()

  private partFor(forWhom: SearchFor): string {
    return forWhom === 'agent' ? AGENT_PARTITION : this.userPartition
  }

  /**
   * Search pages don't need fonts, video or tracking pings, and the All tab doesn't need images:
   * skipping them is most of what makes a search fast. Only Prism's hidden search windows are affected.
   */
  trim(part: string): void {
    session.fromPartition(part).webRequest.onBeforeRequest((details, cb) => cb({ cancel: this.skips(details) }))
  }

  /** True for requests from a hidden search window that the results don't need. */
  skips(details: Electron.OnBeforeRequestListenerDetails): boolean {
    const kind = details.webContentsId !== undefined ? this.searchWindows.get(details.webContentsId) : undefined
    return kind !== undefined && (['font', 'media', 'ping', 'cspReport'].includes(details.resourceType) || (kind === 'all' && details.resourceType === 'image'))
  }

  /** Open connections to Google ahead of time, so the next search skips DNS and TLS setup. */
  warm(): void {
    for (const part of [this.userPartition, AGENT_PARTITION]) {
      session.fromPartition(part).preconnect({ url: 'https://www.google.com', numSockets: 2 })
    }
  }

  /** Forget cached results, e.g. after the user connects or disconnects their Google account. */
  reset(): void {
    this.cache.clear()
    for (const { win } of this.idle) if (!win.isDestroyed()) win.destroy()
    this.idle = []
  }

  /** Drop the cached (blocked) results for a search, so it loads fresh after the user's check. */
  forget(prismUrl: string): void {
    const m = /[?&]q=([^&]*)/.exec(prismUrl)
    const q = m ? decodeURIComponent(m[1]) : ''
    for (const key of [...this.cache.keys()]) if (key.endsWith(`:${q}`)) this.cache.delete(key)
  }

  product(id: string): Product | undefined {
    return this.products.get(id)
  }

  /** `page` 0 is the first page; later pages are Google's next pages (or, for images and products, more of the same page). */
  async search(query: string, kind: SearchKind, page = 0, forWhom: SearchFor = 'user'): Promise<SearchResults> {
    const key = `${forWhom}:${kind}:${page}:${query}`
    const hit = this.cache.get(key)
    if (hit && Date.now() - hit.at < CACHE_MS) return this.personalize(rank(hit.data))
    // A prefetch (hovering a tab, pressing Enter) and the page asking for the same results share one load.
    let pending = this.inflight.get(key)
    if (!pending) {
      pending = this.fetch(query, kind, page, forWhom).then((data) => {
        if (!data.error) this.cache.set(key, { at: Date.now(), data })
        return data
      })
      this.inflight.set(key, pending)
      void pending.finally(() => this.inflight.delete(key))
    }
    return this.personalize(rank(await pending))
  }

  /** The AI Overview for a query, if Google gave one (waits for it when it's still streaming in). */
  overviewFor(query: string): SearchResults['overview'] | undefined {
    return this.cache.get(`user:all:0:${query}`)?.data.overview
  }

  private personalize(data: SearchResults): SearchResults {
    const favored = this.favored()
    if (!data.web || !favored.length) return data
    // Move results from sites the user visits often up by at most three places.
    const web = data.web.map((r, i) => ({ ...r, favored: favored.includes(r.site), rank: i }))
    for (const r of web) if (r.favored) r.rank -= 3.5
    web.sort((a, b) => a.rank - b.rank)
    return { ...data, web: web.map(({ rank: _r, ...r }) => r), personalized: web.some((r) => r.favored) }
  }

  private make(part: string): BrowserWindow {
    const win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 1000,
      webPreferences: { partition: part, offscreen: true, sandbox: true, contextIsolation: true, backgroundThrottling: false, preload: searchPreloadPath() }
    })
    win.webContents.setFrameRate(10)
    win.webContents.setAudioMuted(true)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    const id = win.webContents.id
    this.searchWindows.set(id, 'images')
    win.on('closed', () => this.searchWindows.delete(id))
    return win
  }

  private take(kind: SearchKind, part: string): BrowserWindow {
    this.idle = this.idle.filter((x) => !x.win.isDestroyed())
    const i = this.idle.findIndex((x) => x.part === part)
    const win = i >= 0 ? this.idle.splice(i, 1)[0].win : this.make(part)
    this.searchWindows.set(win.webContents.id, kind)
    return win
  }

  /** Back to the pool for the next search (two warm windows at most). */
  private release(win: BrowserWindow, part: string): void {
    if (win.isDestroyed()) return
    if (this.idle.length >= 3) {
      win.destroy()
      return
    }
    void win.webContents.loadURL('about:blank').catch(() => {})
    this.idle.push({ win, part })
  }

  /** Writes an overview when Google doesn't have one (set up in index.ts with a quick Claude call). */
  fallbackOverview?: (query: string, web: WebResult[]) => Promise<SearchResults['overview'] | null>

  /** Brave's Search API, when the user picked it and added a key: no robot checks, no page reading. */
  brave: () => string | null = () => null

  private async fromBrave(key: string, query: string, kind: SearchKind, page: number): Promise<SearchResults> {
    const type = kind === 'images' ? 'images' : kind === 'videos' || kind === 'shorts' ? 'videos' : 'web'
    const url = `https://api.search.brave.com/res/v1/${type}/search?q=${encodeURIComponent(query)}&count=${type === 'images' ? 40 : 10}${type === 'images' ? '' : `&offset=${page}`}`
    const res = await fetch(url, { headers: { accept: 'application/json', 'x-subscription-token': key } })
    if (!res.ok) return { query, kind, error: res.status === 401 || res.status === 422 ? 'The Brave Search key was refused. Check it in Settings.' : `Brave Search returned ${res.status}.` }
    const j = (await res.json()) as Record<string, any>
    const host = (u: string): string => {
      try {
        return new URL(u).hostname.replace(/^www\./, '')
      } catch {
        return ''
      }
    }
    const strip = (t = ''): string => t.replace(/<[^>]+>/g, '')
    if (type === 'images') return { query, kind, images: (j.results ?? []).map((r: any) => ({ src: r.thumbnail?.src ?? r.properties?.url, title: r.title, url: r.url, site: host(r.url) })) }
    if (type === 'videos') return { query, kind, videos: (j.results ?? []).map((r: any) => ({ title: strip(r.title), url: r.url, thumb: r.thumbnail?.src, duration: r.video?.duration, site: host(r.url), meta: r.age })) }
    return {
      query,
      kind,
      web: (j.web?.results ?? []).map((r: any) => ({ title: strip(r.title), url: r.url, site: host(r.url), display: r.meta_url?.hostname, snippet: strip(r.description) })),
      videos: (j.videos?.results ?? []).slice(0, 4).map((r: any) => ({ title: strip(r.title), url: r.url, thumb: r.thumbnail?.src, site: host(r.url) })),
      related: (j.query?.related ?? []).slice?.(0, 8)
    }
  }

  private async fetch(query: string, kind: SearchKind, page: number, forWhom: SearchFor): Promise<SearchResults> {
    const braveKey = kind !== 'shopping' ? this.brave() : null
    if (braveKey) return this.fromBrave(braveKey, query, kind, page)
    const part = this.partFor(forWhom)
    const win = this.take(kind, part)
    // Images and products load more as the page scrolls; the other kinds have numbered pages.
    const scrolls = kind === 'images' || kind === 'shopping' ? page : 0
    const start = scrolls ? 0 : page * 10
    const url = `https://www.google.com/search?q=${encodeURIComponent(query)}&hl=en${UDM[kind]}${start ? `&start=${start}` : ''}`
    let keepForOverview = false
    const earlyRead = new Promise<Partial<SearchResults> | null>((resolve) => this.early.set(win.webContents.id, resolve))
    try {
      await this.open(win, url)
      if (/consent\.google\./.test(win.webContents.getURL())) {
        // Google's cookie consent page: decline non-essential cookies, then continue.
        await this.run(win, `[...document.querySelectorAll('button, input[type=submit]')].find((b) => /reject all/i.test(b.innerText || b.value))?.click(); true`)
        await sleep(600)
        await this.until(win, `document.readyState !== 'loading' && !!document.querySelector('#search, #rso, #botstuff')`, 8000)
      }
      if (/\/sorry\//.test(win.webContents.getURL())) {
        // The user passes Google's check themselves, in a tab (same profile); Prism Search then reloads.
        // Claude's private browser gets no such page: it just reports the block.
        return {
          query,
          kind,
          verify: forWhom === 'user' ? win.webContents.getURL() : undefined,
          error:
            forWhom === 'user'
              ? 'Google wants to make sure you’re not a robot before it shows results.'
              : "Google is asking this computer to confirm it's not a robot, so search results aren't available right now."
        }
      }
      // Fast path: the preload already read the results as the HTML arrived.
      const early = kind === 'all' || kind === 'videos' ? await Promise.race([earlyRead, sleep(250).then(() => null)]) : null
      this.early.delete(win.webContents.id)
      const fast = Boolean(early && ((early.web?.length ?? 0) >= 3 || (early.videos?.length ?? 0) >= 3))
      if (!fast) await this.until(win, READY[kind], kind === 'images' || kind === 'shorts' ? 5000 : 6000)
      if (kind === 'images' || kind === 'shorts') {
        // Thumbnails further down load as the page scrolls.
        await this.run(win, 'scrollTo(0, document.body.scrollHeight / 2); true')
        await sleep(450)
      }
      for (let i = 0; i < scrolls; i++) {
        await this.run(win, 'scrollTo(0, document.body.scrollHeight); true')
        await sleep(900)
      }
      const raw = fast ? early! : ((await this.run<Partial<SearchResults>>(win, SCRIPTS[kind])) ?? {})
      const out: SearchResults = { query, kind, ...raw }
      if (kind === 'all' && page === 0) {
        // On the fast path the overview isn't checked here (that would wait on Google's scripts); it arrives as an event.
        const now = fast ? null : await this.run<SearchResults['overview'] | null>(win, OVERVIEW)
        if (now) out.overview = now
        // The overview usually streams in after the results; keep watching for it in the background.
        keepForOverview = true
        void this.watchOverview(win, part, query, Boolean(now))
      }
      if (out.products) {
        out.products = out.products.map((p, i) => {
          const id = `${Date.now().toString(36)}${i}`
          const priceValue = Number((p.price ?? '').replace(/[^\d.]/g, '')) || undefined
          const product: Product = { ...p, id, priceValue, url: p.url || `https://www.google.com/search?udm=28&q=${encodeURIComponent(p.title)}` }
          this.products.set(id, product)
          return product
        })
        if (this.products.size > 2000) this.products = new Map([...this.products].slice(-1000))
      }
      return out
    } catch (err) {
      return { query, kind, error: `Couldn't load results: ${(err as Error).message}` }
    } finally {
      if (!keepForOverview) this.release(win, part)
    }
  }

  /** Wait for Google's AI Overview to finish streaming, then announce it. */
  private async watchOverview(win: BrowserWindow, part: string, query: string, hadOne: boolean): Promise<void> {
    try {
      const end = Date.now() + OVERVIEW_WAIT_MS
      let last = ''
      let stable = 0
      let expanded = false
      let shown = 0
      while (Date.now() < end && !win.isDestroyed()) {
        await sleep(280)
        if (!expanded && (await this.run<boolean>(win, `!!document.querySelector('[role=button], button') && [...document.querySelectorAll('h1, h2, [role=heading], strong, span')].some((e) => (e.textContent || '').trim() === 'AI Overview')`))) {
          expanded = await this.run<boolean>(win, EXPAND_OVERVIEW)
          if (expanded) await sleep(350)
        }
        const ov = await this.run<(SearchResults['overview'] & { done?: boolean }) | null>(win, OVERVIEW)
        if (!ov) {
          // No overview heading at all after a few seconds: Google isn't giving one.
          if (Date.now() > end - OVERVIEW_WAIT_MS + 2500 && !hadOne) break
          continue
        }
        stable = ov.text === last ? stable + 1 : 0
        last = ov.text
        const { done, ...final } = ov
        // Finished: Google's buttons are up and the text held still once (or held for a while without them).
        if ((done && stable >= 1) || stable >= 3) {
          const hit = this.cache.get(`user:all:0:${query}`) ?? this.cache.get(`agent:all:0:${query}`)
          if (hit) hit.data.overview = final
          this.emit('overview', query, final)
          return
        }
        // Still streaming: show what's there so far, so the answer appears as Google writes it.
        if (final.text.length > shown + 80) {
          shown = final.text.length
          this.emit('overview', query, { ...final, partial: true })
        }
      }
      if (!last) {
        // Google gave no AI Overview: let Claude write one from the top results (user searches only).
        const hit = this.cache.get(`user:all:0:${query}`)
        const ov = part === this.userPartition && hit?.data.web?.length && this.fallbackOverview ? await this.fallbackOverview(query, hit.data.web).catch(() => null) : null
        if (ov && hit) hit.data.overview = ov
        this.emit('overview', query, ov)
      }
    } catch {
      /* the window went away; nothing to report */
    } finally {
      this.release(win, part)
    }
  }

  /** Start loading and resolve as soon as the document exists, without waiting for images. */
  private async open(win: BrowserWindow, url: string): Promise<void> {
    const wc = win.webContents
    const ready = new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(t)
        wc.off('dom-ready', onReady)
        resolve()
      }
      // Ignore the blank page a pooled window was parked on.
      const onReady = (): void => {
        if (!wc.getURL().startsWith('about:')) done()
      }
      const t = setTimeout(done, 12000)
      wc.on('dom-ready', onReady)
    })
    void win.webContents.loadURL(url).catch(() => {})
    await ready
  }

  /** Poll a page condition until it's true or the time runs out. */
  private async until(win: BrowserWindow, condition: string, ms: number): Promise<boolean> {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (await this.run<boolean>(win, `(() => { try { return ${condition} } catch { return false } })()`).catch(() => false)) return true
      await sleep(120)
    }
    return false
  }

  private async run<T>(win: BrowserWindow, code: string): Promise<T> {
    return (await win.webContents.executeJavaScriptInIsolatedWorld(WORLD_ID, [{ code }])) as T
  }
}
