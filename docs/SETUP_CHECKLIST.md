# Setting up Prism 1.0: a step-by-step guide

The code for Prism 1.0 is done. What's left needs **your** accounts, money or legal identity, so
only you can do it. This guide walks you through every step, in order. You don't need to have done
any of this before.

**How to use this guide**

- Do the parts in order. Later parts use values you get in earlier ones.
- Tick each box (`- [x]`) as you finish it, so you always know where you stopped.
- When a step gives you a value (an ID, a URL, a key), write it in the **values sheet** at the end
  of this file, except secrets (see below).
- Screens in Google, Stripe and Azure change often. If a button isn't where this guide says, use
  the search bar at the top of that website and type the name in **bold**.

**Secrets vs. public values.** Some values are *secrets*: anyone who has them can spend your money or
pretend to be you (the Anthropic key, Stripe keys, Azure client secret). Keep secrets only in a
password manager and in the one place this guide says to put them. Never paste them into chat,
email, a document, or a code file. The other values (project ID, URLs, price IDs) are public and
fine to write down anywhere.

**What it costs, roughly**

| Item | Cost |
|---|---|
| Google Cloud and Firebase | Pay as you go. A few dollars a month at first. You need a card on file. |
| Anthropic API | What your users' AI use costs. Prepaid; you set a monthly limit. |
| Stripe | No monthly fee. About 2.9% + 30¢ per card payment (varies by country). |
| Windows code signing (Azure) | About $10 a month |
| Apple Developer Program (only for a Mac version) | $99 a year |
| Google security assessment (only if you keep Gmail/Drive features) | Varies by assessor, often several hundred to a few thousand dollars a year |

**Pick one name.** Decide the legal name that sells Prism (your company, or your own name if you
sell as an individual). Use exactly the same name in Stripe, Azure, Apple and Google. Mismatches
cause verification delays.

---

## Part 1. Your web address (no domain needed)

You don't have to buy a domain. Prism can use free addresses:

| What | Address | Where it comes from |
|---|---|---|
| Website, terms, privacy policy | `https://<project-id>.web.app` | Firebase Hosting (free) |
| Prism's server (accounts, AI, payments) | `https://prism-api-….run.app` | Google Cloud Run (Part 5) |
| Installers and updates | `https://storage.googleapis.com/<bucket>/` | Google Cloud Storage (Part 8) |
| Support email | A Gmail address is fine to start | Gmail |

Two things to know before you choose:

1. **The server and update addresses are built into the app.** If you move to your own domain
   later, first ship a Prism update that uses the new addresses while the old ones keep working,
   and keep the old ones running for a few months. The website address can change at any time.
2. **Don't send the server through Firebase Hosting.** Hosting cuts requests off after 60
   seconds, and Prism's AI answers stream for longer. Use the `run.app` address directly.

A `web.app` address works for Google's sign-in screen and for Stripe. It looks less established
than your own domain, so buy one later if you want.

- [ ] Choose your **project ID**: lowercase letters, numbers and dashes, globally unique, and it
      **can never be changed**. It becomes your website address. Example: `prism-browser-app`
      gives `https://prism-browser-app.web.app`.
- [ ] Create a support email address, e.g. `prism.help@gmail.com`. Google and Stripe show it to
      your users.

## Part 2. Google Cloud and Firebase

Firebase stores accounts and usage and handles sign-in. Google Cloud runs Prism's server.

**2.1 Create the project**
- [ ] Go to <https://console.firebase.google.com> and sign in with the Google account that should
      own Prism. Use an account you'll keep, not a school account.
- [ ] Click **Create a project**. Type your project name and click the pencil under it to set
      the **project ID** you chose in Part 1. Turn Google Analytics **off**. It isn't needed.
- [ ] Upgrade to the **Blaze (pay as you go)** plan: the gear icon → **Usage and billing** →
      **Details & settings** → **Modify plan**. Add your card. Cloud Run, Secret Manager and email
      need Blaze.
- [ ] Set a budget alert so a surprise bill can't sneak up on you. Go to
      <https://console.cloud.google.com/billing> → **Budgets & alerts** → **Create budget**:
      $50 a month, with emails at 50%, 90% and 100%. A budget only sends emails. It doesn't
      stop spending.
