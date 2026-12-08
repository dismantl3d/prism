/**
 * How to use Prism, for Claude: the dock answers "how do I…" questions from this with exact menu
 * names and steps (the prism_help tool). Keep it in sync with the UI when features change.
 */
export interface GuideSection {
  id: string
  title: string
  keywords: string
  body: string
}

export const GUIDE: GuideSection[] = [
  {
    id: 'calendar',
    title: 'Calendar',
    keywords: 'calendar events schedule appointment meeting reminder google calendar add event email day week month',
    body: `- Open: the 3×3 dots on New Tab → Calendar, or prism://calendar. Day, Week and Month views; Today and the arrows move around; the small month on the left jumps to a date.
- Add an event: Create, or click an empty time (double-click a day in Month view). Set the title, time or All day, location, notes and a reminder. Click an event to change or delete it.
- From your email: when an email mentions an appointment, meeting, reservation or deadline, Claude suggests it under "From your email" on the left. Add puts it on the calendar, Edit first lets you change it, Email opens the email. In SmartBox, an open email's "Add to calendar" button does the same for that email.
- Claude can add, move and list events for you from the dock ("add dentist Tuesday 3pm"), and the Calendar's Claude menu has "What does my week look like?", "Find events in my email" and "Find a free time".
- Events stay on this computer until you choose Connect Google Calendar (needs Google set up in Settings → Google account); then Prism shows and edits your Google Calendar. Reminders pop up as Windows notifications (and on your phone if set up).`
  },
  {
    id: 'pdf',
    title: 'PDF viewer',
    keywords: 'pdf viewer annotate highlight draw shapes text fill form blanks sign save download summarize',
    body: `- PDFs you open from the web or from this computer open in Prism's PDF viewer (turn it off in Settings → Apps, workflows and modules → Open PDFs in Prism's PDF viewer). The 3×3 dots → PDF viewer, or Open in the viewer, opens a file.
- Tools along the top: Select (move and delete marks), Text (click to type; size and bold), Draw, Highlight, Rectangle, Ellipse, Line and Arrow, with colors. Ctrl+Z / Ctrl+Y undo and redo, Delete removes the selected mark.
- Forms: fill-in boxes and "Name: ______" blanks are ready to type into. Claude → "Fill in what you know about me" fills what it knows from your profile (never passwords, card or bank numbers, ID numbers or signatures) and tells you what's left.
- Claude → Summarize, Key dates and deadlines, Explain it simply, or ask anything about the PDF.
- Save (Ctrl+S) writes a new PDF with your filled-in fields, text, drawings and highlights.`
  },
  {
    id: 'smartbox-learning',
    title: 'How SmartBox learns your priorities',
    keywords: 'smartbox learn priority score critical important habits adjust points reset',
    body: `- SmartBox watches what you do with each email: opened (and how fast), answered, finished in the Action Center, or archived without opening. About once a day Claude looks at the pattern and raises or lowers the priority of that kind of email or that sender, so what you always ignore stops showing as urgent and what you always act on fast rises.
- Each changed email says why in "Why this priority?" ("Learned from your habits: …").
- SmartBox settings (gear) → "Learn from how I handle email": turn it off, see every change with its reason, Learn now, Reset changes, or Forget history. It stays on this computer.`
  },
  {
    id: 'chats',
    title: 'Claude chats and folders',
    keywords: 'chats folders dock history session new chat app',
    body: `- Each Prism app keeps its own Claude chats: the first time you use Claude from SmartBox, Runnit, Docs, Sheets, Slides, Calendar, a PDF or Prism Dashboard, a chat starts in a folder named after that app. Each tab (each doc, each PDF) is its own chat; going back to that tab continues it.
- Chats you start in the dock itself are under Chats. Open the Chats list in the dock to see the folders.`
  },
  {
    id: 'claude-in-apps',
    title: 'Claude in Docs, Sheets, Slides and Runnit',
    keywords: 'claude button rewrite improve shorten grammar summarize fill clean cells totals speaker notes slides refactor quick actions edit',
    body: `- Each app has a Claude button at the top. Its menu has one-click actions; Claude does them in the dock and asks before changing the file (or just does it in Auto mode). The change shows up in the open file right away, and Ctrl+Z undoes it.
- Docs: select text first to work on just that part (otherwise the whole doc): Improve writing, Fix spelling and grammar, Make shorter or longer, Simpler language, More professional, Summarize at the top, List action items, Continue writing, Translate.
- Sheets: select cells, then Clean up selected cells, Fill the selection… (say what to fill, e.g. "sentiment of column C"), Add a totals row, or Analyze.
- Slides: Speaker notes for this slide or every slide, Tighten this slide's text, Draft the next slide, Slides from a topic, Review the deck.
- Runnit: Explain, Find and fix bugs, Refactor, Add comments, Write tests (on the selected code, or the open file).
- "Ask Claude something else…" opens the dock with a message started about what's open.`
  },
  {
    id: 'dashboard',
    title: 'Prism Dashboard',
    keywords: 'dashboard hub home overview needs you tasks deadlines claude chat customize cards workflows skills tracking learning tools',
    body: `- Open it with the house button next to the Claude button in the toolbar, from New Tab's bottom-right buttons, or prism://hub. (It used to be called Claude hub.)
- Dashboard tab: what needs you now. Needs you (urgent email from SmartBox), Tasks (check them off here), Coming up (deadlines this week), Prices and alerts, Learning and Workflows. Click a row to open it.
- Customize (top right of the dashboard): move cards up or down, hide built-in cards (bring them back from the Hidden list), or remove cards you added.
- Add your own cards: type in "Ask Claude to add something" (e.g. "today's weather in Austin", "my reading goal"). Claude adds a card; ones that should stay current run a small workflow and refresh every few minutes.
- Claude tab: a full-size chat with Claude. On the other tabs, the round Claude button at the bottom left opens the chat over the dashboard.
- Skills: everything you run with a slash (/sum, /research…). Run one, edit it, or make a new one (New skill writes it in a small editor; Ask Claude to make one).
- Workflows: the ones that run on their own on a schedule (every morning, every hour…).
- Tracking (price trackers and alerts), Learning (study plans) and Claude Tool Permissions (turn Claude's tools on or off, and choose which run without asking).`
  },
  {
    id: 'newtab',
    title: 'New Tab page and widgets',
    keywords: 'new tab home widgets customize move resize drag waffle apps services grid launcher',
    body: `- The 3×3 dots at the top right open every Prism service (SmartBox, Runnit, Docs, Sheets, Slides, Briefcase, Prism Dashboard, Settings, Store…). Type to filter, Enter opens the first match, "+ New …" makes a new item.
- Workflow chips sit above the search box. The buttons at the bottom right are Prism Dashboard, Prism Store and Customize widgets (hover for their names).
- Customize widgets (pencil button): drag a widget by its title bar to anywhere on the board, drag its corner to resize it. Widgets snap to a grid and never overlap; a red outline means there's no room there. With the keyboard: focus the grip and use the arrow keys to move, or the corner button to resize. Add a widget opens the library, or describe one for Claude to build.
- Click the check button when you're done.`
  },
  {
    id: 'basics',
    title: 'Getting around',
    keywords: 'search bar omnibox address url command palette menu tabs basics start',
    body: `- The search bar (Ctrl+L): type a web address, or words to search with Prism Search. Start with \`>\` to ask Claude a quick question (including how to use Prism), or \`/\` to run a workflow.
- Suggestions appear as you type: open tabs (Switch to this tab), Prism apps and Settings pages, bookmarks, history (only while history is on), workflows, Google's suggestions and "Ask Claude". ↑↓ choose, Enter opens, Tab fills in, Esc closes. Google's suggestions can be turned off in Settings → Security → Privacy → Search suggestions from Google.
- Toolbar, right side: the house button opens Prism Dashboard; the Claude button (Ctrl+Space) opens the dock.
- Command palette (Ctrl+K): jump to any Prism page or action by typing its name.
- The ⋮ menu (top right) has New tab, New split view, New virtual browser, Security, History, Bookmarks, Downloads, Briefcase, SmartBox, Runnit, Create (New sheet, doc, presentation, code project), Zoom, Vertical tabs, Command palette, Prism Dashboard, Check a file and Prism Store.
- Settings: ⋮ → Settings, or prism://settings. There's a search box at the top of Settings.
- Prism pages: prism://home (New Tab), prism://briefcase, prism://runnit, prism://smartbox, prism://hub (Prism Dashboard), prism://store, prism://downloads, prism://history.`
  },
  {
    id: 'dock',
    title: 'The Claude dock',
    keywords: 'dock claude chat sidebar panel attach files folders chats learn mode auto manual permissions approvals',
    body: `- Open or close it with Ctrl+Space, or the Claude button in the toolbar. It's the place for longer questions, research and anything that takes several steps.
- Collapse it with the » button in its header: it shrinks to a slim rail and Claude keeps working (the rail says Working). Click the rail or the Claude button to expand it again.
- It's the one Claude for every Prism app: each app's Claude button (SmartBox, Runnit, Docs, Sheets, Slides) opens the dock about what you have open. Claude can read and work with your email (SmartBox), Runnit projects and docs from there.
- The same conversation is also in Prism Dashboard → Chat with Claude, full size.
- Chats: start a new chat or reopen an old one from the Chats list in the dock.
- Attach files or whole folders with the paperclip, or drag them into the dock. Images and PDFs work too.
- Modes: Chat, or Learn (Claude teaches step by step, quizzes you, and can make a study plan for your New Tab).
- Permissions: the Manual / Auto switch in the dock header. Manual asks before every action (opening pages, clicking, saving files). Auto lets Claude work without asking, but it still asks before deleting things, running terminal commands, sending messages or taking control of your tab. Change it any time; Settings → You and Claude has the same switch.
- The search bar (\`>\` question) is for quick answers. Bigger questions belong in the dock.`
  },
  {
    id: 'lens',
    title: 'Ask about part of the screen (Lens)',
    keywords: 'lens screenshot region screen capture ctrl shift space image',
    body: `1. Press Ctrl+Shift+Space (or right-click a page → Ask Claude about part of the screen).
2. Drag a box around what you want to ask about.
3. Type your question in the box that appears and press Enter. Esc cancels.`
  },
  {
    id: 'google',
    title: 'Connect your Google account (Drive, Gmail, sync)',
    keywords: 'google connect drive gmail sign in oauth client id secret cloud console test user api enable not secure blocked sync',
    body: `Prism connects to Google with your own free Google Cloud "app" (one-time setup, about 10 minutes):
1. Go to console.cloud.google.com and create a project (any name).
2. Turn on the APIs you'll use: Google Drive API (Briefcase), Google Slides API (Presentation import), Gmail API (SmartBox). Search each in APIs & Services → Library and press Enable.
3. Google Auth Platform → Branding: fill in an app name and your email. Audience: choose External, then under Test users add your own Google address.
4. Google Auth Platform → Data Access: add the scopes Prism asks for (Drive read-only; for SmartBox also gmail.modify).
5. Google Auth Platform → Clients → Create client → Application type "Desktop app". Copy the Client ID and Client secret.
6. In Prism: Settings → Google account → "One-time setup: add your Google OAuth client", paste both, press Save. (The secret is stored encrypted, not in your Prism folder.)
7. Press Connect with Google. Google's page opens in your normal browser (not a Prism tab): sign in, allow access, then come back to Prism.
Troubleshooting:
- Settings → Google account → Connection check shows exactly what's wrong, with links to fix it (for example an API that's turned off).
- "Access denied": your account isn't a test user, or a scope is missing from Data Access.
- While your Google app is in Testing, Google ends access after 7 days. Prism then shows Reconnect; press it.
- The setup pages open in your normal browser because Google blocks sign-in inside embedded browsers.
Signing in to Google websites inside Prism tabs is separate: Settings → Google account → "Sign in to Google in Prism tabs" helps, but Google may still refuse ("This browser or app may not be secure"). If it does, use the "Open in your browser" button.`
  },
  {
    id: 'briefcase',
    title: 'Briefcase (your files)',
    keywords: 'briefcase files folders drive transfer import upload documents storage organize',
    body: `- Open it from the ⋮ menu → Briefcase, or prism://briefcase. It holds your sheets, docs, presentations, code projects, pages Claude made, and files from Drive or your computer.
- Left side: All, Recent, Starred, From Drive, by type, and your own folders (New → Folder). Drag items onto a folder to file them.
- Bring files from Drive: press From Drive (needs Google connected), pick files (Select all picks every file shown), then Transfer. Google Docs become Prism docs, Sheets become sheets, Slides become presentations, other files are copied.
- From your computer: drag files onto Briefcase, or New → Upload.
- Click a file to open it: Prism shows images, PDFs, video, audio and text itself.
- Briefcase keeps up with your Drive on its own: new Docs, Sheets, Slides and files up to 25 MB come in every half hour (turn off in Settings → Apps, workflows and modules → Keep Briefcase in sync with Google Drive).`
  },
  {
    id: 'runnit',
    title: 'Runnit (code editor, runner and terminal)',
    keywords: 'runnit code editor program run compile terminal python javascript project ide languages install npm folder upload download zip ai suggestions',
    body: `- Open: ⋮ → Runnit, or prism://runnit. New project → pick a language. Projects live in your Briefcase.
- Explorer (left): folders and files. Right-click for New file, New folder, Upload files or a folder, Rename, Download (folders as .zip), Delete (to the Recycle Bin), Run this file, Make it the main file, Extract a .zip. Drag files in from your desktop, or drag inside the tree to move them.
- Run: F5 or the Run button runs the main file. Programs run in a real terminal, so when one asks for input, type in the Output panel. Stop ends it.
- Terminal: the + in the bottom panel opens PowerShell, Command Prompt, Git Bash or WSL in the project folder (Ctrl+\` shows or hides the panel). It's your real computer, not a sandbox.
- Project settings (gear): set the main file, or a run command like \`npm start\` or \`python -m app\`.
- Web projects (HTML/CSS/JS) show a live Preview that refreshes as you save; console.log goes to the Console tab.
- AI suggestions: grey text appears when you pause typing; Tab accepts all of it, Ctrl+Right takes one word, Esc dismisses, Alt+\\ asks on demand. Turn it off with the "AI suggestions" checkbox or Settings → Apps, workflows and modules → AI code suggestions in Runnit.
- Claude (the Claude button, Ctrl+Shift+I): opens the Claude dock about this project; Claude reads, edits and runs its files there. "Fix with Claude" appears after a failed run and sends the error to the dock; right-click a file → Ask Claude about this.
- A language marked "not installed" needs its toolchain installed on the computer (Runnit links to it); press Check again afterwards.`
  },
  {
    id: 'smartbox',
    title: 'SmartBox (email)',
    keywords: 'smartbox email mail gmail inbox outlook imap compose send priority spam filtered tasks action',
    body: `- Open: ⋮ → SmartBox, or prism://smartbox.
- Connect: Gmail through your Google account (needs the Gmail API and the gmail.modify scope in your Google Cloud app; see "Connect your Google account"), or Outlook, Yahoo, iCloud and others with an app password from your email provider.
- Inbox has Primary, Promotions, Social and Updates tabs, like Gmail. Each email gets a priority (Critical, High, Medium, Low): deadlines soon, schools, officials and people you mark VIP rank higher; promotions lower.
- Action Center (left menu, target icon): Critical now at the top (reply, add to tasks or mark done), the To do list on the left (everything your email asks of you plus your tasks, highest priority first), and on the right "What's going on" (a Today / This week summary), emails to be careful with, and deadlines coming up.
- Claude: the Claude button (top bar) or "Ask Claude" / "Draft a reply" on an email open the Claude dock. Claude can list, search and read your mail, summarize, triage and draft replies there. Drafts appear as a card with "Review in SmartBox"; Claude only sends when you ask, and Prism shows you the whole email to approve every time.
- Going to mail.google.com opens SmartBox instead ("Open Gmail instead" on the banner, or turn it off in Settings → Apps, workflows and modules → Open Gmail in SmartBox).
- Ads, newsletters and spam go to Filtered. Open one and choose Not junk to move it back.
- Open an email for Summary, Suggest replies, Add task, and Reply / Forward. Compose has "Help me write" (Claude drafts from your notes) and tone buttons.
- Settings (gear, bottom left): AI on/off, alerts for critical mail, VIP and muted senders, images, disconnect.`
  },
  {
    id: 'presentation',
    title: 'Presentation (slides)',
    keywords: 'presentation slides deck powerpoint google slides present export pdf',
    body: `- New: ⋮ → Create → New presentation, or ask Claude to make a deck on a topic.
- Import Google Slides: Briefcase → From Drive → pick the presentation → Transfer.
- Edit: add text, shapes and images from the toolbar; drag to move, handles to resize; the panel on the right formats the selection. Drag thumbnails to reorder slides.
- Present full screen with Present (arrow keys move, Esc exits). Export PDF saves the deck.`
  },
  {
    id: 'docs-sheets',
    title: 'Sheets and docs',
    keywords: 'sheet spreadsheet doc document create export csv pdf chart table',
    body: `- New: ⋮ → Create → New sheet / New doc, or ask Claude ("make a sheet of…", "write a doc about…").
- Sheets: select cells to format, add or delete rows and columns, merge cells, fonts and colors; download as CSV.
- Docs: text formatting, images and shapes; export as PDF.
- /extract in the search bar turns the page you're on into a chart, sheet or dashboard.`
  },
  {
    id: 'newtab',
    title: 'New Tab, widgets, Store and modules',
    keywords: 'new tab home widgets customize store modules themes layout wallpaper',
    body: `- New Tab (Ctrl+T) shows your widgets. Press Customize to add, remove, move and resize them, or pick from the premade library.
- Ask Claude for a custom widget ("make a widget that shows…"). Claude asks before changing your layout.
- Prism Store (bottom of New Tab, or ⋮ → Prism Store) has modules: themes and add-ons that change how Prism looks and works. "Your Modules" lists what you installed; Claude can also make modules.
- Appearance: Settings → Appearance for themes and colors.`
  },
  {
    id: 'search',
    title: 'Prism Search and Rosa (shopping)',
    keywords: 'prism search engine google results images videos shopping rosa stylist personalize',
    body: `- Searches use Prism Search: Google's results with an AI overview, plus All, Images, Videos, Short videos and Shopping tabs.
- Shopping has Rosa, a shopping stylist: tell her your budget, style, colors, sizes or brands (you can add a photo) and she reshapes the results.
- Personalized results use your history only if you allow it: Settings → Security → Privacy. Settings → Search engine changes the engine: Prism Search, Google, Bing, DuckDuckGo or Yahoo.`
  },
  {
    id: 'tabs-split',
    title: 'Tabs, split view and virtual browsers',
    keywords: 'tabs split screen view vertical tabs group virtual browser space throwaway incognito profile',
    body: `- Split view: right-click a tab → Split Screen With This Tab (or ⋮ → New split view). Right-click → Exit Split Screen to undo.
- Tab groups: right-click a tab → Add Tab to New Group. Vertical tabs: ⋮ → Vertical tabs.
- Virtual browsers are separate browser profiles (own cookies and sign-ins): ⋮ → New virtual browser. "Throwaway" forgets everything when closed. Manage them on the Virtual browsers page: ⋮ → New virtual browser → Manage virtual browsers, or Settings → Virtual browsers (bottom of the list), or prism://spaces.`
  },
  {
    id: 'claude-control',
    title: 'Letting Claude use web pages',
    keywords: 'control tab click type automate browser agent watch screen take back control permission',
    body: `- Claude browses in its own hidden browser by default. Watch it live from the dock (the "Claude's screen" view shows each step and what it sees; Stop ends it).
- To work in one of your tabs (for example where you're signed in), Claude asks for that tab. A banner shows while it has control; press Take back control any time.
- Claude never types passwords or payment details and won't buy, send or post without asking.`
  },
  {
    id: 'claude-account',
    title: 'Claude account and settings',
    keywords: 'claude account sign in login api key model tone length personality instructions profile',
    body: `- Sign in: Settings → Claude account (uses your Claude subscription), or add an API key there instead.
- Settings → You and Claude: answer length and tone, your own instructions for Claude, the profile Claude may use, and the Manual / Auto permission mode.
- Prism Dashboard (⋮ → Prism Dashboard): Overview, Workflows, Skills, Tracking (price trackers), Learning, and Tools (turn individual Claude tools off or let them run without asking).`
  },
  {
    id: 'workflows',
    title: 'Workflows, trackers and alerts',
    keywords: 'workflow flow skill schedule automate tracker price alert notification phone ntfy',
    body: `- Workflows are saved tasks Claude runs (type \`/\` in the search bar). Make or edit them in Prism Dashboard → Workflows, or ask Claude to save one.
- Price trackers: ask Claude to track a product, or use Prism Dashboard → Tracking.
- Alerts: Settings → Alerts and phone. To get them on your phone, install the free ntfy app, subscribe to a private topic name, and enter it under "Send to my phone".`
  },
  {
    id: 'privacy',
    title: 'Privacy, security, passwords and history',
    keywords: 'privacy security ads blocker https cookies permissions passwords autofill history tracking downloads check file',
    body: `- Settings → Security: ad and tracker blocking, dangerous-site warnings, Privacy (history, profile, search suggestions), HTTPS-first, third-party cookies, Password checkup, and per-site permissions and data.
- Password checkup (Settings → Security): Check for leaked passwords, then open Leaked, Reused or Weak to see which sites, with Go to site.
- Settings → Passwords and autofill: the save and autofill switches, Import passwords (a CSV, e.g. exported from Chrome) and Export passwords.
- The password manager (⋮ → Passwords, or prism://passwords) holds your saved passwords and addresses. It opens only after Windows Hello (your computer's PIN, fingerprint or face) and locks itself after a few minutes; Lock closes it right away.
- History is off unless you turn it on: Settings → Security → Privacy. Open it from ⋮ → History, or Ctrl+H.
- Downloads: Ctrl+J. Check a file (⋮) scans a file before you open it.`
  },
  {
    id: 'appearance',
    title: 'Appearance, themes and colors',
    keywords: 'appearance theme colors color picker dark light preset accent style modules look',
    body: `- Settings → Appearance → Presets: light and dark themes (Classic, Minimal, Ocean, Forest, Rose, Lavender, Sunset, Dark Glass, Midnight, Ember, Emerald, Graphite).
- Your own color: pick a swatch or any color with the rainbow circle, then Light or Dark. Prism uses it for buttons, links and highlights, and shades of it for the top bar, menus and borders. Picking a preset again goes back.
- Modules change the look further (themes, fonts, tab styles, wallpapers): get them in the Prism Store, or ask Claude to make one. Every color and font is also in theme.json (Open theme.json).`
  },
  {
    id: 'sync',
    title: 'Sync and backups',
    keywords: 'sync backup computers devices passphrase drive restore',
    body: `- Settings → Sync and updates. Sync keeps settings, bookmarks, workflows and widgets the same on your computers, encrypted with a passphrase you choose, through a private folder in your Google Drive.
- It needs your Google account connected (Settings → Google account) and the same passphrase on every computer. Prism can't recover a lost passphrase.`
  },
  {
    id: 'external',
    title: 'Use Prism from Claude Code or Claude Desktop',
    keywords: 'mcp claude code desktop external connect tools',
    body: `- Settings → Claude Code and Desktop turns on Prism's browser tools for Claude Code and Claude Desktop, and shows the exact command or config to add.`
  },
  {
    id: 'reader',
    title: 'Reading mode, zoom and developer tools',
    keywords: 'reader reading mode read aloud zoom devtools inspect source developer',
    body: `- Reading mode: Alt+R (also reads aloud). Zoom: Ctrl+= / Ctrl+- / Ctrl+0.
- Developer tools: F12 or right-click → Inspect (opens docked inside the page). View page source from the right-click menu.
- "Review this website with Claude" (right-click) checks a site's files, speed and errors.`
  },
  {
    id: 'shortcuts',
    title: 'Keyboard shortcuts',
    keywords: 'keyboard shortcuts keys hotkeys',
    body: `Ctrl+Space dock · Ctrl+Shift+Space Lens · Ctrl+L search bar · Ctrl+K command palette · Ctrl+T new tab · Ctrl+W close tab · Ctrl+Tab next tab · Ctrl+D bookmark · Ctrl+Shift+B bookmarks bar · Ctrl+H history · Ctrl+J downloads · Alt+R reading mode · Alt+← / Alt+→ back / forward · Ctrl+R or F5 reload · F12 developer tools. In Runnit: F5 run, Ctrl+S save, Ctrl+\` terminal panel, Ctrl+Shift+I Claude panel, Tab accepts an AI suggestion. All shortcuts: Settings → Keyboard shortcuts.`
  },
  {
    id: 'reset',
    title: 'Reset or troubleshoot Prism',
    keywords: 'reset broken fix problem crash slow clear data fresh start',
    body: `- A Prism page shows "This page hit a problem": press Try again. The rest of Prism keeps working.
- Clear one site's data: Settings → Security → Cookies and site data.
- Settings → Prism folder → Reset everything returns Prism to a fresh install (keeps your Claude connection). It erases all data and settings.`
  }
]

/** The sections that match a question (best first), or the table of contents. */
export function lookup(question: string): string {
  const words = question.toLowerCase().split(/[^a-z0-9#+]+/).filter((w) => w.length > 2)
  if (!words.length) return `Prism help topics: ${GUIDE.map((s) => s.title).join('; ')}.`
  const scored = GUIDE.map((s) => {
    const hay = `${s.title} ${s.keywords}`.toLowerCase()
    const body = s.body.toLowerCase()
    const score = words.reduce((n, w) => n + (hay.includes(w) ? 3 : 0) + (body.includes(w) ? 1 : 0), 0)
    return { s, score }
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
  if (!scored.length) return `No exact match. Prism help topics: ${GUIDE.map((s) => s.title).join('; ')}.`
  return scored.map(({ s }) => `## ${s.title}\n${s.body}`).join('\n\n')
}
