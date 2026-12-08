# Prism 1.0: audit and release plan

Status: **proposal, nothing external is configured yet.** Written 2026-12-05 from an audit of the
code as it is today. Every item marked **[You]** needs an account, a credential or a decision only
you can make.

---

## 1. What exists today (audit)

| Area | Today | What that means for a public release |
|---|---|---|
| AI | `claudeBridge.ts` runs the Claude Agent SDK, which spawns the bundled Claude Code binary. It authenticates with the user's own **Claude.ai login** (`claude auth login`) or a **user-pasted Anthropic API key** (`apiKey.ts`, DPAPI-encrypted). Default model `claude-haiku-5-5`. Cost per answer is already read from `result.total_cost_usd`. | No accounts, metering or limits. Every user pays Anthropic directly. **Offering Claude.ai sign-in inside a third-party product is not allowed without Anthropic's approval** (Agent SDK terms), so that path must be hidden in public builds. |
| Accounts / backend | None. Everything is local (`%USERPROFILE%\Prism`, `userData`). | Needs to be built: auth, profiles, entitlements, usage, payments. |
| Google | `googleOAuth.ts`: desktop loopback OAuth with PKCE, refresh, revoke, friendly errors, incremental scopes (`drive.readonly` base; `drive.appdata`, `gmail.modify`, `calendar.events` on demand). **Each user must create their own Google Cloud client** (`settings.google.clientId/clientSecret`). | The flow is solid. Swap the per-user client for one Prism-owned client and go through Google verification. |
| Updates | `electron-updater` is wired (`checkForUpdates`, `quitAndInstall`, update state in the UI), but only if a feed URL is set; packaged builds only. | Needs a real feed (GitHub Releases or a bucket), signing, and a default feed. |
| Packaging | `electron-builder.yml`: Windows NSIS only, `appId dev.prism.browser`, `version 0.1.0`, `author "Prism contributors"`. No macOS target, no signing, no Electron fuses. | Needs macOS dmg/zip, signing, notarization, fuses, real metadata. |
| Electron hardening | Good baseline: shell and tabs are `sandbox: true, contextIsolation: true, nodeIntegration: false`; one webRequest owner per profile; external MCP needs a bearer token and rejects browser Origins; `prism://config` is shell-only; Claude pages get a no-network CSP. | Gaps listed in section 7. |
| Ad blocking | Ghostery engine with EasyList + uBlock Origin lists. | Two bugs, **fixed in this change** (section 9). |

---

## 2. Architecture

```
Prism desktop (Electron)                         Prism Cloud (one GCP project: prism-prod)
─────────────────────────                         ─────────────────────────────────────────
main process                                       Cloud Run: prism-api (Node 22, TypeScript)
  account.ts   ── sign-in (system browser) ──────▶   /auth/*      PKCE code exchange → Firebase custom token
  gateway token (short-lived, safeStorage)          /v1/messages  AI gateway (Anthropic-compatible)
  claudeBridge ── Agent SDK / Claude Code ──────▶   /me, /usage  profile, plan, usage, limits
       env ANTHROPIC_BASE_URL = gateway             /billing/*   Stripe Checkout + Portal links
       env ANTHROPIC_AUTH_TOKEN = Prism token       /stripe/webhook (signature-verified)
  googleOAuth  ── Google, directly from device      /admin/*     kill switch, plan config (IAP-protected)
renderer: Account, Usage, Plan, Updates panels    Firestore: users, entitlements, usage, ledger, config
                                                  Secret Manager (CMEK via Cloud KMS): Anthropic key(s),
                                                    Stripe secret + webhook secret
                                                  Firebase Auth (email link, Google, Apple later)
```

Key decisions:

1. **The gateway speaks the Anthropic Messages API.** Claude Code already supports
   `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN`, so `claudeBridge.ts` changes by a few lines (the
   `env` it passes); the dock, Omnibar, workflows, Rosa and completions all keep working unchanged.
   Adding OpenAI/Gemini later is a gateway-side adapter, not a client change.