- [ ] Note the **project number**. In <https://console.cloud.google.com>, pick your project at the
      top. The number is on the **Dashboard**, in the "Project info" card. Write it in the values
      sheet.

**2.2 Sign-in**
- [ ] Firebase console → **Build → Authentication** → **Get started**.
- [ ] **Sign-in method** tab → **Email/Password** → turn on the first switch only → **Save**.
- [ ] **Sign-in method** → **Add new provider** → **Google** → turn it on, pick your support
      email → **Save**.
- [ ] **Settings** tab → **User actions** → tick **Email enumeration protection**. This hides
      whether an email has an account.
- [ ] **Templates** tab: open each email template and set **Sender name** to `Prism`.
- [ ] Get the **Web API key**: the gear icon → **Project settings** → **General**. Copy
      **Web API key** into the values sheet. It's public, not a secret.

**2.3 Database**
- [ ] Firebase console → **Build → Firestore Database** → **Create database**. Edition:
      **Standard**. Location: **us-central1** (the same region as the server in Part 5). Start in
      **production mode**.
- [ ] Open the **Rules** tab. Replace everything there with the contents of
      `server/firestore.rules` from this repo. These rules block all direct access, because only
      Prism's server reads the database. Click **Publish**.
- [ ] Set up automatic clean-up. Open the **TTL** tab (it may be under **Time-to-live** or the ⋮
      menu) → **Create policy**. Collection group `stripeEvents`, timestamp field `expireAt`.
      Make a second policy: collection group `mail`, field `expireAt`. These delete old records
      that are no longer needed.

**2.4 Lock down the public key**
- [ ] Go to <https://console.cloud.google.com/apis/credentials>. Under **API keys**, open the key
      named "Browser key (auto created by Firebase)".
- [ ] **API restrictions** → **Restrict key** → tick only **Identity Toolkit API** and **Token
      Service API** → **Save**. Now the key can only be used for signing in.

**2.5 Install the Google Cloud command line**

Some later steps are commands you paste into PowerShell.
- [ ] Download and run the installer from <https://cloud.google.com/sdk/docs/install>, choosing
      Windows.
- [ ] Open a new PowerShell window and run these two commands, replacing `YOUR-PROJECT-ID`. The
      first opens your browser to sign in.

```powershell
gcloud auth login
```
```powershell
gcloud config set project YOUR-PROJECT-ID
```

## Part 3. Anthropic (the AI)

Prism's server pays Anthropic for every AI request and charges your users credits for it.
- [ ] Go to <https://console.anthropic.com> and create an account, then an **organization**
      using the business name you chose.
- [ ] **Settings → Billing**: add a card and buy prepaid credits. Start with $50 to $100.
- [ ] **Settings → Limits**: set a **monthly spend limit**, e.g. $500. If Prism is ever abused,
      this caps your loss.
- [ ] **Settings → Workspaces**: create a workspace called `Prism`.
- [ ] **API keys** → **Create key** in the `Prism` workspace. Name it `prism-server`. **This is a
      secret.** Copy it straight into Secret Manager (next step), then close the window. Don't
      save it anywhere else.
- [ ] Store it in Google Secret Manager. Go to
      <https://console.cloud.google.com/security/secret-manager> (click **Enable** if asked) →
      **Create secret**. Name: `anthropic-api-key`. Secret value: paste the key → **Create**.
- [ ] Check your **rate limits** (Settings → Limits). They grow as you spend more. If you expect
      a busy launch, ask Anthropic for higher limits through their support page.
- [ ] Read Anthropic's **Commercial Terms** and **Usage Policy**. You are reselling AI access
      inside your product, so make sure your use fits, and keep your own terms consistent with
      them (Part 10).

## Part 4. Stripe (payments)

Prism sells **Pro at $16.99 a month or $159 a year**, and credit packs of **600 credits for $10**
and **1,600 credits for $25**. There are no lifetime plans.

**4.1 Account**
- [ ] Create an account at <https://dashboard.stripe.com/register>. Fill in **business details**.
      Website: your `https://<project-id>.web.app` address. Stripe checks that the website shows
      what you sell, prices, terms, refund policy and contact details, so finish the website
      before you ask Stripe to turn on live payments.
