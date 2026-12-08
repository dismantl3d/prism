/** Build-time values electron-vite puts into the main process (from .env files, MAIN_VITE_ prefix). */
interface ImportMetaEnv {
  readonly MAIN_VITE_PRISM_API_URL?: string
  readonly MAIN_VITE_PRISM_FIREBASE_API_KEY?: string
  readonly MAIN_VITE_PRISM_FIREBASE_PROJECT_ID?: string
  readonly MAIN_VITE_PRISM_GOOGLE_CLIENT_ID?: string
  readonly MAIN_VITE_PRISM_GOOGLE_CLIENT_SECRET?: string
  /** '1' offers Claude.ai sign-in in a release build (only with Anthropic's approval). */
  readonly MAIN_VITE_PRISM_CLAUDE_LOGIN?: string
  /** Where release builds look for updates. */
  readonly MAIN_VITE_PRISM_UPDATE_URL?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
