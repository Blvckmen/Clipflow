# Clipment implementation status

This file records what works, what is built but hidden or switched off, and the limits to know about. For an overview, see [`README.md`](README.md). For setup, see [`DEPLOY.md`](DEPLOY.md) and [`worker/README.md`](worker/README.md).

## Working

### Accounts and sign-in

- **Sign-in modes.** `AUTH_MODE` selects one of three:
  - `access`: Cloudflare Access, set by the deploy script by default
  - `app`: Clipment's own sign-in with Twitch or Google, with `CLIPFLOW_PUBLIC=1`
  - `sites`: Codex Sites hosting, and the local mock sign-in

  A Clipment session cookie is checked first in every mode.
- **Before going public.** The deploy refuses to drop Access while any workspace made through Access has no Twitch account linked, because its owner would be locked out.
- **Sign-ups** are closed by default. `CLIPFLOW_SIGNUPS=open` lets anyone with a Twitch account create a workspace.
- **Isolation.** Every query is scoped to the signed-in workspace, and for the worker API to the token's workspace. `tests/isolation.test.mjs` checks this with two workspaces.
- **Your data.** A workspace can export its data and delete itself. Posts already published on a platform can't be reached from here, and the dashboard says so.

### Worker

- **Pairing.** The dashboard shows an 8-character code that works once, for 10 minutes. The PC trades it for a token, and only the token's SHA-256 is stored.
- **Setup and updates.** On Windows, setup is one script. It installs Node.js, Python, FFmpeg and Ollama with winget, and then the Python packages. A worker installed from the download updates itself after each deploy. It backs up the files it replaces, and on Windows it rolls back if the new version keeps crashing.
- **Health.** The worker reports disk space, its tools, its models and its settings. **Settings → This PC** turns those into plain problems and fixes, and shows each setting's state: Saved, then Waiting for this PC, then Applied. **Test my setup** makes one real clip from 30 seconds of a live channel.
- **Recovery.** A recording left "in progress" by a PC that stopped checking in is closed after a while, so it isn't counted or kept forever.

### Finding moments

- **Recording.** Live channels are recorded into a rolling buffer. A channel can also have scheduled recording times in the owner's time zone.
- **Triggers.**
  - Twitch chat spikes, and `!clip`.
  - Big TikTok gifts and battle endings, through Euler Stream, an unofficial relay that is off unless `EULER_API_KEY` is set.
  - Timed clips.
  - Viewers' Twitch clips, through the site's Twitch app or the worker's own.
- **Coverage.**
  - **Live:** between triggers, back-to-back windows of about 3 minutes are rated by the local AI. Windows with no moment rated 6/10 or higher are dropped. These checks use at most 70% of the daily limit.
  - **After the stream:** a full pass reads the whole transcript.
  - **Recordings → coverage** shows how much of each channel's live time was captured.
- **Whole streams.**
  - **Storage:** recordings stay on the PC at roughly 1–3 GB an hour. A 360p preview goes to R2, uploaded in parts.
  - **Suggestions:** up to 12 per recording, from loudness, chat and on-screen game banners (RapidOCR).
  - **Imports:** Twitch, Kick and YouTube links can be imported, and video files up to 2 GB uploaded from the browser.
  - **Expiry:** recordings expire after the workspace's retention period, 7 days by default.
- **Virality score.** Each clip gets a 0–100 score from why it was clipped and what was happening, so the best are reviewed and posted first.

### Clips

- **Rendering.** Each clip keeps an unframed source and its transcript, and is rendered from them with an edit, so an edit can be saved and rendered again. A clip's first render uses the channel's saved look, or the workspace's.
- **Hooks and captions.** Opening hook titles and post captions come from the transcript, or from the local Ollama writer when it is running. Nothing waits on the AI.
- **Editor.** It has four steps: Cut & frame, Text, Extras, and Review & post. It also has:
  - templates and layout warnings
  - split-screen backgrounds
  - a zoomable timeline and saved versions
  - transcript corrections and downloads
  - background music turned down (Demucs), and colour emoji
- **Review.** Review mode holds new clips as pending. The phone review feed works by swiping. Rejecting a clip asks for a reason, and reasons are totalled over the last 30 days.
- **AutoCut.** This makes a 15–45 second montage from ticked clips. The site plans it from the data already stored, and the worker cuts it.
- **Highlight videos.** These are 16:9 compilations for YouTube, made on request or every Monday.

### Publishing and analytics