2. **The client never holds a provider key.** It holds a Firebase ID token (1 hour, verified by the
   server with revocation checks) and a Firebase refresh token encrypted with `safeStorage`.
   (Changed in phase 3 from a separate gateway-issued JWT: one token system is simpler to secure.)
   Long-lived Claude Code processes get fresh tokens through Claude Code's `apiKeyHelper`
   (to verify) or by Prism restarting them on refresh (`bridge.restartProcesses()` already exists).
3. **Local features stay local.** Runnit, docs, sheets, bookmarks, history, passwords, the
   browser itself, ad blocking and site checks need no account. Without sign-in Prism works as a
   browser; only AI and Google need connecting.
4. **Google data never touches Prism's servers** except when the user sends it to Claude (section 5).
5. **BYOK stays**: an Anthropic API key on the device bypasses the gateway (no Prism metering,
   no Prism charge). Claude.ai login is removed from public builds unless Anthropic approves it.

---

## 3. AI gateway and usage accounting

Per request the gateway:

1. Verifies the Prism JWT (signature, expiry, revocation list), then the kill switch
   (`config/ai.enabled`, global and per model).
2. Loads the entitlement (cached 60 s): plan, allowed models, period allowance, credit balance,
   user spending cap, per-minute/hour/day rate limits.
