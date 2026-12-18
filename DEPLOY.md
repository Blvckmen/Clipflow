# Deploying Clipment to your Cloudflare account

`npm run deploy` builds Clipment and deploys it to your own Cloudflare account as a
Worker, with sign-in handled by Cloudflare Access. It is safe to re-run: it reuses the
database, storage bucket and Access applications it created before, and applies only
new database migrations.

## One-time setup

1. **Cloudflare account** — sign up at dash.cloudflare.com (free).
2. **workers.dev subdomain** — open **Workers & Pages** once and accept the suggested
   subdomain. The site will live at `https://clipflow.<subdomain>.workers.dev`.
3. **Zero Trust team** — open **Zero Trust** once, choose a team name and the **Free**
   plan (up to 50 users). This is what provides the sign-in page.
4. **R2 (optional)** — open **R2** and enable it to store clip files in the dashboard so
   they can be played and downloaded there. Without it, clips stay on the worker machine.
5. **API token** — **My Profile → API Tokens → Create Token → Custom token** with:
   - Account · Workers Scripts · Edit
   - Account · D1 · Edit
   - Account · Workers R2 Storage · Edit
   - Account · Access: Apps and Policies · Edit
   - Account · Access: Organizations, Identity Providers, and Groups · Read
   - Account · Account Settings · Read
6. **`.env`** in the project root (already git-ignored — never commit it or paste the token anywhere):

   ```ini
   CLOUDFLARE_API_TOKEN=...
   CLIPFLOW_ACCESS_EMAILS=you@example.com
   # Optional:
   # CLOUDFLARE_ACCOUNT_ID=...          only needed if the token can see several accounts
   # CLIPFLOW_WORKER_NAME=clipflow
   # CLIPFLOW_HOSTNAME=clips.example.com  a custom domain on a zone in this account
   ```

## Deploy

```sh
npm run deploy:check   # read-only: confirms the token and every prerequisite
npm run deploy         # build, create what's missing, migrate, deploy, smoke-test
```

The final smoke test confirms that the dashboard redirects to the Access sign-in page and
that `/api/worker/*` answers the worker directly (it uses its own bearer token, so it is
exempt from Access). Then sign in, open **Connect worker**, create a token and point the
worker at the site (see `worker/README.md`).

## Publishing to TikTok, Instagram and YouTube (Zernio)