- [ ] Stay in **Test mode** (the switch at the top right) for everything in Part 4 until Part 5
      says to switch. Test mode uses fake cards and no real money.

**4.2 Products and prices**
- [ ] **Product catalog** → **Add product**. Name: `Prism Pro`. Add a **Recurring** price of
      **$16.99 monthly**. Save, then open the product and **Add another price**: **Recurring**,
      **$159 yearly**.
- [ ] **Add product**: `Prism credits: 600`. Price: **One-off**, **$10**.
- [ ] **Add product**: `Prism credits: 1,600`. Price: **One-off**, **$25**.
- [ ] Open each price and copy its **price ID** (starts with `price_`) into the values sheet. You
      need four: Pro monthly, Pro yearly, small pack, large pack.

**4.3 Customer portal** (where users manage their subscription)
- [ ] **Settings** (gear) → **Billing** → **Customer portal**. Turn on: cancel subscriptions
      (at the end of the period), switch plans (add both Pro prices), update payment methods,
      invoice history. Add your terms and privacy links. **Save**.

**4.4 Failed payments**
- [ ] **Settings → Billing → Subscriptions and emails**: turn on **Smart Retries** and the emails
      for failed payments and expiring cards. Prism keeps Pro working for 7 days while a failed
      payment is retried.

**4.5 Tax**
- [ ] Decide how you'll handle sales tax and VAT. The simplest way is **Stripe Tax**:
      **Settings → Tax**, turn it on, and add registrations where you must collect tax. Ask an
      accountant if you're unsure. Once Stripe Tax is on, add `STRIPE_AUTOMATIC_TAX=1` in Part 5.

**4.6 Keys** (finish these in Part 5, once the server has an address)
- [ ] **Developers → API keys** → reveal the **Secret key** (`sk_test_…` in test mode). It's a
      secret. Put it in Secret Manager as `stripe-secret-key`, the same way as the Anthropic key.
- [ ] The webhook secret comes in Part 5, after the server exists.

## Part 5. Start Prism's server

**5.1 Deploy**
- [ ] Turn on the services the server uses. This takes a minute or two:

```powershell
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com firestore.googleapis.com identitytoolkit.googleapis.com iamcredentials.googleapis.com
```

- [ ] Let the server's identity use Firebase and the secrets. Replace `PROJECT-NUMBER` (from
      Part 2.1) and `YOUR-PROJECT-ID`, then run each command:

```powershell
gcloud projects add-iam-policy-binding YOUR-PROJECT-ID --member="serviceAccount:PROJECT-NUMBER-compute@developer.gserviceaccount.com" --role="roles/firebaseauth.admin"
```
```powershell
gcloud projects add-iam-policy-binding YOUR-PROJECT-ID --member="serviceAccount:PROJECT-NUMBER-compute@developer.gserviceaccount.com" --role="roles/datastore.user"
```
```powershell
gcloud projects add-iam-policy-binding YOUR-PROJECT-ID --member="serviceAccount:PROJECT-NUMBER-compute@developer.gserviceaccount.com" --role="roles/secretmanager.secretAccessor"
```

- [ ] Create a placeholder for the Stripe webhook secret, so the first deploy works. Create a
      secret named `stripe-webhook-secret` in Secret Manager with the value `pending`. You'll
      replace it in 5.2.
- [ ] From the Prism folder, deploy. It takes a few minutes the first time. Answer **Y** if it
      asks to create a repository.

```powershell
gcloud run deploy prism-api --source server --region us-central1 --allow-unauthenticated --min-instances 0 --max-instances 20 --no-cpu-throttling --timeout 900 --set-env-vars NODE_ENV=production --set-secrets "ANTHROPIC_API_KEY=anthropic-api-key:latest,STRIPE_SECRET_KEY=stripe-secret-key:latest,STRIPE_WEBHOOK_SECRET=stripe-webhook-secret:latest"
```

- [ ] At the end it prints a **Service URL** like `https://prism-api-123456789.us-central1.run.app`.
      That's your **API URL**: write it in the values sheet.
- [ ] Check it works: open `<API URL>/healthz` in your browser. It should show `{"ok":true}`.
- [ ] Tell the server its own address and the Stripe prices. Replace the five values, then run:

