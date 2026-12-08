// End-to-end smoke test for a running Prism.
//
//   1. Start Prism with remote debugging and approvals off for external agents, e.g.
//        $env:PRISM_CONFIG_DIR = "$env:TEMP\prism-test"   # settings.json: externalMcp.requireApproval = false
//        npx electron . --remote-debugging-port=9333
//   2. node scripts/smoke.mjs            # browser + MCP checks
//      node scripts/smoke.mjs --claude   # also asks Claude through the search bar and the dock (uses your Claude plan)
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = process.env.PRISM_CONFIG_DIR || path.join(os.homedir(), 'Prism')
const settings = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'))
const token = fs.readFileSync(path.join(dir, '.mcp-token'), 'utf8').trim()
const mcpUrl = new URL(`http://127.0.0.1:${settings.externalMcp.port}/mcp`)
const withClaude = process.argv.includes('--claude')

let failures = 0
const check = (ok, label, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? `  (${extra})` : ''}`)
  if (!ok) failures++
}
const textOf = (r) => (r.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---------- MCP bridge security ----------
const rpc = { jsonrpc: '2.0', id: 1, method: 'tools/list' }
const post = (headers) =>
  fetch(mcpUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify(rpc)
  })
check((await post({ authorization: 'Bearer wrong' })).status === 401, 'MCP rejects a wrong token')
check((await post({})).status === 401, 'MCP rejects a missing token')
check(
  (await post({ authorization: `Bearer ${token}`, origin: 'https://evil.example' })).status === 403,
  'MCP rejects browser (Origin) requests'
)

// ---------- Browser tools over MCP ----------
const client = new Client({ name: 'prism-smoke', version: '1.0.0' })
await client.connect(
  new StreamableHTTPClientTransport(mcpUrl, { requestInit: { headers: { Authorization: `Bearer ${token}` } } })
)
const { tools } = await client.listTools()
const names = tools.map((t) => t.name)
check(
  ['list_tabs', 'read_page', 'screenshot', 'open_tab', 'click', 'type', 'search_google', 'page_resources', 'read_source', 'create_sheet'].every((n) =>
    names.includes(n)
  ) && !names.includes('show_quiz') && !names.includes('shopping_search'),
  'MCP lists the browser tools, without the dock-only and Rosa-only ones',
  names.join(', ')
)

const call = (name, args = {}) => client.callTool({ name, arguments: args })

// Pages Claude opens load in its own hidden browser; its tab ids are separate from the user's.
const opened = textOf(await call('open_tab', { url: 'https://example.com' }))
const tabId = Number(/tab (\d+)/.exec(opened)?.[1])
check(tabId > 10000 && /Example Domain/.test(opened), "open_tab loads example.com in Claude's own browser", opened.slice(0, 120))

const page = textOf(await call('read_page', { tabId }))
check(/Example Domain/.test(page) && /\[1\] link/.test(page), 'read_page returns text and numbered links')
check(/untrusted data/.test(page), 'read_page marks page content as untrusted')

const shot = await call('screenshot', { tabId })
check(shot.content?.[0]?.type === 'image' && shot.content[0].data.length > 1000, "screenshot captures Claude's hidden tab")

const res = textOf(await call('page_resources', { tabId }))
check(/page-facts/.test(res) && /Example Domain/.test(res), 'page_resources reports meta, headings and files')
const src = textOf(await call('read_source', { tabId, url: 'https://example.com/' }))
check(/<html|<!doctype/i.test(src), "read_source returns the page's HTML")
const outside = await call('read_source', { tabId, url: 'https://evil.example/secret.js' })
check(outside.isError === true, 'read_source refuses URLs the page did not load')

const ref = /\[(\d+)\] link "[^"]*(More|Learn)[^"]*"/i.exec(page)?.[1]
if (ref) {
  const clicked = textOf(await call('click', { ref: Number(ref), tabId }))
  check(/iana\.org/i.test(clicked), "click follows a link in Claude's tab", clicked.slice(0, 120))
  const back = textOf(await call('go_back', { tabId }))
  check(/example\.com/i.test(back), 'go_back returns to the previous page')
} else check(false, 'found a link to click on example.com')

const userTab = Number(/\[(\d+)\]/.exec(textOf(await call('list_tabs')))?.[1])
const blocked = await call('click', { tabId: userTab, ref: 1 })
check(blocked.isError === true && /user's tabs/.test(textOf(blocked)), "click is refused in the user's own tabs")

const search = await call('search_google', { query: 'electron WebContentsView' })
if (/not a robot/.test(textOf(search))) console.log('INFO  search_google: Google is showing a robot check to this computer; skipped')
else check(/open_tab: https:\/\//.test(textOf(search)) && /electron/i.test(textOf(search)), 'search_google returns results with their sites and links', textOf(search).slice(80, 260))

const listed = textOf(await call('list_tabs'))
check(listed.includes(`[${tabId}]`) && /Claude's tabs/.test(listed), "list_tabs shows Claude's tab separately")
await call('close_tab', { tabId })
check(!textOf(await call('list_tabs')).includes(`[${tabId}]`), "close_tab closes Claude's tab")

const bad = await call('read_page', { tabId: 9999 })
check(bad.isError === true, 'read_page on a missing tab is a tool error, not a crash')
await client.close()

if (process.argv.includes('--mcp-only')) {
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll MCP checks passed')
  process.exit(failures ? 1 : 0)
}

// ---------- UI and Claude over the debugging port ----------
const targets = await (await fetch('http://127.0.0.1:9333/json/list')).json()
const shell = targets.find((t) => t.type === 'page' && /renderer|localhost:5173/.test(t.url))
check(Boolean(shell), 'found the Prism shell window over the debugging port')
if (shell) {
  const ws = new WebSocket(shell.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  let seq = 0
  const pending = new Map()
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
  })
  const cdp = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++seq
      pending.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async (expression) =>
    (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value
  const typeInOmnibar = async (text) => {
    await evaluate(`(() => { const i = document.querySelector('.toolbar .omnibar input'); i.focus(); i.select(); })()`)
    await cdp('Input.insertText', { text })
    for (const type of ['keyDown', 'keyUp']) {
      await cdp('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) })
    }
  }
  const waitFor = async (expression, timeoutMs) => {
    const end = Date.now() + timeoutMs
    while (Date.now() < end) {
      const v = await evaluate(expression)
      if (v) return v
      await sleep(500)
    }
    return null
  }

  check(
    (await evaluate(`getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()`)) !== '',
    'theme tokens are applied as CSS variables'
  )

  await typeInOmnibar('wikipedia.org')
  const navigated = await waitFor(
    `(async () => { const s = await window.prism.tabs.state(); const t = s.tabs.find(t => t.id === s.activeId); return /wikipedia\\.org/.test(t.url) && !t.loading && t.url })()`,
    20000
  )
  check(Boolean(navigated), 'typing a domain in the search bar opens it', navigated ?? '')

  await typeInOmnibar('prism browser electron')
  const searched = await waitFor(
    `(async () => { const s = await window.prism.tabs.state(); const t = s.tabs.find(t => t.id === s.activeId); return /^prism:\\/\\/search\\?q=prism|google\\.[a-z.]+\\/search\\?q=prism/.test(t.url) && t.url })()`,
    20000
  )
  check(Boolean(searched), 'typing words in the search bar runs a search', searched ?? '')
  check(
    /google/.test(searched ?? '') || Boolean(await waitFor(`document.querySelector('.search-page') && true`, 5000)),
    'Prism Search page renders'
  )

  // Prism's own pages.
  const go = (url) => evaluate(`(async () => window.prism.tabs.navigate((await window.prism.tabs.state()).activeId, ${JSON.stringify(url)}))()`)
  await go('prism://settings/appearance')
  check(
    Boolean(await waitFor(`document.querySelectorAll('.settings-nav nav button').length >= 8 && document.querySelector('.presets') && true`, 5000)),
    'Settings shows its categories and the style presets'
  )
  await go('prism://store')
  check(Number(await waitFor(`document.querySelectorAll('.module').length`, 5000)) >= 5, 'Prism Store lists modules')
  const sheetId = await evaluate(`window.prism.files.create('sheet', 'Smoke sheet')`)
  await go(`prism://sheet/${sheetId}`)
  check(
    Boolean(await waitFor(`document.querySelector('.sheet-grid td') && document.querySelector('.editor-title').value === 'Smoke sheet'`, 5000)),
    'a new sheet opens in the sheet editor'
  )
  await evaluate(`window.prism.files.remove('sheet', ${JSON.stringify(sheetId)})`)
  await go('prism://home')
  check(
    Number(await waitFor(`document.querySelectorAll('.board-item').length + document.querySelectorAll('.shortcut').length`, 5000)) > 0,
    'New Tab shows shortcuts and widgets'
  )

  // Let the search page finish loading so it can't commit after the next navigation.
  await waitFor(`(async () => { const s = await window.prism.tabs.state(); return !s.tabs.find(t => t.id === s.activeId).loading })()`, 20000)
  await evaluate(`(async () => window.prism.tabs.navigate((await window.prism.tabs.state()).activeId, 'prism://workflows'))()`)
  // The Workflows page (in the Hub) lists scheduled flows; one of the seeded starters has a schedule.
  const wfCount = await waitFor(`document.querySelectorAll('.flow-card').length`, 5000)
  check(wfCount >= 1, 'Workflows page lists the scheduled starter flow', `${wfCount}`)

  if (withClaude) {
    const auth = await evaluate(`window.prism.claude.authStatus()`)
    console.log(`INFO  Claude sign-in: ${auth?.loggedIn ? `signed in (${auth.method})` : 'not signed in'}`)
    const signedOut = (text) => /isn't connected/.test(text ?? '')

    await evaluate(`(async () => window.prism.tabs.navigate((await window.prism.tabs.state()).activeId, 'https://example.com'))()`)
    const onExample = await waitFor(
      `(async () => { const s = await window.prism.tabs.state(); const t = s.tabs.find(t => t.id === s.activeId); return /example\\.com/.test(t.url) && !t.loading && t.url })()`,
      20000
    )
    check(Boolean(onExample), 'active tab is on example.com before asking', onExample ?? '')
    const asked = Date.now()
    await typeInOmnibar('> What is the heading on this page? Answer with just the heading text.')
    await waitFor(`document.querySelector('.answer[data-running="true"]') && true`, 10000)
    const answer = await waitFor(
      `(() => { const a = document.querySelector('.answer[data-running="false"]'); return a && a.querySelector('.answer-body').innerText })()`,
      180000
    )
    const seconds = ((Date.now() - asked) / 1000).toFixed(1)
    if (auth?.loggedIn) {
      check(/example domain/i.test(answer ?? ''), `search-bar question gets an answer about the page in ${seconds}s`, (answer ?? 'no answer').slice(0, 200))
    } else {
      check(signedOut(answer) && !/Not logged in/.test(answer), 'signed out: the answer shows one clear sign-in error', answer ?? '')
      check(
        Boolean(await evaluate(`[...document.querySelectorAll('.answer button')].some(b => b.innerText === 'Sign in to Claude')`)),
        'signed out: the answer offers a Sign in button'
      )
    }

    await evaluate(`document.querySelector('[aria-label="Claude dock"]').click()`)
    await sleep(500)
    await evaluate(`window.prism.dock.send('Reply with exactly: PRISM_DOCK_OK')`)
    const dock = await waitFor(
      `(() => { const m = [...document.querySelectorAll('.msg.assistant')].pop(); return m && m.dataset.done === 'true' && m.innerText.trim() })()`,
      180000
    )
    if (auth?.loggedIn) check(/PRISM_DOCK_OK/.test(dock ?? ''), 'dock replies', (dock ?? 'no reply').slice(0, 200))
    else check(signedOut(dock), 'signed out: the dock shows the sign-in error', (dock ?? 'no reply').slice(0, 200))
  }
  ws.close()
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed')
process.exit(failures ? 1 : 0)