- **Zernio.** Publishing goes through Zernio to TikTok, Instagram, YouTube, Facebook, X and Threads. A workspace can add its own Zernio keys, or use the site-wide key. Keys are encrypted with `TOKEN_KEY`.
- **Who posts what.** Each channel chooses which accounts it posts to. A channel's posting rules (credit line, campaign hashtags, mentions, ad label and accepted lengths) are applied to every post of its clips.
- **Posting plan.** For each account, the plan checks in order:
  1. the account's daily limit, counted over a rolling 24 hours with drafts included
  2. a minimum gap between posts
  3. TikTok's 15 uploads a day

  An account set to "hold when full" holds clips for review instead of queueing them.
- **TikTok.** TikTok can post directly or to drafts, so the creator sees each post first. Past the limit, **Post it yourself** opens the share sheet or TikTok's upload page.
- **Signed links.** Each approved clip is sent as a signed video link that is valid for 24 hours. Only clips approved after an account was connected are posted.
- **Analytics.** Views, likes, comments, shares and saves come from Zernio every hour. Results are summed per channel and per account, and "what does best" insights use medians, so one viral post doesn't decide.
- **Calendar.** A week view shows when each post goes out.
- **Alerts.** Optional Discord alerts say when clips are waiting for review and when the PC goes offline, falls behind or comes back. Each problem sends one message when it starts and one when it clears. The webhook is stored encrypted.

### Billing

- **Plans.** Streamer is $12 a month for 1 channel and 3 accounts. Clipper / Agency is $49 a month for 10 channels and 20 accounts.
- **Trial.** New workspaces get a 14-day trial with Agency limits. Workspaces from before billing are "comped", which means never limited.
- **Stripe.** Checkout and the billing portal are Stripe's own pages. Webhooks are verified with the endpoint's signing secret.

### Clean-up (once-a-minute cron)

- **Sources.** Editable sources are deleted after `SOURCE_KEEP_DAYS` (10 by default). The finished clip stays, but it can no longer be edited. Clips waiting for review, waiting for a render, or needed by a highlight video keep their source.
- **Recordings and uploads.** Recordings expire after their retention period. Upload sessions that were never finished expire after 24 hours.

## Built but hidden

These features work, but `lib/shown-features.mjs` hides them because the live database showed no one using them on 2026-12-04. Their code, APIs and data are kept, and setting a flag to `true` brings a feature back.

- **Team review.** Invited clippers react to clips (🔥 👍 👎 ✂️) with notes, and can record reaction takes.
- **Translations.** An account's post language.
- **Saved text looks** in the editor.
- **The `!clip` setting.** The command itself keeps working with its current setting.

## Off by default

- **Billing.** Without `STRIPE_SECRET_KEY`, nothing is limited.
- **Public sign-in and open sign-ups.** These need `CLIPFLOW_PUBLIC=1` and `CLIPFLOW_SIGNUPS=open`.
- **Optional worker extras:**
  - **TikTok LIVE events:** needs `EULER_API_KEY`.
  - **Background music separation:** needs Demucs, about 1–2 GB.
  - **Colour emoji:** needs `uharfbuzz` and `freetype-py`.
  - **On-screen text reading:** needs RapidOCR.
  - **The AI writer:** needs Ollama and a model.

## Known limits

- **The worker PC must be on.** It records only while the PC is awake and online. Clips picked from a recording are cut from the full-quality file on that PC, so it must still have the file.
- **Live detection is polling**, not push, so a stream can be noticed up to one check interval late.
- **Chat.** Kick and YouTube chat aren't read, because both need registered API apps. TikTok LIVE events depend on an unofficial relay that can stop working whenever TikTok changes. Kick clips made by viewers aren't imported.
- **Limits and quotas.** TikTok accepts about 15 uploads per account per rolling day from apps, and drafts count towards that. Platform limits and Zernio's plan apply on top of Clipment's own limits.
- **Finished clips stay in R2** until they are deleted. Only sources, previews and uploads are cleaned up automatically.
- **Uploads.** At most five uploaded videos are kept per workspace. A browser upload can't resume after the page is closed.
- **YouTube imports** may need a cookies file from the user (`YTDLP_COOKIES`). Clipment never reads browser cookies itself.
- **Separate data.** A Cloudflare deployment doesn't share data with a Codex Sites deployment.

## Platform constraints

A channel being public doesn't grant the right to republish its content, so only record and post channels you have permission for. Each platform's API terms, posting limits and app review still apply. Zernio covers the app approvals, not the rights to the content.