```powershell
gcloud run services update prism-api --region us-central1 --update-env-vars "PUBLIC_URL=https://YOUR-API-URL,STRIPE_PRICE_PRO_MONTHLY=price_xxx,STRIPE_PRICE_PRO_YEARLY=price_xxx,STRIPE_PRICE_PACK_SMALL=price_xxx,STRIPE_PRICE_PACK_LARGE=price_xxx"
```

**5.2 Connect Stripe to the server**
- [ ] Stripe (still in Test mode) → **Developers → Webhooks** → **Add endpoint**. URL:
      `<API URL>/stripe/webhook`. Select these events: `checkout.session.completed`,
      `checkout.session.async_payment_succeeded`, `customer.subscription.created`,
      `customer.subscription.updated`, `customer.subscription.deleted`,
      `customer.subscription.paused`, `customer.subscription.resumed`, `invoice.paid`,
      `invoice.payment_failed`, `charge.refunded`. **Add endpoint**.
- [ ] On the endpoint's page, reveal the **Signing secret** (`whsec_…`). In Secret Manager, open
      `stripe-webhook-secret` → **New version** → paste it.
- [ ] Restart the server so it reads the new value. Go to
      <https://console.cloud.google.com/run>, open **prism-api** → **Edit & deploy new revision**
      → **Deploy** without changing anything. Do this every time you change a secret.

**5.3 Safety limits**
- [ ] Set a daily cap on AI spending for all users together. In Firestore (Firebase console →
      Firestore), **Start collection** `config` → document ID `ai` → add a field
      `globalDailyCredits` (number) = `20000`. That's $200 a day. Pick a number well under your
      Anthropic limit.
- [ ] **Emergency off switch:** in that same `config/ai` document, adding `enabled` (boolean) =
      `false` stops all AI within 30 seconds. Add a `message` field to tell users why. Set
      `enabled` back to `true` to restart. Practise this once now.
- [ ] Set up alerts. Go to <https://console.cloud.google.com/logs> → **Logs Explorer**. For each
      of `ai.key_rejected`, `ai.global_budget`, `ai.unrecorded` and `billing.webhook_failed`,
      search `jsonPayload.event="ai.key_rejected"` (with that name), then **Actions → Create log
      alert** and send it to your email.

**5.4 Usage-alert emails (optional)**

Prism always shows usage alerts inside the app. To also email users at 80% and 100% of their
monthly credits:
- [ ] Firebase console → **Extensions** → install **Trigger Email from Firestore**. Collection:
      `mail`. For the SMTP connection you need an email-sending service. Gmail works for small
      volumes: turn on 2-Step Verification on the support Gmail, create an **App password**,
      and use `smtps://YOUR-GMAIL:APP-PASSWORD@smtp.gmail.com:465`. Default FROM: your support
      email. For more than a few hundred emails a day, use a service like SendGrid, Mailgun or
      Postmark.
- [ ] Then turn the emails on:

```powershell
gcloud run services update prism-api --region us-central1 --update-env-vars ALERT_EMAILS=1
```

**5.5 Test a purchase, then go live**

Do this after the app is built in Part 9: you need a Prism build that talks to your server.
- [ ] In Prism: sign up, verify your email, ask Claude something, then buy Pro with Stripe's test
      card `4242 4242 4242 4242` (any future date, any CVC). Check that Pro shows in
      **Settings → Prism account**. Buy a credit pack and check that the credits arrive. Cancel
      through **Manage subscription**.
- [ ] Switch to live. In Stripe, turn **Test mode** off and repeat 4.2 (live products have new
      price IDs), 4.3, 4.4 and 5.2 (a new webhook and secret). Put the live `sk_live_…` key
      into `stripe-secret-key` as a **new version**. Re-run the `--update-env-vars` command from
      5.1 with the live price IDs, then restart the server as in 5.2.

## Part 6. Google sign-in screen and Google features

Users can sign in with Google, and Prism can read their Gmail, Calendar and Drive when they ask.
Google has to approve this.

**6.1 Branding**
- [ ] Go to <https://console.cloud.google.com/auth/branding>. App name `Prism`, your support email,
      a 120×120 logo.
