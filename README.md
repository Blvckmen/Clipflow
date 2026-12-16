# Clipment

Clipment turns live streams into short vertical clips and posts them.

You add the Twitch, Kick, YouTube or TikTok channels you want clipped. A worker on your own PC records them and finds the moments worth keeping, using chat spikes, `!clip`, viewers' own Twitch clips, loudness and a local AI that rates each stretch of the stream. It frames each clip to 9:16 with subtitles and an opening title and uploads it to the dashboard.

In the dashboard you review clips, which you can also do with a swipe on a phone. You edit them in a four-step editor and post them to TikTok, Instagram, YouTube, Facebook, X and Threads, with the posting spread across the day.

> The project started as Clipflow, and the code still uses that name. You'll see it in the `CLIPFLOW_*` environment variables, the default `clipflow` Worker, D1 database and R2 bucket, the "Clipflow worker" Windows task, `Setup Clipflow.cmd` and `lib/clipflow.ts`. These names are kept as they are, because renaming them would break existing deployments and worker installs.

## Two parts

| Part | Where it runs | What it does |
| --- | --- | --- |
| **Dashboard** (this folder) | Cloudflare Workers, with D1 and R2 | Sign-in, channels, recordings, the clip library and editor, review, publishing, analytics, settings, billing |
| **Worker** (`worker/`) | The creator's own PC: Windows, or any machine with Docker | Live checks, recording, moment finding, transcription, rendering, uploads |

A Cloudflare Worker can't run FFmpeg or hold a stream open for hours. So the heavy media work runs on hardware the creator already owns, and the worker talks to the dashboard over a small API that uses a bearer token. This keeps hosting cheap and keeps whole recordings on the creator's PC.

On Windows, the worker installs with one double-click: `Setup Clipflow.cmd` plus a pairing code from the dashboard. A worker installed from the dashboard's download then updates itself after each deploy. On Windows, it rolls back if the new version keeps crashing.

## What it does

### Finding moments (worker)

- **Live recording.** Each enabled channel is checked with `streamlink`, and live channels are recorded into a rolling buffer of 6-second segments. Clips are cut from the buffer, so the moment that set a clip off is never missed.
- **Triggers.**
  - Twitch chat spikes: at least 6 messages in 10 seconds and 2.5× the channel's own median.
  - `!clip` in chat.
  - Big TikTok gifts and battle endings, through an optional unofficial relay.
  - Optional timed clips.
- **Coverage of the rest of the stream.** Between triggers, the stream is checked in back-to-back windows of about 3 minutes. A local model (Ollama) rates each window, and a window with no moment rated 6/10 or higher is dropped. Kick and YouTube rely on this alone.
- **Viewers' Twitch clips.** The most-viewed clips viewers made are imported and remade in the channel's look.
- **Whole-stream recording.** Each stream is kept on the PC. A 360p preview goes to the dashboard, where you pick moments yourself or start from up to 12 suggestions. Suggestions come from loudness, chat and on-screen game banners such as "VICTORY ROYALE", read with OCR. Past broadcasts and YouTube links can be imported, and video files up to 2 GB uploaded.
- **Each clip.**
  - **Placement and edges:** it's placed using loudness plus chat a few seconds later, and its edges are snapped to sentence boundaries in the faster-whisper transcript.
  - **Look:** it's rendered at 720×1280 in the channel's saved look, with an opening hook title. It can also have background music turned down with Demucs, and colour emoji.
  - **Hook and caption:** these come from the transcript, or from the local AI writer when Ollama is running.

### Working with clips (dashboard)

- **Library and review.** Each clip gets a 0–100 virality score so the best are reviewed first. You can review in the library or in a full-screen phone feed. Rejecting a clip records why.
- **Editor.** It has four steps: Cut & frame, Text, Extras, and Review & post. Other features:
  - templates, layouts and split-screen backgrounds
  - a colour-coded timeline and saved versions
  - transcript corrections
  - a reaction take (camera or voice) laid over the clip

  Saving an edit makes the worker render the clip again.
- **AutoCut and highlight videos.**
  - **AutoCut:** tick some clips to get one 15–45 second vertical montage of their best seconds.
  - **Highlight video:** a 16:9 video of the best approved clips, made for YouTube on request or every Monday.
