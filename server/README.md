# Prism Cloud server

Accounts, plans, the AI gateway and billing for Prism. Node 24 runs
the TypeScript sources directly; there is no build step. One runtime dependency: `firebase-admin`.

```
npm install
npm test              # 69 tests, in-memory store and fake sign-in
npm run dev           # local server on :8080, fake sign-in, data in memory (macOS/Linux shell)
npx --prefix .. tsc -p tsconfig.json   # typecheck with the app's TypeScript
```

On Windows PowerShell, run the dev server with:
`$env:PRISM_DEV_AUTH="1"; $env:PORT="8787"; node src/index.ts`

## API

Signed-in routes need `Authorization: Bearer <Firebase ID token>` (or `x-api-key`). Requests with
an `Origin` header (browsers) are refused. Errors are
`{ "type": "error", "error": { "type", "code", "message" } }`: Anthropic's shape, so Claude Code
shows `message`; the app reads `code`. Errors a retry can't fix carry a long `retry-after`, which
stops Claude Code retrying for minutes.

| Route | What it does |
|---|---|
| `GET /healthz` | Liveness |
| `GET /v1/plans` | Plans, prices and allowances (public, no Stripe ids) |
| `GET /v1/me` | Account, effective plan, this month's credits, settings. Creates the account on first call. |
| `PATCH /v1/me/settings` | `usageAlerts`, `monthlySpendCapUsd` (0 to 500), `autoTopUp`, `productEmails`. Anything else is refused. |
| `GET /v1/me/export` | Everything stored for the user |
| `POST /v1/me/sign-out-everywhere` | Revokes all sessions |
| `DELETE /v1/me` | Deletes the Stripe customer (cancelling any subscription), all data and the sign-in. Needs a sign-in in the last 5 minutes. |
| `POST /v1/messages`, `/v1/messages/count_tokens` | The AI gateway (Anthropic Messages API). Checks plan, model, credits, limits; charges actual usage. |
| `GET /v1/usage` | Last 50 AI requests (counts only) and credits per day |
| `POST /v1/billing/checkout` | `{kind:'subscription', interval:'month'\|'year'}` or `{kind:'credits', pack}` → Stripe Checkout URL |
| `POST /v1/billing/portal` | Stripe Customer Portal URL |
| `POST /stripe/webhook` | Stripe events (signature checked) |
| `GET /billing/return` | The page Checkout and the Portal return to |

## Environment

| Variable | What |
|---|---|
| `ANTHROPIC_API_KEY` | Secret Manager. Without it the gateway answers "unavailable". |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Secret Manager. Without them billing is off. |
| `PUBLIC_URL` | This server's https URL, e.g. `https://api.example.com` (Checkout return pages) |
| `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_PRO_YEARLY`, `STRIPE_PRICE_PACK_SMALL`, `STRIPE_PRICE_PACK_LARGE` | Stripe price ids (or set them in `config/plans`) |
| `STRIPE_AUTOMATIC_TAX=1` | Stripe Tax on Checkout (turn on Stripe Tax first) |
| `NODE_ENV=production` | Refuses dev sign-in and non-https upstreams |
| `ALERT_EMAILS=1` | Queue usage-alert emails in Firestore `mail/` for the Firebase "Trigger Email" extension. Leave unset until the extension is installed (the app shows alerts itself either way). |

## AI switches (`config/ai` in Firestore)

`{ "enabled": false, "message": "Back at 5 pm UTC." }` stops all AI within 30 seconds.
`disabledModels: ["claude-opus-5-5"]` turns one model off. `globalDailyCredits: 50000` caps all
users together per UTC day. `prices` overrides `src/pricing.ts` per model. Monthly credits reset on
the 1st of each month (UTC).

Limits: 60 requests a minute per user, 120 per IP, 16 KB bodies (the AI gateway has its own
per-plan limits and accepts up to 32 MB).

## Plans

Defaults are in `src/plans.ts`. To change them without a release, write overrides to the Firestore
document `config/plans`, for example `{ "pro": { "monthlyCredits": 1000 } }`. Only fields that
exist in the defaults, with the same type, are applied; the rest is ignored. Changes show within a
minute.

## Setting up Google Cloud and Firebase (one time)

Nothing here is done yet. Steps marked **[You]** need your Google account.

1. **[You]** Create a Google Cloud project, e.g. `prism-prod`, with billing turned on. Use the same
   project for Firebase, Cloud Run and (phase 5) the Google OAuth client.
2. **[You]** In the Firebase console, add Firebase to that project. Then:
   - Authentication → Sign-in method: turn on **Email/Password** and **Google**.
   - Authentication → Settings: turn on **Email enumeration protection**, and add your domain under
     Authorized domains.
   - Authentication → Templates: set the sender name and the action URL domain.
   - Firestore: create the database in **Native mode** (pick a region near your users, e.g. `us-central1`).
3. Deploy the security rules (they deny all client access, since only the server touches Firestore):
   `firebase deploy --only firestore:rules` (with `firestore.rules` from this folder), or paste them
   into Firestore → Rules.
4. **[You]** Create the Google OAuth client for "Continue with Google": Google Auth Platform →
   Clients → **Desktop app**. In Firebase → Authentication → Google provider, nothing more is needed
   when the client is in the same project.
5. Deploy the server to Cloud Run:
   ```
   gcloud run deploy prism-api --source server --region us-central1 \
     --allow-unauthenticated --min-instances 0 --max-instances 20 \
     --no-cpu-throttling --timeout 900 \
     --set-env-vars NODE_ENV=production,PUBLIC_URL=https://api.example.com \
     --set-secrets ANTHROPIC_API_KEY=anthropic-api-key:latest,STRIPE_SECRET_KEY=stripe-secret-key:latest,STRIPE_WEBHOOK_SECRET=stripe-webhook-secret:latest
   ```
   `--no-cpu-throttling`: usage is recorded, and alerts and automatic top-ups run, just after an
   answer finishes streaming; without it Cloud Run slows the CPU to almost nothing at that moment.
   `--timeout 900`: long answers stream for several minutes.
   Add the `STRIPE_PRICE_*` variables once the Stripe prices exist. The service account also needs
   **Secret Manager Secret Accessor** on those three secrets.
   `--allow-unauthenticated` is correct: the server checks Firebase tokens itself. The service's own
   identity needs **Firebase Authentication Admin** and **Cloud Datastore User** roles.
6. **[You]** Point a domain at it, e.g. `api.prismbrowser.app` (Cloud Run → Manage custom domains).
7. Restrict the Firebase Web API key (APIs & Services → Credentials): allow only the Identity
   Toolkit and Token Service APIs.
8. Put the public values in the app's `.env.production` (see `.env.example` at the repo root) and
   build.

## Testing the app against a local server

The app's account code can point at a local server and a Firebase Auth stand-in (or the real
Firebase Auth emulator), in development builds only:

```
PRISM_API_URL=http://127.0.0.1:8787 PRISM_FIREBASE_API_KEY=test PRISM_FIREBASE_PROJECT_ID=test \
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 npm run dev
```

Packaged builds ignore these variables and only accept an `https://` API address.