- [ ] App home page `https://<project-id>.web.app`, privacy policy and terms links on that site
      (the website session will make these pages).
- [ ] **Authorized domains**: add `<project-id>.web.app`.
- [ ] Prove you own the website: open <https://search.google.com/search-console>, add a **URL
      prefix** property for `https://<project-id>.web.app`, choose **HTML file**, and put that
      file in the website when it's built. Google's review needs this.

**6.2 The sign-in client**
- [ ] <https://console.cloud.google.com/auth/clients> → **Create client** → type **Desktop app** →
      name `Prism desktop`. Copy the **Client ID** and **Client secret** into the values sheet.
      (For desktop apps Google doesn't treat this secret as confidential: it ships inside the
      app. It's still kept out of logs.)
- [ ] Firebase console → **Authentication → Sign-in method → Google** → **Safelist client IDs
      from external projects** → add that Client ID → **Save**. This lets Prism's Google sign-in
      create Firebase accounts.

**6.3 Permissions (scopes)**
- [ ] <https://console.cloud.google.com/auth/scopes> → **Add or remove scopes**. Add `openid`,
      `email`, `profile`, `.../auth/drive.readonly`, `.../auth/drive.appdata`,
      `.../auth/gmail.modify` and `.../auth/calendar.events`.
- [ ] Turn on the APIs these use: go to <https://console.cloud.google.com/apis/library> and enable
      **Google Drive API**, **Gmail API**, **Google Calendar API** and **Google Slides API**.

**6.4 Google's review (the slow part)**

`gmail.modify` and `drive.readonly` are **restricted** permissions. To use them with the public,
Google requires a yearly security assessment (called **CASA**) by an approved company. It costs
money and takes weeks. You have three choices:

| Choice | What users get | Effort |
|---|---|---|
| **A. Sign-in only for 1.0** | Sign in with Google; no Gmail/Drive features for the public | Quick review of `openid email profile` only. Remove the restricted scopes from 6.3. |
| **B. Testing mode** | Everything, but only for up to 100 test users you add by email | No review, but users see an "unverified app" warning |
| **C. Full review** | Everything, for everyone | Submit for verification, then do the CASA assessment. Start early. |

- [ ] Choose A, B or C. For C: **Verification center** → **Prepare for verification**. Google asks
      for a short video showing how each permission is used in Prism. Record it from a test
      build.

## Part 7. Code signing (so Windows trusts the installer)

Without signing, Windows shows "Windows protected your PC" and many users give up. Prism signs
with **Azure Trusted Signing**. In some places Microsoft now calls it **Artifact Signing**.

- [ ] Create an Azure account at <https://portal.azure.com> (a card is needed).
- [ ] Check you can sign up: organizations need to have existed for a while; individual
      developers are accepted in some countries only. Microsoft's eligibility page lists the
      current rules.
- [ ] In the portal, search **Trusted Signing** → **Create** an account. Pick a region; its
      **endpoint** is shown on the account's overview, e.g. `https://eus.codesigning.azure.net/`.
      Choose the **Basic** plan.
- [ ] Give yourself the role **Trusted Signing Identity Verifier** on the account (**Access
      control (IAM) → Add role assignment**), then open **Identity validations → New** →
      **Public**. Fill in your legal name exactly as chosen. Microsoft checks it, which can take
      days. When it's approved, note the exact name it shows: that's your **publisher name**.
- [ ] **Certificate profiles → Create** → type **Public Trust**, using that validation. Note the
      profile name.
- [ ] Create a login for GitHub to sign with. Search **Microsoft Entra ID** → **App
      registrations → New registration** → name `prism-release`. Note the **Application (client)
      ID** and **Directory (tenant) ID**. Then **Certificates & secrets → New client secret**:
      copy the **Value** (a secret; you'll put it in GitHub in Part 9).
- [ ] Back on the signing account: **Access control (IAM) → Add role assignment** → role
      **Trusted Signing Certificate Profile Signer** → member `prism-release`.

**Mac version (skip for now).** Prism has not been tested on a Mac. Before shipping one: test it
on an Apple Silicon Mac, join the Apple Developer Program ($99/year), create a **Developer ID
Application** certificate and an **App Store Connect API key**, add them to GitHub (names in
`.github/workflows/release.yml`) and set the variable `MAC_RELEASE` to `true`.

## Part 8. Where updates are downloaded from

- [ ] Create a public storage bucket. The name must be globally unique, e.g. `prism-updates-` plus
      your project ID:

```powershell
gcloud storage buckets create gs://prism-updates-YOUR-PROJECT-ID --location=us-central1 --uniform-bucket-level-access
```
```powershell
gcloud storage buckets add-iam-policy-binding gs://prism-updates-YOUR-PROJECT-ID --member=allUsers --role=roles/storage.objectViewer
```

If the second command fails with "public access prevention", turn that off in the bucket's
**Permissions** tab (<https://console.cloud.google.com/storage>), then run it again.
- [ ] Your **update URL** is `https://storage.googleapis.com/prism-updates-YOUR-PROJECT-ID`. Write
      it in the values sheet.
- [ ] Let GitHub upload to the bucket without storing a password. Create a service account and a
      "workload identity" link to your GitHub repository. Replace `YOUR-PROJECT-ID`,
      `PROJECT-NUMBER`, and `OWNER/REPO` (your GitHub username and repo name, e.g.
      `yourname/prism`), then run each command:

```powershell
gcloud iam service-accounts create prism-release --display-name "Prism release uploads"
```
```powershell
gcloud storage buckets add-iam-policy-binding gs://prism-updates-YOUR-PROJECT-ID --member="serviceAccount:prism-release@YOUR-PROJECT-ID.iam.gserviceaccount.com" --role=roles/storage.objectAdmin
```
```powershell
gcloud iam workload-identity-pools create github --location=global --display-name="GitHub"
```
```powershell
gcloud iam workload-identity-pools providers create-oidc github-repo --location=global --workload-identity-pool=github --issuer-uri="https://token.actions.githubusercontent.com" --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" --attribute-condition="assertion.repository=='OWNER/REPO'"
```
```powershell
gcloud iam service-accounts add-iam-policy-binding prism-release@YOUR-PROJECT-ID.iam.gserviceaccount.com --role=roles/iam.workloadIdentityUser --member="principalSet://iam.googleapis.com/projects/PROJECT-NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/OWNER/REPO"
```

- [ ] Write in the values sheet: the **workload identity provider**
      `projects/PROJECT-NUMBER/locations/global/workloadIdentityPools/github/providers/github-repo`
      and the **release service account** `prism-release@YOUR-PROJECT-ID.iam.gserviceaccount.com`.

## Part 9. GitHub and the first release

**9.1 Put the code on GitHub**
- [ ] Create a **private** repository at <https://github.com/new> (no README, no .gitignore: the
      code has them). It must be the `OWNER/REPO` you used in Part 8.
- [ ] Nothing is committed yet. Claude can make the first commit and push it for you; just ask.

**9.2 Settings GitHub needs**

In the repository: **Settings → Secrets and variables → Actions**.
- [ ] **Variables** tab → **New repository variable**, one for each:

| Name | Value |
|---|---|
| `PRISM_UPDATE_URL` | update URL (Part 8) |
| `PRISM_UPDATE_BUCKET` | `gs://prism-updates-YOUR-PROJECT-ID` |
| `MAIN_VITE_PRISM_API_URL` | API URL (Part 5) |
| `MAIN_VITE_PRISM_FIREBASE_API_KEY` | Web API key (Part 2.2) |
| `MAIN_VITE_PRISM_FIREBASE_PROJECT_ID` | project ID |
| `MAIN_VITE_PRISM_GOOGLE_CLIENT_ID` | Desktop client ID (Part 6.2) |
| `GCP_WORKLOAD_IDENTITY_PROVIDER` | from Part 8 |
| `GCP_RELEASE_SERVICE_ACCOUNT` | from Part 8 |
| `AZURE_SIGN_ENDPOINT` | signing endpoint (Part 7) |
| `AZURE_SIGN_ACCOUNT` | signing account name |
| `AZURE_SIGN_PROFILE` | certificate profile name |
| `AZURE_SIGN_PUBLISHER` | publisher name, exactly as validated |

- [ ] **Secrets** tab → **New repository secret**, one for each:

| Name | Value |
|---|---|
| `MAIN_VITE_PRISM_GOOGLE_CLIENT_SECRET` | Desktop client secret (Part 6.2) |
| `AZURE_TENANT_ID` | Directory (tenant) ID (Part 7) |
| `AZURE_CLIENT_ID` | Application (client) ID (Part 7) |
| `AZURE_CLIENT_SECRET` | client secret value (Part 7) |

- [ ] **Settings → Environments → New environment** → name `release` → tick **Required
      reviewers** and add yourself. Every release then waits for your click before anything is
      uploaded.

**9.3 A build on your own computer** (for testing before a real release)
- [ ] Copy `.env.example` to `.env.production` and fill in the same values as the variables
      above. This file is ignored by git and never committed.
- [ ] Run `npm run dist`. The installer appears in `dist/`. It is unsigned, which is fine for your
      own testing. Use it for the test purchase in Part 5.5.

**9.4 Release 1.0.0**
- [ ] Ask Claude to tag the release, or run `git tag v1.0.0` then `git push origin v1.0.0`.
- [ ] On GitHub, open **Actions → Release**. Wait for the checks and the Windows build, then
      click **Review deployments → Approve**.
- [ ] Test on a **clean** Windows PC, one that has never had Prism. Windows Sandbox or a friend's
      PC works. Install from `<update URL>/Prism-1.0.0-win-x64.exe`, check Windows shows your
      publisher name, then: sign up, verify email, ask Claude, buy Pro in test mode, and check
      Settings → Prism account.
- [ ] Test updates: bump the version in `package.json` to `1.0.1`, release `v1.0.1`, and check
      the 1.0.0 install offers the update within a few hours, or right away after a restart.

## Part 10. Legal pages and support

These pages go on the website (`https://<project-id>.web.app`), which a separate session will
build. Get legal advice if you can; these are the points they must cover:
- [ ] **Terms of service**: the plans and prices; what credits are; that included credits
      reset on the 1st of each month (UTC); that bought credits don't expire while the account is
      open; fair-use limits; automatic top-up (off by default, capped by the user's monthly
      limit); cancelling; refunds; ending accounts for abuse.
- [ ] **Privacy policy**: what Prism's server stores (email, plan, usage counts, never what users
      ask or what Claude answers); Google data and Google's **Limited Use** rules (required for
      Google's review); Stripe for payments; Anthropic as the AI provider; how to export and
      delete your data (Settings → Prism account).
- [ ] **Refund policy** and how to contact support.
- [ ] If you sell to the EU or UK: VAT (Stripe Tax can handle it), and wording about the 14-day
      right of withdrawal for digital services.

---

## What's built, and what isn't

Everything in the code is done and tested against stand-ins (fake Stripe, fake Anthropic). None of
it has run against the real Google, Stripe or Anthropic services yet; that happens as you work
through this guide.

- **Not tested:** a Mac version (and Intel Macs aren't supported).
- **Not tested with real services:** Google sign-in and Google's review, real Stripe payments,
  usage-alert emails through the Trigger Email extension.
- **Still to do:** the website and its legal pages (separate session).

---

## Values sheet

Public values only. Keep secrets in your password manager.

| Value | Where it comes from | Yours |
|---|---|---|
| Project ID | Part 1 | |
| Project number | Part 2.1 | |
| Website | `https://<project-id>.web.app` | |
| Support email | Part 1 | |
| Firebase Web API key | Part 2.2 | |
| API URL | Part 5.1 | |
| Stripe price IDs (test): Pro monthly, Pro yearly, 600, 1,600 | Part 4.2 | |
| Stripe price IDs (live): same four | Part 5.5 | |
| Google Desktop client ID | Part 6.2 | |
| Signing endpoint, account, profile, publisher | Part 7 | |
| Azure tenant ID, client ID | Part 7 | |
| Update bucket and update URL | Part 8 | |
| Workload identity provider, release service account | Part 8 | |
| GitHub repository (`OWNER/REPO`) | Part 9 | |

Secrets (password manager only): Anthropic API key, Stripe secret keys (test and live), Stripe
webhook signing secrets, Azure client secret, Google Desktop client secret, Gmail app password.