The simple way to publish. [Zernio](https://zernio.com) already has approved apps for each platform, so there is
no Meta app, Google audit or TikTok review to go through.

Everything is set up in the dashboard, under **Connections → Social accounts**; no code change or redeploy:

1. Create a Zernio account and copy its API key (zernio.com → Settings → API keys). Paste it into **Zernio API
   key** and save. Clipment checks it with Zernio and stores it encrypted with `TOKEN_KEY`; it is never shown again.
2. Press a platform (TikTok, Instagram, YouTube, Facebook, X, Threads) to connect an account with that platform's
   own sign-in. You come back to Clipment with the account added. Accounts already connected on zernio.com are
   picked up when the key is saved, or with **Refresh**.
3. The first accounts post every streamer's clips; change that per streamer under **Streamers → Posts to**.
   **Options** on a TikTok or YouTube account sets how it posts (below). **Disconnect** removes it on Zernio too.

Optionally, `ZERNIO_API_KEY=sk_...` in `.env` (uploaded by `npm run deploy`) is a site-wide key for workspaces
that have not entered their own.

## Viewers' Twitch clips

To import the clips viewers make on Twitch, the site needs one Twitch app for everyone: register one at
dev.twitch.tv (no OAuth redirect is used; any URL works), then put `TWITCH_CLIENT_ID=...` and
`TWITCH_CLIENT_SECRET=...` in `.env`. `npm run deploy` sends the ID as a setting and the secret as a secret. Workers
then look clips up through `/api/worker/twitch` (worker token only; users, clips and videos lookups only), so no
customer creates a Twitch app. A worker with its own `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET` in `worker/.env`
keeps using those.

Each approved clip is sent to Zernio as a signed video link (valid 24 hours) and published right away. Retries,
the daily limit and pausing work as below. YouTube gets the caption's first line as its title and the account's
visibility (public by default). TikTok asks that the creator has seen each post, so by default clips you approve
yourself in review mode are published and clips approved automatically go to your TikTok drafts; a TikTok
account's options can instead always publish or always use drafts, and set who can watch and comments. Test locally against a fake Zernio with
`npm run build` then `npm run test:zernio`.

## Local transcript-based post captions

Post captions are composed from the worker's saved Whisper transcript using local code. No OpenAI or Anthropic key, model service, or per-caption API fee is required. Whisper still needs to be installed on the worker and downloads its speech model on first use.

Enable **Transcribe clips** in Settings. Under Publishing preferences, **Create post captions from transcripts** chooses a spoken excerpt, credits the streamer and adds keyword hashtags. Only words inside the saved trim are used, including saved corrections. Extra hashtags accepts #tags, not natural-language AI instructions. With no usable transcript, the configured fallback caption is used.

Under **Clip library > Edit > Post caption**, generate a caption from the saved transcript or type your own. Manual captions are preserved. Saving a clip edit invalidates a locally generated caption so it is regenerated for the new trim. Previously saved AI captions remain unless explicitly replaced.

## Publishing keys and the publisher

Instagram is posted to through Zernio like the other platforms. (Direct Instagram Login, with its own Meta app,
was removed on 2026-12-04; `INSTAGRAM_APP_ID` and `INSTAGRAM_APP_SECRET` are no longer read.)

The deploy script generates `TOKEN_KEY` (encrypts stored secrets such as workspaces' Zernio keys and Discord
webhooks) and `MEDIA_KEY` (signs the temporary video links platforms download from) and saves them to `.env`.
Keep them: changing `TOKEN_KEY` makes stored keys unreadable, so they would need adding again.

A once-a-minute cron trigger publishes. Only clips approved after the account was connected are posted, at
most the daily limit per day; pausing or stopping automation pauses publishing. Test the whole flow locally
against a fake Zernio with `npm run build` then `npm run test:publishing` and `npm run test:zernio`.

## How sign-in works

The app reads `AUTH_MODE`:

- `sites` (default) — identity headers from Codex Sites hosting, and the local mock sign-in.
- `access` (set by the deploy script) — only a verified Cloudflare Access token
  (`Cf-Access-Jwt-Assertion`, checked against the team's signing keys and the application's
  audience tag). Sites headers are ignored in this mode because a client could send them itself.

- `app` (set by the deploy script with `CLIPFLOW_PUBLIC=1`) — only Clipment's own sign-in
  (Sign in with Twitch). Access tokens and Sites headers are both ignored.

In every mode a Clipment session cookie (Sign in with Twitch) is checked first.

Data is stored per Access user. A deployment on Cloudflare starts with an empty database;
it does not share data with a Codex Sites deployment.

Every query is limited to the signed-in workspace (or, for the worker API, the token's workspace).
`tests/isolation.test.mjs` checks this with two workspaces: the second can't list, read or change the
first's clip or channel. Run it against a local dev server, whose sign-in has a second user
(`/signin-with-chatgpt?as=2`): `npm run dev -- --port 5199`, then `node --test tests/isolation.test.mjs`.

### Sign in with Twitch, and opening sign-ups

Sign in with Twitch uses the site's Twitch app (`TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`). In
the app's settings at <https://dev.twitch.tv/console/apps> add the OAuth Redirect URL
`https://<your site>/api/auth/twitch/callback`.

1. **Link Twitch.** While Access still guards the dashboard, open Settings → Sign-in → Link
   Twitch. That Twitch account then signs in to your existing workspace.
2. **Drop Access.** Set `CLIPFLOW_PUBLIC=1` in `.env` and deploy. The deploy refuses while any
   workspace made through Access has no Twitch account linked (its owner would be locked out),
   then removes the dashboard's Access application and sets `AUTH_MODE=app`. The worker API and
   signed media links never needed Access.
3. **Open sign-ups.** `CLIPFLOW_SIGNUPS=open` lets anyone with a Twitch account create a
   workspace. Until then (the default, closed) only accounts already linked can sign in.

**Staying public.** Keep `CLIPFLOW_PUBLIC=1` in `.env` for good. Every deploy without it creates
the dashboard's Access application again and switches back to `AUTH_MODE=access`, so signed-out
visitors meet the Access login instead of the home page. Before deploying, run
`npm run deploy:check`: in public mode it prints a `public:` line. If that line is missing, the
next deploy brings Access back.

**Before opening sign-ups**, two things apply to every new workspace:

- A workspace with no Zernio key of its own posts through the site-wide `ZERNIO_API_KEY`, so on
  your Zernio plan and account.
- Without `STRIPE_SECRET_KEY`, nothing is limited.

Keep sign-ups closed until billing is on and each workspace brings its own Zernio key.

The worker download (Connect worker → Download the worker) is uploaded to R2 by each deploy and
served only to signed-in people (`/api/downloads/worker`); it's no longer a static file.

## Social caption generator

Choose a recorded clip or enter a transcript/description to produce three template variations. Captions are built by the app without external AI requests. Tone, length, emoji and hashtag controls are supported; outputs are excerpts and templates, not creative AI rewrites. Generation and copying do not publish a post. Missing clip transcripts produce an explanation instead of fabricated content.

Drafts are temporary. Limits count Unicode code points: Short 240, Medium 700, Long 1,400, capped at 280 for X. Review Whisper transcription errors before sharing.
