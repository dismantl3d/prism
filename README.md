# Prism

A desktop web browser with Claude built in: a real Chromium browser with Google search, where Claude can see your tabs, answer from the search bar, and run reusable workflows, and where Claude Code and Claude Desktop can drive the browser too. Every part of the look and the workflows is plain files you (or Claude Code) can rewrite.

## What it does

- **A browser that looks and works like Chrome.** Tabs that grow out of the toolbar, a pill address bar with a bookmark star, a bookmarks bar, the menu at the end of the toolbar, split screen (right-click a tab, then *Split screen with this tab*) and developer tools docked inside the window (F12).
- **Address bar that talks to Claude.** Type normally to search, start with `>` (or press Tab) to ask Claude, start with `/` to run a workflow.
- **Prism Search.** Google's results and AI Overview in Prism's own page, with Images, Videos, Short videos, and a Shopping tab where **Rosa**, a stylist, picks products to fit your budget, style, colors, materials, size and brands. It can rank sites you visit often a little higher.
- **An always-ready Claude dock** (`Ctrl+Space`) with saved **chats**, **Learning mode** (lessons, quizzes, study plans), and **attachments**: files, folders, PDFs, images or a pasted screenshot.
- **Ask about the screen** (`Ctrl+Shift+Space`): drag over any part of the page and ask Claude about it, like Google Lens.
- **Claude works in its own browser.** Pages Claude opens, and everything it clicks or types, happen in a hidden, separate browser profile. It can read your tabs but never acts in them.
- **Power tools.** `/power-research` researches for at least three minutes and writes a cited report; `/brainstorm` rates an idea and expands it; `/rate-site` reviews a website's design, speed, accessibility and code from its actual files; `/extract bar chart` turns a page into a sheet with a chart, and `/extract dashboard interactive` builds an interactive page.
- **Sheets and docs.** A lightweight spreadsheet (15 fonts, bold, italic, underline, text color, highlighter, fill, merge, wrap, resizing, insert and delete rows and columns, charts, CSV download) and a doc editor (formatting, images, shapes, math symbols, tables, PDF export). Claude can create both.
- **New Tab widgets.** Clock, notes, to-do, focus timer, calendar, countdown, weather, habits and more; drag to move, drag the corner to resize, or ask Claude to build one.
- **Prism Store.** Modules that change how Prism looks and works (themes, interface styles, workflows, widgets, search shortcuts) without touching its core files. Claude can write new ones.
- **Personalization you control.** A profile, Claude's tone and answer length, custom instructions, and optional history (off by default, kept on this computer).
- **Drive it from Claude Code or Claude Desktop** over a local, token-protected MCP server.
- **Fully customizable.** Everything above lives as plain files in `%USERPROFILE%\Prism`, with a `CLAUDE.md` so Claude Code can restyle Prism on request.

## Getting started

Requirements: Windows 10/11 and Node.js 20+.

```powershell
npm install
npm run dev
```

The first time you ask Claude something, Prism will say it isn't signed in. Click **Sign in to Claude**, which runs `claude auth login` in a terminal window, and sign in with your Claude account in the browser. Prism uses the Claude Code that ships inside the Agent SDK and shares Claude Code's sign-in on this computer. Prism never handles your password.

Build a Windows installer:

```powershell
npm run dist
```

## Connect Claude Code

Settings → **Connect Claude Code and Claude Desktop** shows a ready-to-copy command:

```powershell
claude mcp add --scope user --transport http prism http://127.0.0.1:47821/mcp --header "Authorization: Bearer <token>"
```

Claude Code can then list your tabs, read pages and take screenshots. By default Prism asks you before an external agent clicks, types or navigates. The same page has a config snippet for Claude Desktop.

## Customize

Open your Prism folder (Settings → **Open Prism folder**) in Claude Code and ask for what you want:

> "Make Prism look like a 90s terminal: green on black, monospace everywhere."
> "Add a home widget with a Pomodoro timer that matches my theme."
> "Write a workflow that turns the recipe on this page into a shopping list."

What's in the folder:

| File | Controls |
|---|---|
| `theme.json` | Preset plus color, font, radius and wallpaper overrides |
| `layout.json` | Bookmarks bar, dock, DevTools position, New Tab shortcuts and widget board |
| `settings.json` | Model, search engine, privacy, Claude's personality, enabled modules, local MCP server |
| `profile.json` | What you've told Claude about yourself |
| `bookmarks.json` | The bookmarks bar |
| `workflows/*.md` | Workflows |
| `widgets/<name>/` | New Tab widgets (sandboxed HTML) |
| `modules/<id>/` | Installed modules |
| `files/` | Your sheets, docs and pages Claude built |

## How it works

```
Prism (Electron)
├─ main process
│  ├─ tabs.ts           one Chromium WebContentsView per tab, split view, docked DevTools
│  ├─ agentBrowser.ts   Claude's own hidden browser (offscreen windows, separate profile)
│  ├─ searchEngine.ts   Prism Search: reads Google's results pages into Prism's results page
│  ├─ claudeBridge.ts   Claude Agent SDK: a pre-started process for search-bar prompts and
│  │                    workflows, plus a long-lived streaming session for the dock
│  ├─ browserTools.ts   read_page, page_resources, create_sheet, … (also served over MCP)
│  ├─ library.ts        sheets, docs and pages in the Prism folder
│  ├─ chats.ts, attachments.ts, history.ts   dock chats, attached files, opt-in history
│  ├─ approvals.ts      asks you before navigate / click / type
│  ├─ externalMcp.ts    Streamable HTTP MCP server on 127.0.0.1 with a bearer token
│  └─ config.ts         the Prism folder, watched for live reload
├─ preload/             typed IPC bridge (window.prism)
└─ renderer/            React UI: tab strip, search bar, answer panel, dock, home, settings
```

## Security

- Page content reaches Claude marked as untrusted data, and Claude is told not to follow instructions inside pages.
- Claude reads your tabs but acts only in its own hidden browser, a separate profile with no access to your sign-ins, downloads, camera or microphone.
- Reading and searching are automatic. Opening pages, clicking, typing and saving files need your approval, per call or for the rest of a chat or run.
- Claude gets no file or shell access. It reads only files you attach, and pages it builds run with all network access blocked.
- History is off by default and stays on this computer.
- The MCP server listens only on 127.0.0.1, needs a 256-bit token, and rejects browser-origin requests.
- Tabs run sandboxed with context isolation. Page scripts that Prism injects run in an isolated JavaScript world.

## Status and known limits

This is an early version (0.1).

- Windows first. macOS/Linux need small changes (title bar, sign-in window, packaging).
- Google account sign-in inside embedded Chromium is sometimes blocked by Google. Searching works without signing in.
- No Chrome extensions or download manager yet.
- Prism Search reads Google's result pages. Google changes its markup often, so some result types can come back empty, and when Google shows a robot check Prism says so and offers the search on Google instead. Reading Google's pages this way is fine for personal use, not for a public product.
- Before distributing builds publicly, check Anthropic's terms for Agent SDK apps. Third-party products generally need users to bring an API key rather than a claude.ai login (set `ANTHROPIC_API_KEY`, which the SDK uses automatically).

## Testing

`scripts/smoke.mjs` drives a running Prism end to end: MCP auth, every browser tool, search-bar navigation, and (with `--claude`) real Claude answers. See the header of that file for how to launch Prism for it.
