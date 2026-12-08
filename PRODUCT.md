# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Prism is a Windows desktop app (Electron + Chromium). Its interface is HTML/CSS/React rendered by Chromium, so it is designed as web UI; the window chrome follows Windows conventions (title bar overlay, keyboard shortcuts).

## Users

Primarily power users: people who already use Claude Code and want Claude to see and drive a real browser, write their own workflows, and reshape the app by editing files (often by asking Claude Code to do it). Most tools and depth are built for them.

Everyday users, such as students and regular web users who want quick answers, summaries and research while browsing, should still be able to use Prism well without touching any of that depth.

Today the only user is the author. No public release is planned yet.

## Product Purpose

A web browser with Claude built in. Users search Google, ask Claude about the page they're on straight from the search bar, chat with an always-ready Claude dock that knows the current tab, and run saved workflows (`/sum`, `/compare`, `/extract`, `/research`). Success means the answer arrives faster than switching to a separate chat, costs little, and the browser feels like the user's own.

## Positioning

All four of these matter, and together they set Prism apart from Chrome with a Claude extension and from other AI browsers:

1. **Fully customizable.** Theme, layout, home widgets and workflows are plain files in the user's Prism folder, reloaded live. Claude Code can redesign Prism on request, guided by that folder's CLAUDE.md.
2. **Cheap, fast answers.** It defaults to the smallest current model (Claude Haiku 5.5). Answers aim to arrive in about 10 seconds and stay under 500 words, and pay-per-use API keys are supported.
3. **Workflows.** Reusable routines written as Markdown files, each limited to the browser tools it needs.
4. **Works with Claude Code.** A local, token-protected MCP server lets Claude Code and Claude Desktop list tabs, read pages, take screenshots and, with approval, act.

## Operating Context

- Used on Windows alongside other work. Claude Code often drives Prism while a terminal covers its window, so Prism must keep working in the background.
- The Prism folder (`%USERPROFILE%\Prism`) is a workspace the user opens in Claude Code to customize the app.
- First run opens a welcome tour that covers connecting Claude, the search bar, the dock, workflows and choosing a style.

## Capabilities and Constraints

- **Browser chrome:** Chrome's conventions on purpose: tab strip with the active tab growing out of the toolbar, pill address bar with bookmark star, bookmarks bar, menu button, split screen, DevTools docked in the window.
- **Search bar:** plain text runs Prism Search (Google's results and AI Overview in Prism's page, with Images, Videos, Short videos and Shopping with Rosa) or Google directly, a domain opens a site, `>` asks Claude, `/name` runs a workflow, and module keywords search a site.
- **Claude access:** a Claude Pro/Max sign-in through the bundled Claude Code (`claude auth login`), or an Anthropic API key stored encrypted on the machine. Free Claude accounts do not work.
- **Claude's tools:** browser tools only. Claude reads the user's tabs but opens pages, clicks and types only in its own hidden browser. It can inspect a site's files and source, and make sheets, docs, interactive pages, quizzes, study plans, widgets and modules. Reading and searching run freely; anything that opens pages, acts, or saves a file needs approval, once or for the rest of a chat or run.
- **Documents:** lightweight sheet and doc editors (CSV and PDF export) for things Claude makes and the user edits.
- **Dock:** saved chats, Chat and Learning modes, attachments (files, folders, PDFs, images, screen selections).
- **Personalization:** profile, tone, length and custom instructions; history is opt-in and local.
- **Trust:** page content is treated as untrusted data, and Claude has no file or shell access.
- **Look:** three bundled styles (Classic, Minimal, Dark Glass), driven by theme tokens. All component styling must come from tokens, so any style or user theme keeps working.
- **Keyboard shortcuts:** Ctrl+Space (dock), Ctrl+Shift+Space (ask about the screen), Ctrl+K (palette), Ctrl+Shift+A (ask), Ctrl+D (bookmark), Ctrl+Shift+B (bookmarks bar), Ctrl+H (history), Ctrl+L, Ctrl+T/W, Ctrl+Tab, Alt+Left/Right, zoom, F12.
- **Power tools:** command palette, right-click Claude actions, Ctrl+Shift+Space screen lens, Power Research (at least 3 minutes, cited doc), Brain Storm, website review, /extract to sheets and charts, and time plus estimated cost on every answer.
- **Extending:** New Tab widget board (library plus Claude-made widgets) and the Prism Store of modules (themes, styles, workflows, widgets, search shortcuts).
- **Platform scope:** Windows only for now. No Chrome extensions or download manager.
- **Undecided:** a public distribution model (it would need API-key-first access and installer work).

## Brand Commitments

- Name: **Prism**. Mark: a faceted pyramid filled with the spectrum (`build/icon.svg`, mirrored in `PrismLogo.tsx`). The mark must stay distinct from the *Dark Side of the Moon* prism-and-beam image.
- Voice: plain, direct and brief. Errors say what happened and offer the fix (for example, a Sign in or Add API key button). Claude's answers lead with the direct answer.

## Evidence on Hand

- Working app with an end-to-end test (`scripts/smoke.mjs`). Measured with Haiku 5.5: a page question answered in 5.6 s, and `/sum` on a long Wikipedia article in 10.1 s with 179 words.
- No users, testimonials, metrics or press exist. Don't invent any.

## Product Principles

1. **Power is available, never required.** Depth (files, MCP, workflows) sits one step behind a simple default that works for anyone.
2. **Fast and cheap by default.** Pick the smallest model, fewest tool calls and shortest answer that still serve the user well.
3. **The user stays in control.** Claude looks freely, but acts only with permission, and nothing on a web page can direct it.
4. **Everything is editable.** If users can see it, they can change it in a file, and Claude Code can change it for them.
