import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { BrowserWindow } from 'electron'
import { z } from 'zod'
import type { BoardItem } from '@shared/types'
import type { BrowserTool } from './browserTools'
import type { ConfigStore } from './config'

const text = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }] })
const fail = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }], isError: true })

/** One board row is this tall (keep in sync with WidgetBoard.tsx), with this gap. */
export const ROW_PX = 92
export const GAP_PX = 14

/**
 * Added to every widget page Prism serves. It reports the content's real height (so a widget is
 * sized to fit instead of scrolling), reports errors, and gives widgets a small `prism` API for
 * live data: they run sandboxed with no network of their own.
 */
export const WIDGET_RUNTIME = `<script>(() => {
  let last = 0;
  const post = () => { const h = Math.ceil(document.documentElement.scrollHeight); if (Math.abs(h - last) > 4) { last = h; parent.postMessage({ type: 'prism-content', height: h }, '*'); } };
  addEventListener('load', () => { post(); try { new ResizeObserver(post).observe(document.body || document.documentElement); } catch {} });
  addEventListener('error', (e) => parent.postMessage({ type: 'prism-error', message: String(e.message || e.error || 'Error') }, '*'));
  addEventListener('unhandledrejection', (e) => parent.postMessage({ type: 'prism-error', message: String((e.reason && e.reason.message) || e.reason) }, '*'));
  const call = (type, args) => new Promise((resolve, reject) => {
    const id = Math.random().toString(36).slice(2);
    const on = (e) => { const d = e.data; if (d && d.id === id && d.type === type + '-result') { removeEventListener('message', on); d.error ? reject(new Error(d.error)) : resolve(d.output); } };
    addEventListener('message', on);
    parent.postMessage(Object.assign({ type, id }, args), '*');
  });
  window.prism = {
    /** GET a web address (JSON APIs, RSS); resolves to the response text. */
    fetch: (url) => call('prism-fetch', { url }),
    /** Run a read-only Prism workflow; resolves to its output (cached maxAge minutes). */
    flow: (name, input, maxAge) => call('prism-flow', { name, input, maxAge }),
    /** Ask Claude a short question; resolves to the answer text (cached maxAge minutes). */
    ask: (prompt, maxAge) => call('prism-ask', { prompt, maxAge }),
    open: (url) => parent.postMessage({ type: 'prism-open', url }, '*'),
    save: (data) => parent.postMessage({ type: 'prism-save', data }, '*')
  };
})()</script>`

/** Put the runtime at the start of <head> (or the document) of a widget page. */
export function withRuntime(html: string): string {
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}${WIDGET_RUNTIME}`) : `${WIDGET_RUNTIME}${html}`
}

/** Fetch for widgets: http(s) GET only, no cookies, 10 s, 1 MB. */
export async function widgetFetch(url: string): Promise<string> {
  if (!/^https?:\/\//.test(url)) throw new Error('Widgets can only fetch http and https addresses.')
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'Prism widget' } })
  if (!res.ok) throw new Error(`${new URL(url).hostname} returned ${res.status}`)
  const body = await res.text()
  return body.slice(0, 1_000_000)
}

/** Load a widget offscreen like the New Tab page would, and report what happened. */
async function inspect(url: string, tokens: Record<string, string>, size: { w: number; h: number }): Promise<{ height: number; errors: string[]; png: string }> {
  const colW = 230
  const width = size.w * colW + (size.w - 1) * GAP_PX
  const height = size.h * ROW_PX + (size.h - 1) * GAP_PX - 34
  // A tiny host page: the widget in a sandboxed frame, exactly as on the New Tab page.
  const host = `<!doctype html><body style="margin:0;background:${tokens.surface ?? '#fff'}"><iframe id="f" sandbox="allow-scripts" src="${url}" style="border:0;width:${width}px;height:${height}px"></iframe>
