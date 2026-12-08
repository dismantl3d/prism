// Every Prism service (prism:// page or app) in one list, for the New Tab launcher, search-bar
// suggestions and the command palette. Keep it in step with INTERNAL_PAGES in omnibox.ts and the
// routes in the renderer's App.tsx.

export type ServiceGroup = 'Apps' | 'Claude' | 'Browser'

/** Something a service can make with one click (New doc, New sheet…). */
export type ServiceCreate = 'doc' | 'sheet' | 'slides' | 'project' | 'mail' | 'event'

export interface PrismService {
  id: string
  title: string
  description: string
  /** Where it opens. Empty for services that are an action rather than a page. */
  url: string
  group: ServiceGroup
  /** Extra words people might type for it. */
  keywords: string
  /** Shown first in the New Tab launcher. */
  primary?: boolean
  /** A "New …" shortcut next to it. */
  create?: { kind: ServiceCreate; label: string }
  /** Not a page: something the shell does (open the dock, start the tour). */
  action?: 'dock' | 'tutorial' | 'palette' | 'pdf'
}

export const SERVICES: PrismService[] = [
  { id: 'smartbox', title: 'SmartBox', description: 'Email sorted by what needs you, with a Claude agent', url: 'prism://smartbox', group: 'Apps', keywords: 'mail email gmail inbox outlook', primary: true, create: { kind: 'mail', label: 'New email' } },
  { id: 'calendar', title: 'Calendar', description: 'Your schedule, with events Claude finds in your email', url: 'prism://calendar', group: 'Apps', keywords: 'calendar schedule events appointments meetings google calendar agenda', primary: true, create: { kind: 'event', label: 'New event' } },
  { id: 'pdf', title: 'PDF viewer', description: 'Open a PDF to mark up, fill in and ask Claude about', url: '', group: 'Apps', keywords: 'pdf document form fill sign annotate highlight', action: 'pdf' },
  { id: 'runnit', title: 'Runnit', description: 'Code editor that runs your projects', url: 'prism://runnit', group: 'Apps', keywords: 'code editor ide programming python javascript terminal', primary: true, create: { kind: 'project', label: 'New project' } },
  { id: 'docs', title: 'Docs', description: 'Documents with formatting, images and PDF export', url: 'prism://briefcase/docs', group: 'Apps', keywords: 'document writer word text', primary: true, create: { kind: 'doc', label: 'New doc' } },
  { id: 'sheets', title: 'Sheets', description: 'Spreadsheets with charts and CSV', url: 'prism://briefcase/sheets', group: 'Apps', keywords: 'spreadsheet excel table chart csv', primary: true, create: { kind: 'sheet', label: 'New sheet' } },
  { id: 'slides', title: 'Slides', description: 'Presentations', url: 'prism://briefcase/slides', group: 'Apps', keywords: 'presentation deck powerpoint', primary: true, create: { kind: 'slides', label: 'New presentation' } },
  { id: 'briefcase', title: 'Briefcase', description: 'All your files, docs, sheets and projects', url: 'prism://briefcase', group: 'Apps', keywords: 'files drive storage folder', primary: true },
  { id: 'pages', title: 'Pages Claude built', description: 'Dashboards, lessons and other pages', url: 'prism://briefcase/pages', group: 'Apps', keywords: 'dashboard html interactive' },
  { id: 'dock', title: 'Claude dock', description: 'Chat with Claude beside any page', url: '', group: 'Claude', keywords: 'chat assistant ask ai', action: 'dock' },
  { id: 'hub', title: 'Prism Dashboard', description: 'What needs you, a chat with Claude, workflows and more', url: 'prism://hub', group: 'Claude', keywords: 'hub home overview tasks automation claude chat' },
  { id: 'workflows', title: 'Workflows', description: 'Saved routines you run with /name', url: 'prism://hub/workflows', group: 'Claude', keywords: 'automation flows schedule routines' },
  { id: 'skills', title: 'Skills', description: 'Instructions Claude follows for certain tasks', url: 'prism://hub/skills', group: 'Claude', keywords: 'instructions abilities' },
  { id: 'tracking', title: 'Price tracking', description: 'Price trackers and site checks', url: 'prism://hub/tracking', group: 'Claude', keywords: 'price tracker alerts watch deals' },
  { id: 'learning', title: 'Learning', description: 'Study plans and lessons', url: 'prism://hub/learning', group: 'Claude', keywords: 'learn study lessons quiz syllabus' },
  { id: 'tools', title: 'Claude tools', description: 'Turn tools on or off, and auto-approve them', url: 'prism://hub/tools', group: 'Claude', keywords: 'permissions approve tools' },
  { id: 'store', title: 'Prism Store', description: 'Themes, styles, widgets and workflows', url: 'prism://store', group: 'Browser', keywords: 'modules themes extensions add-ons widgets' },
  { id: 'settings', title: 'Settings', description: 'Profile, privacy, search and more', url: 'prism://settings', group: 'Browser', keywords: 'preferences options configuration' },
  { id: 'history', title: 'History', description: 'Pages you visited and questions you asked', url: 'prism://history', group: 'Browser', keywords: 'visited recent' },
  { id: 'passwords', title: 'Password manager', description: 'Saved passwords and addresses, opened with Windows Hello', url: 'prism://passwords', group: 'Browser', keywords: 'passwords logins addresses autofill vault' },
  { id: 'spaces', title: 'Virtual browsers', description: 'Separate browsers with their own sign-ins', url: 'prism://spaces', group: 'Browser', keywords: 'profiles spaces containers work school' },
  { id: 'downloads', title: 'Downloads', description: 'Files you downloaded, checked for danger', url: 'prism://downloads', group: 'Browser', keywords: 'files saved' },
  { id: 'security', title: 'Security', description: 'Site protection, passwords and permissions', url: 'prism://security', group: 'Browser', keywords: 'privacy shields ads trackers passwords' },
  { id: 'safety', title: 'Check a file', description: 'Scan a file before you open it', url: 'prism://safety', group: 'Browser', keywords: 'virus scan malware defender' },
  { id: 'welcome', title: 'Welcome', description: 'What Prism can do', url: 'prism://welcome', group: 'Browser', keywords: 'intro getting started help' },
  { id: 'tutorial', title: 'Interactive tutorial', description: 'A hands-on tour of Prism', url: '', group: 'Browser', keywords: 'tour help learn prism', action: 'tutorial' },
  { id: 'palette', title: 'Command palette', description: 'Every action, by name (Ctrl+K)', url: '', group: 'Browser', keywords: 'commands actions keyboard', action: 'palette' }
]

