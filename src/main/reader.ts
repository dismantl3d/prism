import fs from 'node:fs'
import { createRequire } from 'node:module'
import type { WebContents } from 'electron'

const WORLD = 1003
let lib: { parse: string; readerable: string } | undefined

/** Mozilla's Readability (the engine behind Firefox's Reader View), run inside the page in an isolated world. */
function code(): { parse: string; readerable: string } {
  if (lib) return lib
  const require = createRequire(import.meta.url)
  const read = (f: string): string => fs.readFileSync(require.resolve(`@mozilla/readability/${f}`), 'utf8').replace(/module\.exports\s*=[^;]*;?/g, '')
  lib = { parse: read('Readability.js'), readerable: read('Readability-readerable.js') }
  return lib
}

export interface Article {
  url: string
  title: string
  byline?: string
  siteName?: string
  content: string
  text: string
  minutes: number
}

const articles = new Map<string, Article>()

/** Whether a page looks like an article: cheap, run once per load. */
export async function isReadable(wc: WebContents): Promise<boolean> {
  try {
    return (await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: `${code().readerable}\n;isProbablyReaderable(document)` }])) === true
  } catch {
    return false
  }
}

export async function extract(wc: WebContents): Promise<Article | null> {
  const url = wc.getURL()
  const cached = articles.get(url)
  if (cached) return cached
  const r = (await wc.executeJavaScriptInIsolatedWorld(WORLD, [
    { code: `${code().parse}\n;(() => { const a = new Readability(document.cloneNode(true)).parse(); return a && { title: a.title, byline: a.byline, siteName: a.siteName, content: a.content, text: a.textContent } })()` }
  ])) as Omit<Article, 'url' | 'minutes'> | null
  if (!r) return null
  const article: Article = { ...r, url, text: r.text.replace(/\n{3,}/g, '\n\n').trim(), minutes: Math.max(1, Math.round(r.text.split(/\s+/).length / 230)) }
  articles.set(url, article)
  if (articles.size > 40) articles.delete(articles.keys().next().value!)
  return article
}

export const articleFor = (url: string): Article | undefined => articles.get(url)

/** Read the page (or its article) aloud with Windows' built-in voices. */
export async function speak(wc: WebContents, action: 'start' | 'pause' | 'resume' | 'stop', rate = 1): Promise<void> {
  const article = articles.get(wc.getURL())
  const text = JSON.stringify((article?.text ?? '').slice(0, 60000))
  const js = {
    start: `(() => { speechSynthesis.cancel(); const t = ${text} || document.body.innerText.slice(0, 60000);
      for (const part of t.match(/[^.!?\\n]+[.!?\\n]*/g) || []) { const u = new SpeechSynthesisUtterance(part); u.rate = ${rate}; speechSynthesis.speak(u) } return true })()`,
    pause: 'speechSynthesis.pause(); true',
    resume: 'speechSynthesis.resume(); true',
    stop: 'speechSynthesis.cancel(); true'
  }[action]
  await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: js }]).catch(() => {})
}