3. **Pre-authorizes** a worst-case cost (input tokens counted from the body + `max_tokens` clamped
   to the plan's ceiling) against what remains. Refuses with a clear `429/402` + Prism error code
   when it would exceed it.
4. Forwards to Anthropic with the server key (only `/v1/messages` and `/v1/messages/count_tokens`
   are proxied; anything else is 404). Streams the response through unchanged.
5. Reads `usage` from `message_start` / `message_delta`, prices it from the versioned price table
   (input, output, cache write 5 m / 1 h, cache read, web search), and commits the actual cost in a
   Firestore transaction: `usage/{uid}/periods/{yyyymm}` totals + an append-only `ledger` entry
   (model, tokens by kind, cost, request id, client surface, timestamp). Settles the hold.

Safeguards:

| Risk | Control |
|---|---|
| Runaway workflows / loops | Per-run turn cap (already `MAX_TURNS = 20`), plus gateway caps: concurrent streams per user (3), requests per minute (30 Free / 60 Pro), tokens per hour, and a per-day ceiling of 25 % of the monthly allowance. Scheduled flows count against a separate daily budget. |
| Expensive models | Free: Haiku only. Pro: Haiku + Sonnet; Opus on request with a higher credit rate. `max_tokens` clamped per plan. |
| Stolen token | 1 h lifetime, device-bound, revocable (sign out everywhere), anomaly flags (many IPs, sudden 10× spend) → automatic cool-down. |
| Platform-wide spend | Anthropic workspace spend limit **[You]**, a gateway global daily budget with alerting, and an `ai.enabled=false` switch that every gateway instance reads within 30 s. |
| Free-tier abuse | Verified email, one free allowance per verified account, device fingerprint signal (not a hard block), App Check later. |
| Logs | Structured logs with an allow-list of fields (uid hash, model, token counts, status). Never headers, bodies, keys or tokens. Request bodies are not stored. |

In Prism: the existing per-answer cost line becomes "credits used", plus a **Usage** page (this
period, by feature and model, remaining allowance, credits, cap) and an in-dock warning at 80 % and
100 %.

---

## 4. Plans and pricing (recommendation)

### Cost basis (list prices per million tokens, Dec 2026)

| Model | Input | Output | Cache read |
|---|---|---|---|
| Haiku 5.5 | $0.10 | $0.50 | ~$0.01 |
| Sonnet 5.5 | $2.00 | $10.00 | $0.10 |
| Opus 5.5 | $4.00 | $20.00 | $0.20 |

Measured in Prism today: a search-bar answer on Haiku costs **$0.0005 to $0.0016** (Claude Code's
prompt is mostly cached). Estimated: a dock task that reads 3 to 5 pages is ~60 to 120 K input +
2 K output, so **$0.01 on Haiku, $0.15 to $0.25 on Sonnet, $0.30 to $0.50 on Opus**. A 10-minute
Power Research run on Sonnet: $1 to $3.

Other per-user costs: Stripe ~2.9 % + $0.30 per charge (+0.5 % Stripe Tax), Cloud Run + Firestore
~$0.05 to $0.15 per active user per month. Fixed yearly: Windows code-signing (~$250 to $500),
Apple Developer ($99), Google CASA assessment if required (~$500 to $4,500), domain and email.

### Credits

Users see **credits**, not tokens: **1 credit = $0.01 of AI cost at list price.** Prices per model
live in Firestore config, so the gateway and the UI always agree, and a model price change is a
config edit, not a release.

### Plans

| | **Free** | **Pro** |
|---|---|---|
| Price | $0 | **$16.99 / month** or **$159 / year** ($13.25/mo) |
| Monthly AI allowance | **40 credits** (~$0.40 cost): ~400 quick answers or ~30 Haiku dock tasks | **800 credits** (~$8 cost): ~8,000 quick answers, or ~40 Sonnet agent tasks, or a mix |
| Models | Haiku | Haiku, Sonnet; Opus at its own credit rate |
| Workflows / scheduled flows | Manual runs; 3 scheduled flows | Unlimited flows, scheduled flows within the daily budget |
| Power Research | 1 per month | Yes (credits) |
| Extra credits | Can buy | Can buy |
| BYOK (own Anthropic key) | Yes (no Prism AI metering) | Yes |
| All local features (Runnit, docs, sheets, ad blocking, Spaces…) | Yes | Yes |

Credit packs: **$10 → 600 credits**, **$25 → 1,600 credits** (credits never expire while the account
is active; packs below $10 lose too much to card fees). Optional auto-top-up, **off by default**,
with a user-set monthly spending cap (default $0 extra).

Why not your original numbers:

- **$20.99/month** sits just above ChatGPT Plus / Perplexity Pro at $20, which is the price users
  compare against. **$16.99** is clearly cheaper, and still leaves ~**$7 margin at full allowance
  use** ($16.99 − $0.79 fees − $8 AI − $0.15 infra) and ~**$13 at typical use** (most subscribers
  use 25 to 40 % of an allowance). If you prefer $19.99, raise the allowance to 1,000 credits.
- **Ultra** is dropped as you decided. A lifetime plan with AI included is a permanent liability.
  If you ever want a higher tier, make it a recurring **Max** ($39.99, 2,500 credits); the
  entitlement system below supports it with config only.
- Never shown as "unlimited". Each plan page says "includes N credits per month, fair-use limits apply".

### Entitlements are data, not code

`config/plans/{free|pro}` in Firestore: price ids, monthly credits, models, rate limits, daily
budget, feature flags (`powerResearch`, `scheduledFlows`, …). The client reads its own
entitlement from `/me` and gates UI from it; the gateway enforces it. No plan name is checked
anywhere in client code.

### Payments: Stripe

Checkout (subscriptions and packs) and the Customer Portal (upgrade, cancel, card, invoices) open in
the system browser; Prism never sees card data. Webhooks (`checkout.session.completed`,
`customer.subscription.created|updated|deleted`, `invoice.paid`, `invoice.payment_failed`) are
signature-verified, idempotent (event id stored), and are the only writers of entitlement state.
Cancellation keeps Pro until the period ends; failed payment gives a 7-day grace period, then Free.

---

## 5. Google integrations

- One Prism-owned **Desktop app** OAuth client in the Prism GCP project. Its id ships in the app
  (Google treats installed-app secrets as non-confidential); PKCE + loopback stays as is. The user
  settings for a custom client stay as an advanced option.
- Tokens stay on the device (refresh token encrypted with `safeStorage`), as today. Refresh, revoke,
  re-consent and error handling already exist; add a "Google access expired, reconnect" banner.
- Optional everywhere: Prism must start and work fully without Google connected.
- **Verification [You]:** `gmail.modify` and `drive.readonly` are **restricted** scopes;
  `calendar.events` and `drive.appdata` are sensitive. Needed: verified domain, homepage, privacy
  policy with Google's Limited Use disclosure, demo video, and, for restricted scopes, likely an
  annual **CASA security assessment**. Because email content is sent to Anthropic (through the
  gateway) when the user asks Claude about mail, assume the assessment applies.
  Recommendation: launch with Calendar + Drive app-folder sync first, swap `drive.readonly` for
  `drive.file` (non-restricted, Google Picker), and ship Gmail when verification clears. Until
  then, the IMAP provider in SmartBox (already built) covers Gmail with an app password.

---

## 6. Desktop distribution and updates

- `electron-builder.yml`: real `appId` (e.g. `app.prismbrowser.desktop`), `productName`, `copyright`,
  `publish` (GitHub Releases or a bucket), NSIS + **macOS dmg/zip (arm64 + x64)**, `hardenedRuntime`,
  entitlements for the Claude Code binary and node-pty, version from `package.json` (1.0.0).
- **Electron fuses** at build time: `RunAsNode` off, `EnableNodeCliInspectArguments` off,
  `EnableNodeOptionsEnvironmentVariable` off, `OnlyLoadAppFromAsar` on, asar integrity on.
  Refuse `--remote-debugging-port` and `--inspect` in packaged builds.
- Updates: default feed built in, check on start + every 6 h, download in background, "Restart to
  update" in the existing update UI; signatures verified by electron-updater.
- Code signing **[You]**: Windows (Azure Trusted Signing is cheapest, or an OV/EV cert); Apple
  Developer ID + notarization (`notarytool`) needs a Mac or a macOS CI runner.
- CI (GitHub Actions): typecheck, build, sign, publish on tag.

---

## 7. Security review: findings so far

| # | Finding | Severity | Fix |
|---|---|---|---|
| S1 | Packaged app accepts `--remote-debugging-port` / `--inspect`: anyone with local access gets full control of tabs and signed-in sessions. | High | **Fixed (phase 7):** fuses off for `--inspect`/`NODE_OPTIONS`; the packaged app exits on remote-debugging switches (verified on the built app). |
| S2 | `settings.google.clientSecret` and VirusTotal / Brave keys are kept in plain `settings.json`. | Medium | **Fixed (phase 8):** `secrets.ts` (safeStorage); keys move out of settings.json at startup and when saved; the renderer only sees a placeholder. |
| S3 | `popups.ts` creates a `WebContentsView` with `contextIsolation: false`. | Medium (needs review: depends what it loads) | **Fixed (phase 8):** it only showed Prism's own address strip (no preload); isolation is now on, and the strip can't navigate or open windows. |
| S4 | Claude.ai login offered to everyone. | Policy | **Fixed (phase 4):** development builds only (`MAIN_VITE_PRISM_CLAUDE_LOGIN=1` would re-enable it with approval). |
| S5 | No account or server authorization yet. | n/a | Section 3: every gateway request authenticated, entitlement checked server-side, Firestore rules deny all client access (backend only). |
| S6 | Prompt injection from pages and mail. | Ongoing | Kept: untrusted-data notes, tiered approvals, password/payment field ban, Claude's own browser. **Added (phase 8):** Auto mode asks before an address with a long query or typing over 200 characters (`sendsOut`), and checks in after 40 unattended actions; external agents always ask for sensitive tools and sending email, even with approval off. |

Still to audit in phase 8: every `ipcMain.handle` for sender checks (only the shell should reach
privileged channels), `prism://` handlers, file paths from the renderer, workflow permissions.

Privacy controls to add: data export, delete account (server data + Stripe customer), usage-log
retention (ledger 13 months for billing, request metadata 30 days, no prompts stored), a clear
list of what goes to Anthropic, Google and Stripe, and an in-app "What leaves your computer" page.

---

## 8. Phases

| Phase | Work | Needs from you |
|---|---|---|
| 1 Audit | Done (this document). | |
| 2 Plan | This document. | Approve the architecture and prices |
| 3 Backend + accounts | **Code done, not deployed.** `server/`: accounts, plans from config, settings, export, sign out everywhere, delete. App: Settings → Prism account. | GCP project, Firebase, OAuth client, domain |
| 4 AI gateway | **Code done, not deployed.** `server/src/gateway.ts`: Anthropic-compatible `/v1/messages`, metering from the response's usage, holds, per-plan rate/concurrency/daily limits, global daily budget, kill switch and per-model switch (`config/ai`), Anthropic-style errors with long `retry-after` so Claude Code reports at once. `GET /v1/usage`. App: `aiProxy.ts` (local relay adding a fresh token), `claudeBridge` routes through it when signed in (and always in release builds, so Claude.ai login is never used), credits in answer stats, usage history. Tested with the real Claude Code binary against a stand-in Anthropic API. | Anthropic org, API key in Secret Manager, spend limit |
| 5 Google | **Code done, untested with Google.** Prism's own client is built in (users' own client is optional under Advanced); connecting asks only for name and email; Drive is asked for the first time Briefcase needs it. Gmail and Calendar were already on demand. | OAuth consent screen, verification (Gmail and Drive are restricted scopes: security assessment) |
| 6 Subscriptions | **Code done, not deployed.** `server/src/billing.ts`, `stripe.ts`: Checkout (Pro monthly/yearly, credit packs), Customer Portal, signed webhooks (subscription sync from Stripe's current state, credits once per session, refunds take credits back), Stripe customer deleted with the account. App: Get Pro / credit pack / Manage buttons, refresh on return. Tested with a stand-in Stripe. Usage alerts at 80 % / 100 % (in the app from the gateway's credit headers; by email through the "Trigger Email" extension when `ALERT_EMAILS=1`) and automatic top-up (off by default; smallest pack through a Stripe invoice with the saved card, never past the user's monthly cap, one try per 10 min and a day after a failure, problem shown in Settings). Tested with a stand-in Stripe. | Stripe account, products and prices, webhook, tax |
| 7 Packaging | **Done, unsigned.** `electron-builder.config.cjs` (signing and notarization switch on from env), fuses (no `--inspect`/`NODE_OPTIONS`, asar integrity, cookie encryption; run-as-node kept for Runnit), packaged app quits on remote-debugging switches, version 1.0.0, built-in update feed checked every 6 h, `.github/workflows/release.yml` (Windows; macOS opt-in, Apple Silicon only, untested). External MCP off by default for new installs. Installer built and launched locally. | Signing (Azure Trusted Signing), Apple Developer ID, update bucket |
| 8 Security + release | **Code done.** S2, S3, S6 fixed. IPC audit: one guard (`ipcGuard.ts`) lets only Prism's own window use shell channels (website and search preloads get only theirs); fixed `passwords:delete-file` (any .csv path) and `flows:remove` (path traversal). Smoke test 28/28 on a build with all changes. Left: privacy page and terms (the website), a test pass on the production backend. | Legal pages (privacy, terms) |

---

## 9. Bugs fixed in this change

**YouTube broken (missing view counts and dates, videos not playing from the feed).** The Ghostery
Electron integration injected the filter lists' scriptlets into the top page once *for every frame*
on the page. YouTube has many iframes, so the same `JSON`/`fetch` hooks were wrapped repeatedly
until YouTube's own code hit "Maximum call stack size exceeded". Prism now handles the blocker's IPC
itself: element hiding as before, and scriptlets from a new `adblock` frame preload, once per frame
and **before** the page's scripts.

**YouTube ads not blocked.** Same cause plus timing: scriptlets arrived after YouTube had read its
inline ad data. They now run at document start (verified: `adPlacements` is removed even on a direct
watch-page load). The filter-list cache was also never refreshed after first download; it now
refreshes in the background when older than a day.

**Omnibar answers 3 to 4 s.** Measured: first words at ~1.1 s, model finished at ~1.5 s, but Claude
Code then spends ~1 to 2 s on a post-turn summary before its `result` message, which is what Prism
waited for. Answers now show as complete at the model's `end_turn` (cost still recorded when the
result arrives), and search-bar answers are capped at ~150 words (generation is most of the rest).
Measured after: **1.5 to 2.7 s** to a finished answer (was 3.5 to 4.8 s).
