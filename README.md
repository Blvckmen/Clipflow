# Clipment

Clipment turns live streams into short vertical clips and posts them for you.

You add the Twitch, YouTube or Kick channels you want to follow. A worker on your own machine watches them, records whoever is live and cuts a clip when something happens. It then frames the clip to 9:16, adds captions and uploads it to the dashboard. There you approve or reject each clip, and approved clips are published to Instagram as Reels.

It has two parts:

| Part | Where it runs | What it does |
| --- | --- | --- |
| **Dashboard** (this folder) | Cloudflare Workers | Channels, settings, the clip review queue, connected accounts, publishing |
| **Clip worker** (`worker/`) | Your own machine, in Docker or as a Windows task | Live checks, recording, highlight detection, transcription, rendering |

> The project started as Clipflow, and the code still uses that name. You'll see it in the `CLIPFLOW_*` environment variables, the default `clipflow` Worker name, the "Clipflow worker" Windows task and the `lib/clipflow.ts` module. These names are kept as they are so existing setups keep working.

The split exists because a Cloudflare Worker can't run FFmpeg or hold a stream open for hours. The worker does that heavy media work on hardware you control and talks to the dashboard over a small authenticated API.

## How a clip is made

1. **Live check.** Each enabled channel is checked every `LIVE_CHECK_SECONDS` with `streamlink --json`, which downloads no media. The result is reported to the dashboard as live, recording, offline or check failed.
2. **Rolling buffer.** Each live channel is recorded into a buffer of the last 240 seconds, kept on disk as 6-second segments. Clips are cut from this buffer, so the moment that triggered a clip is never missed.
3. **Highlight detection.** A clip is triggered in one of two ways:
   - **Twitch chat spike.** Chat is read anonymously. A spike is at least 6 messages in 10 seconds *and* 2.5× the channel's typical rate, measured as the median over the last 5 minutes.
   - **Loudest moment.** This works on every platform. If nothing has been clipped for a while, the loudest recent stretch is taken instead. Kick and YouTube rely on this alone, because reading their chat needs registered API apps.
4. **Placement and edges.** The worker places the clip using loudness plus chat activity 4 seconds later, since viewers react after the moment. It then moves the start and end to the nearest sentence boundary in the transcript.
5. **Render.** The transcript comes from faster-whisper and is reused for the captions. FFmpeg renders the clip at 720×1280, using blurred-background, centre-crop or letterbox framing.
6. **Upload.** The worker reports the clip, then uploads the file. The dashboard accepts the upload only if its SHA-256 and size match what was reported, and stores it in R2.
7. **Review.** In review mode new clips wait in the Clip library. In automatic mode they are approved as they arrive. Each clip records its trigger: chat spike or loudest moment.
8. **Publish.** A once-a-minute cron trigger posts approved clips as Instagram Reels. It respects your daily limit and Instagram's own 24-hour limit.

Worker settings and their defaults are documented in [`worker/README.md`](worker/README.md).

## Stack

- **Dashboard:**
  - Next.js (App Router) on [vinext](https://github.com/cloudflare/vinext), React 19, TypeScript
  - Tailwind CSS 4, shadcn/ui, Radix UI, React Hook Form, Zod, Recharts
- **Data:** Cloudflare D1 (SQLite) with Drizzle ORM migrations. Clip files are kept in Cloudflare R2.
- **Sign-in:** Cloudflare Access, with every Access JWT verified against the team's signing keys and the application's audience tag.
- **Worker:** Node.js 24, FFmpeg, streamlink, faster-whisper (Python), and a local SQLite queue. It runs in Docker or as an always-on Windows scheduled task.
- **Publishing:** Instagram API with Instagram Login.

## Security choices

- **Worker tokens.** Only the token's SHA-256 is stored, and the token is shown once. Creating a new token revokes the old one. The worker uses this bearer token, not Access, so `/api/worker/*` is exempt from the Access policy.
- **Identity.** In `access` mode, identity comes only from a verified `Cf-Access-Jwt-Assertion`. Any identity headers a client sends are ignored. Every query is scoped to the signed-in user.
- **Instagram tokens** are encrypted with AES-GCM (`TOKEN_KEY`) and never reach the browser. Long-lived tokens are refreshed before they expire, and an account whose token is revoked is marked for reconnection.
- **Media links.** Instagram downloads each video from a signed link (`MEDIA_KEY`) that expires after three hours. The R2 bucket is never public.
- **No duplicate posts.** There is one post row per clip per platform, and a container Instagram has already published is never published again.

## Run it locally

You need Node.js 22.13 or later.

```sh
npm run install:ci   # one locked install
npm run dev          # dashboard with hot reload, from port 5173
```

Local development signs you in with a mock user on loopback only; production never includes it. For D1-backed local previews, run `npm run build` and then `npm start`. After a schema change, run `npm run db:generate`.

To point a worker at your local dashboard, see [`worker/README.md`](worker/README.md).

## Deploy

[`DEPLOY.md`](DEPLOY.md) covers deploying to your own Cloudflare account. It includes:

- the one-time setup
- the API token scopes
- the optional Instagram app

In short:

```sh
npm run deploy:check   # read-only check of the token and prerequisites
npm run deploy         # build, create what's missing, migrate, deploy, smoke-test
```

## Tests

```sh
npm run test:unit         # Access JWT verification, token encryption, signed links
npm run test:api          # dashboard API integration tests
npm run test:publishing   # end to end against a fake Instagram (run npm run build first)
cd worker && npm test     # scheduling, validation, framing, captions, highlight detection
```

## Status

See [`IMPLEMENTATION.md`](IMPLEMENTATION.md) for what works today, what doesn't yet, and the known limits.

## Use responsibly

A channel being public doesn't give you the right to republish its content. Only capture and post channels you have permission to record and repost, and follow each platform's terms.
