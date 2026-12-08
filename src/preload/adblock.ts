// Runs in every frame of the user's browser profiles (registered by AdBlock.cosmetics in
// src/main/shields.ts), before the page's own scripts. It asks once, synchronously, for the filter
// lists' scriptlets that apply to this frame and runs them in the page's world, the way uBlock
// Origin does at document start. Once per frame, so hooks never stack.
import { ipcRenderer, webFrame } from 'electron'

if (/^https?:$/.test(location.protocol)) {
  const code: unknown = ipcRenderer.sendSync('adblock:scriptlets', location.href)
  if (typeof code === 'string' && code) void webFrame.executeJavaScript(code).catch(() => {})
}
