# Prism folder

This folder customizes **Prism**, a desktop browser with Claude built in. The user may ask you to restyle it, change the New Tab page, write workflows, widgets or modules. Everything here is plain files, and Prism reloads them as soon as they're saved, so the user sees changes right away with no restart.

Only edit files in this folder. Keep JSON valid: Prism shows parse errors in Settings → Prism folder, and it keeps using the last good values until the file is fixed.

## Files

| File | What it controls |
|---|---|
| `theme.json` | Colors, fonts, corner radius, wallpaper |
| `layout.json` | Bookmarks bar, dock, developer tools position, New Tab greeting and widget board |
| `settings.json` | Claude model, search engine, privacy and tracking, Claude's personality, enabled modules, the local MCP server |
| `profile.json` | What the user shared about themselves (name, profession, interests…), used to tailor answers |
| `bookmarks.json` | The bookmarks bar |
| `workflows/*.md` | Prompt workflows: one Claude prompt, run with `/name` in the address bar |
| `flows/*.flow.json` | Step workflows: search, read pages, ask Claude, save, alert, track prices; can run on a schedule |
| `skills/*.md` | Instructions Claude loads when a task matches (`skills/.off.json` lists the ones turned off) |
| `widgets/<name>/` | HTML widgets for the New Tab page |
| `modules/<id>/` | Installed modules (see below) |
| `presets/*.json` | Optional extra style presets (they show up in Settings → Appearance) |
| `learning/*.json` | Study plans from Learning mode, shown in the Learning plan widget |
| `files/` | The user's sheets, docs and pages Claude built. Don't edit these by hand. |
| `widget-data/` | What widgets saved (notes, to-dos). Don't edit by hand. |

Don't touch `.mcp-token`, `.api-key`, `state.json` or `.prism-initialized`.

## theme.json

```json
{
  "extends": "classic",
  "tokens": { "accent": "#2563eb", "radius": "16px" }
}
```

`extends` names a preset: `classic`, `minimal`, `dark-glass`, or one in `presets/`. `tokens` override the preset's values (and any enabled module's). Every token becomes a CSS variable (`--accent`, and so on). Values are CSS.