/** Settings sections, so "settings privacy" can go straight there. */
export const SETTINGS_SECTIONS: { id: string; title: string; keywords: string }[] = [
  { id: 'you', title: 'You and Claude', keywords: 'profile tone personality instructions permissions' },
  { id: 'claude', title: 'Claude account', keywords: 'sign in api key model' },
  { id: 'google', title: 'Google account', keywords: 'gmail drive connect' },
  { id: 'passwords', title: 'Passwords and autofill', keywords: 'logins addresses import export csv' },
  { id: 'security', title: 'Security', keywords: 'cookies permissions privacy history suggestions tracking' },
  { id: 'import', title: 'Move from Chrome', keywords: 'import bookmarks' },
  { id: 'appearance', title: 'Appearance', keywords: 'theme style colors dark' },
  { id: 'tabs', title: 'Tabs and startup', keywords: 'restore sleep' },
  { id: 'search', title: 'Search engine', keywords: 'google prism bing duckduckgo yahoo' },
  { id: 'notify', title: 'Alerts and phone', keywords: 'notifications ntfy' },
  { id: 'sync', title: 'Sync and updates', keywords: 'drive backup' },
  { id: 'extend', title: 'Apps, workflows and modules', keywords: 'smartbox gmail runnit completions' },
  { id: 'connect', title: 'Claude Code and Desktop', keywords: 'mcp' },
  { id: 'shortcuts', title: 'Keyboard shortcuts', keywords: 'keys hotkeys' },
  { id: 'advanced', title: 'Prism folder', keywords: 'files config' }
]

/** Briefcase views a URL can open: prism://briefcase/<view>. */
export const BRIEFCASE_VIEWS: Record<string, 'doc' | 'sheet' | 'slides' | 'project' | 'page' | 'file'> = {
  docs: 'doc',
  sheets: 'sheet',
  slides: 'slides',
  projects: 'project',
  pages: 'page',
  files: 'file'
}

/**
 * How well `q` matches a service: 0 = not at all. Every word must appear somewhere; a title that
 * starts with the query ranks highest.
 */
export function matchService(s: { title: string; description?: string; keywords?: string }, q: string): number {
  const query = q.trim().toLowerCase()
  if (!query) return 0
  const title = s.title.toLowerCase()
  const hay = `${title} ${s.keywords ?? ''} ${s.description ?? ''}`.toLowerCase()
  const words = query.split(/\s+/)
  if (!words.every((w) => hay.includes(w))) return 0
  if (title.startsWith(query)) return 3
  if (title.split(/\s+/).some((w) => w.startsWith(words[0]))) return 2
  return 1
}

/**
 * Gmail in a tab → SmartBox: the inbox and message links open SmartBox, and a Gmail compose link
 * (view=cm) opens SmartBox's compose window with the same fields. Downloads and other Gmail
 * pages (attachments, print views) are left alone. Returns null for anything that isn't Gmail.
 */
export function gmailToSmartbox(url: string): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (!/^https?:$/.test(u.protocol) || u.hostname !== 'mail.google.com') return null
  if (u.pathname !== '/' && !/^\/(mail|a)(\/|$)/.test(u.pathname)) return null
  const view = u.searchParams.get('view')
  const back = `url=${encodeURIComponent(url)}`
  if (view === 'cm') {
    const p = new URLSearchParams({ compose: '1', from: 'gmail' })
    for (const [k, to] of [['to', 'to'], ['cc', 'cc'], ['su', 'su'], ['body', 'body']]) {
      const v = u.searchParams.get(k)
      if (v) p.set(to, v.slice(0, 4000))
    }
    return `prism://smartbox?${p.toString()}&${back}`
  }
  if (view || u.searchParams.has('attid') || /^\/mail\/(u\/\d+\/)?(feed|mu|ig)\b/.test(u.pathname)) return null
  return `prism://smartbox?from=gmail&${back}`
}
