import { ipcRenderer } from 'electron'

/**
 * Loaded into Prism Search's hidden windows only. Google's results are in the HTML, but once the
 * page's own scripts start, anything Prism runs waits behind them for a second or two. So the
 * reader runs here, the moment the HTML is parsed, before Google's scripts get going.
 */
const code = ipcRenderer.sendSync('search:reader') as string | null
if (code) {
  window.addEventListener(
    'DOMContentLoaded',
    () => {
      if (!/^https:\/\/www\.google\.[a-z.]+\/search/.test(location.href)) return
      try {
        // eslint-disable-next-line no-new-func
        const result = new Function(`return ${code}`)()
        ipcRenderer.send('search:early', location.href, result)
      } catch {
        /* the page changed shape; Prism falls back to reading it the slower way */
      }
    },
    { once: true }
  )
}
