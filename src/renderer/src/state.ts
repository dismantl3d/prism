import type { Attachment, PrismConfig, RunStats, UiPayload, WorkflowInfo } from '@shared/types'

/** Prompt workflows and step workflows together, for the search bar and New Tab chips. */
export function allWorkflows(config: PrismConfig): WorkflowInfo[] {
  const steps = config.flows
    .filter((f) => !config.workflows.some((w) => w.name === f.name))
    .map((f) => ({ name: f.name, title: f.title || f.name, description: f.description, input: f.input, tools: [], file: '', kind: 'flow' as const }))
  return [...config.workflows, ...steps]
}

export interface ToolChip {
  name: string
  detail: string
}

/** A search-bar question or workflow run, shown in the answer panel. */
export interface RunView {
  id: string
  title: string
  text: string
  tools: ToolChip[]
  ui: UiPayload[]
  running: boolean
  error?: string
  stats?: RunStats
  started: number
}

export interface DockMessage {
  role: 'user' | 'assistant'
  text: string
  tools: ToolChip[]
  done: boolean
  error?: string
  stats?: RunStats
  attachments?: Attachment[]
  ui?: UiPayload[]
  /** When Claude started on this reply (for the live timer). */
  started?: number
}

/**
 * Chips name the step, not its outcome: a chip appears when Claude asks for a tool, before the
 * user approves or denies it, so past tense ("Opened tab") would claim something that may not happen.
 */
export const TOOL_LABELS: Record<string, string> = {
  list_tabs: 'List tabs',
  read_page: 'Read page',
  screenshot: 'Screenshot',
  scroll: 'Scroll',
  page_resources: 'Inspect site files',
  read_source: 'Read source',
  use_workflow: 'Load workflow',
  search_google: 'Google search',
  open_tab: 'Open page',
  navigate: 'Go to page',
  go_back: 'Go back',
  close_tab: 'Close page',
  open_for_user: 'Show you a page',
  click: 'Click',
  type: 'Type',
  create_sheet: 'Make a sheet',
  edit_sheet: 'Edit sheet',
  replace_in_doc: 'Edit doc',
  read_slides: 'Read slides',
  edit_slides: 'Edit slides',
  edit_dashboard: 'Edit dashboard',
  mail_list: 'Check mail',
  mail_search: 'Search mail',
  mail_read: 'Read email',
  mail_open: 'Show email',
  mail_draft: 'Draft email',
  mail_send: 'Send email',
  mail_change: 'Change email',
  mail_add_task: 'Add task',
  create_doc: 'Write a doc',
  create_page: 'Build a page',
  show_quiz: 'Quiz',
  save_learning_plan: 'Save plan',
  save_widget: 'Save widget',
  save_module: 'Save module',
  read_attachment: 'Read attachment',
  shopping_search: 'Shop',
  set_shopping_view: 'Arrange picks',
  track_price: 'Track a price',
  list_trackers: 'Check trackers',
  list_flows: 'List workflows',
  run_flow: 'Run workflow',
  save_flow: 'Save workflow',
  use_skill: 'Use skill',
  save_skill: 'Save skill',
  check_site: 'Check site',
  bookmarks: 'Bookmarks',
  edit_bookmarks: 'Edit bookmarks',
  manage_tabs: 'Organize tabs',
  get_settings: 'Read settings',
  change_setting: 'Change setting',
  read_workflow: 'Read workflow',
  save_workflow: 'Save workflow',
  list_files: 'List files',
  edit_doc: 'Edit doc',
  new_tab_widgets: 'New Tab widgets',
  search_history: 'Search history',
  downloads: 'Downloads',
  virtual_browser: 'Virtual browser',
  send_alert: 'Send alert',
  list_modules: 'List modules',
  read_module: 'Read module',
  toggle_module: 'Switch module',
  check_widget: 'Check widget',
  arrange_widgets: 'Arrange widgets',
  request_tab_control: 'Ask to use your tab',
  release_tab_control: 'Give tab back',
  right_click: 'Right-click',
  press_key: 'Press key',
  hover: 'Hover',
  reload_tab: 'Reload',
  inspect_image: 'Look at image',
  page_media: 'Check audio and video',
  control_media: 'Control media'
}

/** "5.6 s · ≈ $0.002" (or "· 0.05 credits"): how long an answer took and roughly what it cost. */
export function formatStats(stats?: RunStats): string | null {
  if (!stats) return null
  const s = stats.seconds
  const parts = [s >= 90 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${s.toFixed(1)} s`]
  if (stats.credits !== undefined) {
    parts.push(stats.credits < 0.01 ? '< 0.01 credits' : `${stats.credits.toFixed(stats.credits < 1 ? 2 : 1)} credits`)
  } else if (stats.costUsd !== undefined) {
    parts.push(stats.costUsd < 0.001 ? '< $0.001' : `≈ $${stats.costUsd.toFixed(stats.costUsd < 0.1 ? 3 : 2)}`)
  }
  return parts.join(' · ')
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Site icons through Google's favicon service, for bookmarks and shortcuts that have no live tab. */
export function faviconFor(url: string, size = 32): string {
  const host = hostOf(url)
  return host && /^https?:/.test(url) ? `https://www.google.com/s2/favicons?domain=${host}&sz=${size}` : ''
}

export const formatBytes = (n?: number): string =>
  n === undefined ? '' : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n > 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`