<script>const out={height:0,errors:[]};window.__out=out;addEventListener('message',(e)=>{const d=e.data||{};if(d.type==='prism-content')out.height=d.height;if(d.type==='prism-error')out.errors.push(d.message);
if(d.id&&d.type&&d.type.startsWith('prism-')&&d.type!=='prism-content'&&d.type!=='prism-error')e.source.postMessage({type:d.type+'-result',id:d.id,output:'(sample data while checking)'},'*')});
document.getElementById('f').onload=()=>{const w=document.getElementById('f').contentWindow;w.postMessage({type:'prism-theme',tokens:${JSON.stringify(tokens)}},'*');w.postMessage({type:'prism-init',tokens:${JSON.stringify(tokens)},data:null,size:${JSON.stringify(size)}},'*')}</script></body>`
  const win = new BrowserWindow({ show: false, width: width + 20, height: height + 20, webPreferences: { offscreen: true, sandbox: true } })
  const errors: string[] = []
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error') errors.push(e.message.slice(0, 300))
  })
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(host)}`)
    await new Promise((r) => setTimeout(r, 2000))
    const out = (await win.webContents.executeJavaScript('window.__out')) as { height: number; errors: string[] }
    const img = await win.webContents.capturePage({ x: 0, y: 0, width, height })
    return { height: out.height, errors: [...out.errors, ...errors].slice(0, 10), png: img.toPNG().toString('base64') }
  } finally {
    win.destroy()
  }
}

export function createWidgetTools(d: { config: ConfigStore }): BrowserTool[] {
  const { config } = d
  const board = (): BoardItem[] => config.layout.home.board ?? []
  const tools: BrowserTool[] = [
    {
      name: 'check_widget',
      tier: 'read',
      description:
        'Render one of the user\'s widgets offscreen, exactly as on the New Tab page, and return a screenshot, any JavaScript errors, and whether its content fits its box. ' +
        'Always check a widget after save_widget and fix problems before telling the user it is done.',
      shape: { name: z.string().describe('Widget folder name') },
      summarize: (a) => `Check the ${String(a.name)} widget`,
      async run(a) {
        const info = config.widgets.find((w) => w.name === String(a.name))
        if (!info?.url) return fail(`No widget named ${String(a.name)}.`)
        const placed = board().find((b) => b.widget === info.name)
        const size = { w: placed?.w ?? info.size.w, h: placed?.h ?? info.size.h }
        const r = await inspect(info.url, config.theme.tokens, size)
        const box = size.h * ROW_PX + (size.h - 1) * GAP_PX - 34
        const rows = Math.max(1, Math.min(5, Math.ceil((r.height + 34 + GAP_PX) / (ROW_PX + GAP_PX))))
        const fit =
          r.height === 0 ? 'Could not measure the content (did the page load?).'
          : r.height <= box + 4 ? `Fits: content ${r.height}px in a ${box}px box (${size.w}x${size.h}).`
          : `Does NOT fit: content is ${r.height}px but the box is ${box}px (${size.w}x${size.h}). Make it more compact, or it needs h=${rows}${rows > 5 ? ' (more than the max of 5: cut content)' : ''}.`
        return {
          content: [
            { type: 'image', data: r.png, mimeType: 'image/png' },
            { type: 'text', text: `${fit}\n${r.errors.length ? `Errors:\n- ${r.errors.join('\n- ')}` : 'No errors.'}` }
          ]
        }
      }
    },
    {
      name: 'arrange_widgets',
      tier: 'navigate',
      description:
        "Move and resize the widgets on the user's New Tab page (4 columns; h is rows of ~92px, 1-5). Give the full order you want, with sizes. " +
        'Use it to make room for a new widget or to fit everything on one screen. The user is asked to approve the new layout first.',
      shape: {
        items: z.array(z.object({ id: z.string().describe('Instance id from new_tab_widgets list'), w: z.number().int().min(1).max(4), h: z.number().int().min(1).max(5) })).min(1),
        reason: z.string().describe('One short sentence for the user, e.g. "Make room for the headlines widget"')
      },
      summarize: (a) => `Rearrange your New Tab widgets: ${String(a.reason)}`,
      async run(a) {
        const current = board()
        const wanted = a.items as { id: string; w: number; h: number }[]
        const next: BoardItem[] = []
        for (const it of wanted) {
          const b = current.find((x) => x.id === it.id)
          if (b) next.push({ ...b, w: it.w, h: it.h, fit: false })
        }
        // Anything not mentioned keeps its size and goes after the ones that were.
        for (const b of current) if (!next.some((x) => x.id === b.id)) next.push(b)
        config.updateLayout({ home: { ...config.layout.home, board: next } })
        return text(`New layout saved (${next.length} widgets).`)
      }
    }
  ]
  return tools.map((t) => ({
    ...t,
    async run(args, ctx) {
      try {
        return await t.run(args, ctx)
      } catch (err) {
        return fail(`${t.name} failed: ${(err as Error).message}`)
      }
    }
  }))
}
