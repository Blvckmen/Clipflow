# Clipment implementation status

This file records what works today, what does not, and the limits to know about. For an overview and setup, see [`README.md`](README.md), [`DEPLOY.md`](DEPLOY.md) and [`worker/README.md`](worker/README.md).

## Working

### Dashboard

- **Saved per user.** The dashboard saves each user's:
  - Twitch, YouTube and Kick channels
  - global control: running, paused or stopped
  - per-channel enable and pause
  - clip length, captions and framing: blurred background, centre crop or letterbox
  - daily limit, review mode, destinations and post caption template
  - an activity log
- **Storage.** Records live in D1 and every query is scoped to the signed-in user. A change and its activity-log entry are committed in one D1 batch.
- **Sign-in.** Sign-in follows `AUTH_MODE` (see DEPLOY.md):
  - `access` is set by the deploy script. It accepts only a verified Cloudflare Access JWT, checked against the team's signing keys and the application's audience tag. Signing keys are cached for an hour, with at most one forced refresh a minute.
  - `sites` is the default, for Sites hosting and the local mock sign-in.

### Worker connection

- **Tokens.** A user creates a worker token in **Connect worker**. Only its SHA-256 is stored, and creating a new token revokes the old one.
- **API.** The worker reads its settings from `GET /api/worker/config` and reports live status to `POST /api/worker/status`. It reports finished clips to `POST /api/worker/clips` and uploads them to `PUT /api/worker/clips/:id/file`.
- **Uploads.** An upload must match the reported SHA-256 and size. It is then stored in R2 (`BUCKET`). Without a bucket the endpoint returns 501 and the file stays on the worker.
- **Errors.** The worker's most recent error is shown in the dashboard with the tool's own output.
- **Connection state.** `engine.connected` means the worker polled within the last five minutes.

### Capture and highlights (worker)

- **Live detection.** Detection is polling. Each enabled channel is checked with `streamlink --json` every `LIVE_CHECK_SECONDS`, and only channels confirmed live are recorded. A status older than 15 minutes is shown as unchecked.
- **Rolling buffer.** Live channels are recorded into a buffer of 6-second segments, 240 seconds by default.
- **Twitch chat spikes.** Chat is read anonymously. A spike is at least 6 messages in 10 seconds and `CHAT_SPIKE_FACTOR` (2.5) times the channel's 5-minute median.
- **Loudest moment.** This is the fallback, and on Kick and YouTube it is the only trigger.
- **Placement and edges.** Clips are placed using loudness plus chat 4 seconds later. Their edges are snapped to transcript sentence boundaries. faster-whisper writes the captions, and FFmpeg renders at 720×1280.
- **Control.** Recording follows control at every poll: pausing or stopping ends recordings and cancels processing. If the dashboard can't be reached, all recordings stop.
- **Limits and retries.** The daily limit applies per channel per UTC day. A failed recording is retried with backoff from 30 seconds up to 5 minutes, after a fresh live check.
- **Delivery.** Reports and uploads are retried until the dashboard accepts them. Local files are deleted after `RETENTION_HOURS`.
- **Hosting.** The worker runs in Docker, or as an always-on Windows scheduled task that restarts it when it exits.

### Review

- **Review mode.** New clips arrive pending. In automatic mode they are approved on arrival.
- **Clip library.** Owners can approve, reject or reset clips. The library has filters, per-row actions, and a review player that moves to the next pending clip.
- **Triggers.** Each clip records its trigger: chat spike or loudest moment.
- **Playback.** Clips stream from `GET /api/clips/:id/file`, with Range requests supported.
- **Deleting.** Deleting a clip removes the R2 object first.

### Publishing (Instagram Reels)

- **Connection.** Instagram Login connects one professional account per user. The OAuth `state` is tied to the browser by a short-lived HttpOnly cookie.
- **Tokens.** Tokens are encrypted with AES-GCM (`TOKEN_KEY`). Long-lived tokens are refreshed within 10 days of expiry. A revoked or expired token marks the account as needing reconnection.
- **Cron.** A once-a-minute cron trigger queues approved, uploaded clips. It only takes clips approved *after* the account was connected; the existing backlog is never posted.
- **One post per run.** Each run does one step per account: it starts one Reel container or checks one that is processing.
- **Media links.** Instagram fetches each video from a signed link (`MEDIA_KEY`) that is valid for three hours.
- **Limits.** Posting respects the user's daily limit and Instagram's own publishing quota. Pausing or stopping automation pauses publishing.
- **No duplicates.**
  - Each clip gets one post row per platform.
  - If a container reports `PUBLISHED`, an earlier publish call worked even though its response was lost, so it is not published again.
  - A clip rejected or deleted after it was queued is dropped.
- **Failures.** A failed post is retried up to 3 times with growing backoff. A container that is still processing after 15 minutes is retried from scratch.
- **Disconnecting.** Disconnecting drops posts that haven't been sent and keeps the published history.

### Tests

- `npm run test:unit` covers Access JWT verification, encryption and signed links.
- `npm run test:api` covers dashboard API integration.
- `npm run test:publishing` runs the publishing flow end to end against a fake Instagram.
- `worker/`: `npm test` covers scheduling, validation, framing, captions and highlights. `npm run test:captions` covers caption chunking.

## Not built yet

- **Other destinations.** TikTok, YouTube, Facebook and X can be selected as destinations, but nothing posts to them. Their connection cards describe setup only and do not perform OAuth.
- **Analytics.** The API returns `analytics: null`, and the Analytics view is an empty state. No numbers are simulated.
- **Push-based live detection** (Twitch EventSub, Kick webhooks). Polling means a stream can be detected up to one check interval late, and "check failed" means the check failed, not that the channel is offline.
- **Chat on Kick and YouTube.** Both need registered API apps. Kick's web chat uses an undocumented token flow, which is deliberately not used.
- **R2 retention.** There is none: clips stay in R2 until they are deleted.
- **More than one worker per user.** A user has one worker token at a time. `MAX_CAPTURES` (default 1) caps how many channels that worker records at once.

## Known limits

- **Worker uptime.** The worker records only while its machine is awake and online. On a laptop, a sleeping machine records nothing.
- **Cron throughput.** Publishing does a bounded amount of work per account per minute. Even when nothing fails, a post takes at least two cron runs: one to create the container and one to publish it.
- **Sign-in on Sites.** On Sites hosting, the worker's bearer token must reach the app. If the Site's private access boundary blocks unauthenticated requests first, the worker can't connect. On Cloudflare, `/api/worker/*` is exempt from Access by design, and the deploy script's smoke test checks this.
- **Separate data.** A Cloudflare deployment starts with an empty database and does not share data with a Sites deployment.

## Platform constraints

A channel being public doesn't grant the right to republish its content, so only capture and post channels you have permission for. The YouTube Data API is not a stream downloader. TikTok's public posting API needs an audit, and its consent requirements may conflict with unattended cross-posting. Check account and app eligibility separately for every provider.

## Before adding a destination

- Add an OAuth adapter:
  - Use state, and PKCE where the provider supports it.
  - Encrypt and refresh tokens.
  - Revoke access on disconnect.
- Add a publishing adapter that is idempotent per clip and platform. It should reconcile uncertain responses before retrying.
- Test end to end against each authorised test account:
  - Confirm daily caps, quota handling and duplicate prevention under concurrent cron runs.
  - Confirm that pausing or stopping during upload and retries pauses posting.
  - Confirm expired and revoked tokens.
