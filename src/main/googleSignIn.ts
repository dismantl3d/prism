/**
 * Google sign-in in Prism's own tabs.
 *
 * Google refuses to sign anyone in from embedded browsers ("Couldn't sign you in. This browser or
 * app may not be secure"). Its sign-in page decides that at the email step, and the deciding
 * difference between Prism and Chrome is the Chrome-only part of `window.chrome`: Electron ships
 * an empty `window.chrome`, while every Chrome tab has `chrome.loadTimes`, `chrome.csi` and
 * `chrome.app`. Tested against accounts.google.com (Electron 45 / Chromium 156):
 *
 *   plain Electron ............................ rejected
 *   Firefox user agent + navigator (old fix) .. rejected
 *   reduced "Chrome/156.0.0.0" user agent ..... rejected
 *   chrome.app only ........................... rejected
 *   chrome.loadTimes + chrome.csi only ........ rejected
 *   all three ................................. accepted (with or without the reduced user agent)
 *
 * So when the setting is on (Settings → Google account, on by default), `src/preload/forms.ts`
 * adds those three to the user's tabs and popups, on every site, the way Chrome has them
 * everywhere. Prism otherwise stays honest Chromium: no fake brands, no Firefox. Claude's own
 * browser never gets this. Google doesn't endorse it and can change its checks at any time.
 */

/** Chrome's user agent since UA reduction: only the major version, the rest zeroed. */
export function chromeUserAgent(ua: string): string {
  return ua.replace(/\s(Electron|prism)\/\S+/gi, '').replace(/Chrome\/(\d+)\.[\d.]+/, 'Chrome/$1.0.0.0')
}

/**
 * OAuth and sign-in pages that report back to the page that opened them through
 * `window.opener` ("Sign in with Google / Apple / Microsoft…"). They always open as a real popup,
 * even when the site opens them like a tab, because a new Prism tab would lose the opener and the
 * site would never hear that sign-in finished.
 */
const SIGN_IN_POPUPS: [host: RegExp, path: RegExp][] = [
  [/^accounts\.google\.com$/, /^\/(o\/oauth2\/|gsi\/|signin\/oauth|v3\/signin\/.*oauth)/],
  [/^appleid\.apple\.com$/, /^\/auth\/authorize/],
  [/^login\.(microsoftonline|live)\.com$/, /oauth2|authorize/],
  [/^github\.com$/, /^\/login\/oauth\/authorize/],
  [/^(www\.|m\.)?facebook\.com$/, /\/dialog\/oauth/],
  [/^discord\.com$/, /^\/(api\/)?oauth2\/authorize/],
  [/^(api\.)?(twitter|x)\.com$/, /^\/(i\/oauth2\/authorize|oauth\/authenticate|oauth\/authorize)/]
]

export function isSignInPopup(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && SIGN_IN_POPUPS.some(([host, path]) => host.test(u.hostname) && path.test(u.pathname))
  } catch {
    return false
  }
}