- **Publishing.**
  - **Accounts:** they're connected through [Zernio](https://zernio.com), which has approved apps for each platform. Each channel can post to its own set of accounts.
  - **Captions and rules:** captions are made locally from the transcript. A channel's posting rules add credit lines and campaign requirements such as hashtags, mentions and accepted lengths.
  - **Pacing:** a once-a-minute cron posts within each account's daily limit, keeps a minimum gap between posts and respects TikTok's 15 posts a day. TikTok can use drafts, and a clip past the limit can be posted by hand.
- **Analytics.** Views, likes, comments, shares and saves are fetched from Zernio every hour. The app learns which kinds of moment do best for each channel.
- **This PC.** The dashboard shows the worker's health and settings. A setup test records 30 seconds and makes one clip, so you know the PC works before a real stream. Optional Discord alerts say when clips are waiting or the PC goes offline.

## Stack

- **Dashboard:**
  - Next.js (App Router) on [vinext](https://github.com/cloudflare/vinext), React 19, TypeScript
  - Tailwind CSS 4, shadcn/ui, Radix UI, React Hook Form, Zod, Recharts
- **Data:** Cloudflare D1 (SQLite) with Drizzle ORM migrations, and R2 for clips, editable sources, previews, thumbnails and uploads. A once-a-minute cron trigger runs publishing, analytics and clean-up.
- **Sign-in:** Cloudflare Access, or Clipment's own sign-in with Twitch or Google (see DEPLOY.md).
- **Billing:** Stripe, over its REST API.
- **Publishing:** Zernio API.
- **Worker:** Node.js 24, FFmpeg, streamlink, yt-dlp, faster-whisper, Ollama, OpenCV, RapidOCR and Demucs, with a local SQLite queue. It runs as an always-on Windows task or in Docker.

## Security and privacy

- **Worker tokens.** A worker gets its token by trading a one-time pairing code (10 minutes, one use), and only the token's SHA-256 is stored. `/api/worker/*` accepts only that token. The Twitch lookups it can make through the site's app are limited to an allow-list.
- **Sessions.** In Access mode, only a verified `Cf-Access-Jwt-Assertion` is trusted. Clipment's own sessions are random tokens in an HttpOnly cookie, and only their SHA-256 is stored.
- **Isolation.** Every query is scoped to the signed-in workspace. `tests/isolation.test.mjs` checks that a second workspace can't list, read or change the first one's data.
- **Secrets.** Zernio keys and Discord webhooks are encrypted with AES-GCM (`TOKEN_KEY`). Platforms fetch videos through signed links that expire (`MEDIA_KEY`), and R2 is never public.
- **Your data.** A workspace can download its data or delete itself from Settings. Privacy and terms pages are included.

## Run it locally

You need Node.js 22.13 or later.

```sh
npm run install:ci   # one locked install
npm run dev          # dashboard with hot reload, from port 5173
```

Local development signs you in with a mock user on loopback only; production never includes it. Two more commands:

- `npm run build`, then `npm start`, runs the built Worker locally with D1 and R2.
- `npm run db:generate` creates a migration after a schema change.

To run a worker against your local dashboard, see [`worker/README.md`](worker/README.md).

## Deploy

[`DEPLOY.md`](DEPLOY.md) covers deploying to your own Cloudflare account. It includes:

- the one-time setup and API token scopes
- Zernio, the Twitch and Google apps, and Stripe
- opening sign-ups

In short:

```sh
npm run deploy:check   # read-only check of the token and every prerequisite
npm run deploy         # build, create what's missing, migrate, deploy, upload secrets and the worker download, smoke-test
```

## Tests

```sh
npm run test:unit         # auth, encryption, posting rules, billing, insights, virality, schedules, PC health and more
npm run test:api          # dashboard API integration tests
npm run test:publishing   # publishing end to end (run npm run build first)
npm run test:zernio       # against a fake Zernio (run npm run build first)
cd worker && npm test     # triggers, recording, edit model and ffmpeg graph, hooks, AutoCut, imports, updates and more
```

## Status

See [`IMPLEMENTATION.md`](IMPLEMENTATION.md) for:

- what works
- what's built but hidden
- what's switched off by default
- the known limits

## Use responsibly

A channel being public doesn't give you the right to republish its content. Only record and post channels you have permission to clip, and follow each platform's terms.
