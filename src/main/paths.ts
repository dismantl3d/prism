import { app } from 'electron'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

/** The user's customization folder: %USERPROFILE%\Prism */
export const configDir = (): string => process.env.PRISM_CONFIG_DIR || join(homedir(), 'Prism')

/** Defaults copied into the config folder on first run (presets, workflows, widgets, CLAUDE.md). */
export const defaultsDir = (): string =>
  app.isPackaged ? join(process.resourcesPath, 'defaults') : join(app.getAppPath(), 'resources', 'defaults')

export const preloadPath = (): string => join(here, '../preload/index.cjs')
/** Password and address autofill, loaded into the user's website tabs only. */
export const formsPreloadPath = (): string => join(here, '../preload/forms.cjs')
/** Reads Google's results as soon as the HTML is parsed, in Prism Search's hidden windows only. */
/** Ad-block scriptlets at document start, in every frame of the user's browser profiles. */
export const adblockPreloadPath = (): string => join(here, '../preload/adblock.cjs')
export const searchPreloadPath = (): string => join(here, '../preload/search.cjs')
export const rendererIndex = (): string => join(here, '../renderer/index.html')

/**
 * The Claude Code binary bundled with the Agent SDK. In a packaged build it lives in
 * app.asar.unpacked, because executables can't be spawned from inside an asar archive.
 */
export function bundledClaude(): string | undefined {
  try {
    const require = createRequire(import.meta.url)
    const pkg = require.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/package.json`)
    const exe = join(dirname(pkg), process.platform === 'win32' ? 'claude.exe' : 'claude')
    return exe.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1')
  } catch {
    return undefined
  }
}

/** Only override the SDK's own lookup when packaged; in development it finds the binary itself. */
export const claudeExecutable = (): string | undefined => (app.isPackaged ? bundledClaude() : undefined)