| Token | Used for |
|---|---|
| `app-bg` | Window background behind everything (gradients work) |
| `titlebar`, `titlebar-symbol` | Tab strip background (Chrome's "frame") and the window buttons' color. Must be solid colors, not gradients. |
| `titlebar-text` | Text and icons of the tabs that aren't selected, on the tab strip. Set it light when `titlebar` is dark. |
| `surface`, `surface-2`, `surface-3` | Toolbar, active tab, panels and cards; then the address bar fill, inputs and hover states; then pressed states. rgba() works for glass looks. |
| `text`, `text-muted` | Main and secondary text |
| `border` | Hairlines and outlines |
| `accent`, `accent-text`, `accent-soft` | Highlight color, text drawn on it, and a faint tint of it |
| `link` | Result titles in Prism Search and other links |
| `danger`, `ok`, `warn` | Errors, success, and cautions (risky files, look-alike sites) |
| `radius`, `radius-small`, `radius-large` | Corner rounding: cards and inputs, small controls, and large surfaces (the AI Overview, Rosa, dialogs) |
| `font`, `font-mono` | Font stacks. Use fonts installed on Windows (Segoe UI, Cascadia Code, Consolas, Georgia, …); there's no web font loading. |
| `shadow` | Shadow on floating things, or `none` |
| `blur` | Backdrop blur for translucent surfaces, e.g. `18px` |
| `wallpaper` | New Tab background (CSS color or gradient) |
| `wallpaper-image` | Optional image file in this folder, e.g. `"wallpaper.jpg"`, or an https URL |
| `home-text` | Text color on the New Tab page |

Keep text readable: aim for at least 4.5:1 contrast between `text` and `surface`, and between `accent-text` and `accent`.

To make a new preset the user can switch between, add `presets/<name>.json` with `{ "title": "...", "tokens": { ... } }`, listing all the tokens above.

## layout.json

```json
{
  "dockSide": "right",
  "dockWidth": 400,
  "dockOpenOnStart": false,
  "bookmarksBar": "always",
  "devtools": { "side": "bottom", "size": 320 },
  "home": {
    "greeting": "What are we exploring today?",
    "quickLinks": [{ "title": "Google", "url": "https://www.google.com" }],
    "widgets": ["clock"],
    "board": [{ "id": "clock-1", "widget": "clock", "w": 1, "h": 2 }]
  }
}
```

- `bookmarksBar`: `always`, `newtab` (only on the New Tab page) or `never`.
- `home.board`: the widget board, in order. `w` is columns (1 to 4), `h` is rows (1 to 5, about 90px each). `widget` is a folder name in `widgets/` (or a module's widget, or `learning` for the built-in Learning plan). `id` just has to be unique. Moving widgets in Customize also saves `col`, `row`, `cols` and `rows`: a position and size on a 12-column grid of small cells (about 44px tall). Widgets never overlap; to resize one, change `w`/`h` and drop `cols`/`rows`. Older files list names in `home.widgets` instead; `board` wins when present.
- Leave `greeting` as the default to get "Good morning, <name>".

## bookmarks.json

```json
{ "bar": [{ "title": "GitHub", "url": "https://github.com" }] }
```

- `dashboard` (optional): Prism Dashboard at `prism://hub`. `hidden` lists built-in cards to hide (`needs-you`, `tasks`, `coming-up`, `tracking`, `learning`, `runs`), `order` lists card ids top to bottom, and `cards` are added cards: `{ "id", "title", "body" }` with Markdown, or `{ "id", "title", "flow", "input" }` to show a read-only step workflow's output live. Claude can change it with the `edit_dashboard` tool.

## profile.json and settings.json

`profile.json` has `firstName`, `lastName`, `nickname`, `email`, `profession`, `location`, `interests` and `about`. Claude sees it only while `privacy.useProfile` is on.

```json
{
  "model": "claude-haiku-5-5",
  "search": { "engine": "prism", "personalize": true },
  "privacy": { "tracking": false, "useProfile": true },
  "ai": { "tone": "balanced", "length": "medium", "instructions": "" },
  "modules": { "enabled": ["search-shortcuts"] },
  "externalMcp": { "enabled": false, "port": 47821, "requireApproval": true }
}
```

- `search.engine`: `prism` (Prism Search: Google's results in Prism's own page, with Images, Videos, Short videos and Shopping with Rosa), `google`, `bing`, `duckduckgo` or `yahoo`.
- `privacy.tracking`: keep browsing history and Claude questions on this computer. History lives in Prism's app data, not in this folder. The search bar suggests from history only while this is on.
- `privacy.searchSuggestions` (default `true`): search suggestions from Google while typing in the search bar. Prism sends the typed words (never addresses, `>` questions or `/workflows`) without cookies. `false` keeps suggestions local (open tabs, bookmarks, history, Prism apps, workflows).
- `mail.openGmailInSmartBox` (default `true`): going to mail.google.com in a tab opens SmartBox instead. `false` opens Gmail as a normal site.
- `briefcase.syncDrive` (default `true`): new Google Drive files (Docs, Sheets, Slides and files up to 25 MB) come into Briefcase in the background every half hour. `false` brings files only when you pick them.
- `pdf.useViewer` (default `true`): PDFs open in Prism's PDF viewer (text, drawing, shapes, highlights, filling forms and blanks, Claude) instead of Chromium's. `false` uses Chromium's viewer.
- `runnit.inlineCompletions` (default `true`): grey code suggestions from Claude while typing in Runnit. Tab accepts, Ctrl+Right accepts one word, Esc dismisses, Alt+\ asks on demand.
- `ai.tone`: `balanced`, `friendly`, `concise`, `formal`, `playful` or `socratic`. `ai.length`: `short`, `medium` or `long`. `ai.instructions`: free text Claude always follows.
- An empty `model` uses Claude Code's default. Only change `externalMcp` when the user asks.

## Workflows

A workflow is a Markdown file in `workflows/`. The user runs it by typing `/name` (plus optional input) in the address bar, from the command palette, or from the Workflows page.

```markdown
---
name: recipe
title: Recipe to shopping list
description: Turns the recipe on this page into a grouped shopping list
input: optional number of servings
tools: [read_page, scroll, create_sheet]
---
Read the recipe on "{{title}}" ({{url}}) and turn it into a shopping list
for {{input}} servings, grouped by store section.
```

- `name`: what goes after the slash. Lowercase letters, numbers and dashes.
- `input`: a hint describing what to type after `/name`. Leave it out if the workflow takes no input.
- `tools`: which tools Claude may use in this workflow. If left out, it gets `list_tabs, read_page, screenshot, scroll`.
- Optional: `minSeconds: 180` keeps Claude working at least that long (Power Research), `maxTurns: 60` raises the step budget (default 20), `output: doc` saves the final answer as a Prism doc and opens it.
- The body is the prompt. Placeholders: `{{input}}`, `{{url}}`, `{{title}}` (the current tab), `{{date}}`.

Claude has two browsers: the user's tabs, which it can read but never click or type in, and its own hidden browser, where pages it opens load and where it clicks and types.

| Tool | Does | Asks the user first |
|---|---|---|
| `list_tabs` | The user's tabs and Claude's own tabs | no |
| `read_page` | Text, links and numbered elements of any tab, or the text of an open Prism sheet or doc | no |
| `screenshot` | Image of a tab | no |
| `scroll` | Scroll a tab | no |
| `page_resources` | A page's files, meta tags, timing, accessibility counts and console errors | no |
| `read_source` | Source code of the page or a file it loaded | no |
| `search_google` | Google results and AI Overview, read in Claude's browser | no |
| `use_workflow` | Load another workflow's instructions, to chain workflows | no |
| `close_tab` | Close one of Claude's tabs | no |
| `open_tab` | Open a page in Claude's browser and return its text | yes |
| `navigate`, `go_back` | Move one of Claude's tabs | yes |
| `open_for_user` | Open a page in a tab the user sees | yes |
| `click`, `type` | Click or type in Claude's tabs | yes |
| `create_sheet` | Save a table (with an optional chart: bar, hbar, line, area, pie, donut, scatter) as a Prism sheet | yes |
| `create_doc` | Save Markdown as a Prism doc | yes |
| `create_page` | Build a single-file HTML page (no network) and open it, for dashboards and lessons | yes |
| `save_learning_plan` | Save a syllabus or schedule to the New Tab | yes |
| `save_widget`, `save_module` | Write a widget or a module into this folder | yes |

The dock also has `show_quiz` (Learning mode quizzes) and `read_attachment` (files the user attached).

Write workflow prompts as clear numbered steps, say what the final answer should look like, and give the workflow only the tools it needs.

## Step workflows (flows/*.flow.json)

Steps run in order as plain code; only `claude` and `extract` steps call Claude, so flows are fast and cheap. Each step has an `id`, and later steps use its output with `{{id}}`, `{{id.0.url}}`, `{{item.title}}` (inside `forEach`), `{{input}}` and `{{date}}`.

```json
{
  "name": "deep-dive",
  "title": "Deep dive",
  "description": "Reads the top results on a topic and writes a brief.",
  "input": "topic",
  "schedule": { "every": "day", "at": "08:00", "enabled": false, "input": "AI news" },
  "steps": [
    { "id": "results", "type": "search", "query": "{{input}}", "limit": 4 },
    { "id": "pages", "type": "forEach", "items": "results", "steps": [{ "id": "page", "type": "open", "url": "{{item.url}}" }] },
    { "id": "brief", "type": "claude", "prompt": "Write a brief on {{input}} from:
{{pages}}" },
    { "id": "doc", "type": "save", "as": "doc", "title": "{{input}}", "content": "{{brief}}" }
  ]
}
```

Step types: `search` (query, kind: all/shopping/videos, limit), `open` (url, chars), `claude` (prompt), `extract` (from, fields), `forEach` (items, limit, steps), `if` (value, op: contains/equals/below/above/empty/notEmpty, compare, then, else), `save` (as: doc/sheet, title, content), `notify` (title, body: in Prism, Windows and the phone), `track` (name, url or query, target).

## Skills (skills/*.md)

```markdown
---
name: fact-checker
title: Fact checker
description: Checks claims on a page against independent sources.
---
Instructions Claude follows when it uses this skill.
```

Only each skill's name and description go into Claude's prompt; Claude reads the body with `use_skill` when a task matches.

## Widgets

A widget is a folder in `widgets/` with:

- `index.html`: a self-contained page (inline CSS and JS). It runs in a sandboxed iframe: no access to Prism, no `localStorage`. It can fetch public APIs that allow cross-origin requests.
- `widget.json`: `{ "title": "Notes", "description": "A sticky note", "size": { "w": 1, "h": 2 } }`.

Prism posts the theme and the widget's saved data when it loads, and the widget can save data back:

```js
addEventListener('message', (e) => {
  const d = e.data || {}
  if (d.type === 'prism-init' || d.type === 'prism-theme') {
    for (const [k, v] of Object.entries(d.tokens || {})) document.documentElement.style.setProperty('--' + k, v)
  }
  if (d.type === 'prism-init') start(d.data) // null the first time
})
const save = (data) => parent.postMessage({ type: 'prism-save', data }, '*')
```

Use `var(--text)`, `var(--accent)` and the other tokens so widgets match every style. Keep the background transparent: the board draws the card. To show a new widget, add it to `home.board` in `layout.json`. The premade ones the user can add from Customize → Add a widget are good examples.

## Modules

A module changes how Prism looks and works without editing Prism itself. It's a folder in `modules/<id>/` with a `module.json`, and it's on when its id is in `settings.json` → `modules.enabled`.

```json
{
  "id": "solarized",
  "title": "Solarized",
  "description": "Solarized dark colors and rounder tabs",
  "author": "Claude",
  "version": "1.0",
  "tokens": { "accent": "#268bd2" },
  "css": "style.css",
  "workflows": "workflows",
  "widgets": "widgets",
  "searchShortcuts": { "yt": "https://www.youtube.com/results?search_query=%s" }
}
```

Every field after `version` is optional. `tokens` apply on top of the preset (the user's `theme.json` still wins). `css` is a stylesheet for Prism's interface: useful class names are `.tabstrip`, `.tab`, `.tab.active`, `.toolbar`, `.omnibar`, `.bookmarks`, `.bookmark`, `.dock`, `.home`, `.board-item`, `.page` and `.settings`. Keep module CSS to looks; don't hide approval prompts or the address bar. `workflows` and `widgets` are folders inside the module, in the same formats as above. Search shortcuts must be https URLs with `%s` for the query.
