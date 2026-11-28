# AutoCut: a vertical montage from captured clips

After the ClipFlow 2.0 Phase 16 "Intelligent AutoCut Studio" prototype (Python, local files), rebuilt for Clipflow.

## Intent

A creator ticks some clips in the library (or asks for "this stream's best"), picks a style, and gets one short
vertical montage (15–45 s) of the best seconds of each. The montage is a new clip: it opens in the editor, gets
subtitles, a title, review and posting like any other. The point is "best of tonight" in one click, from footage
Clipflow already has.

## Goals

- Build from clips already in the library. No new uploads.
- Modes: **Montage** (quick shots, pace-led), **Story** (in the order things happened, longer shots), **Cinematic**
  (fewer, longer shots with fades), **Hype** (the loudest / busiest-chat seconds, fast cuts).
- Length 15, 20, 30 or 45 s. Pace relaxed / balanced / fast. Cuts or fades.
- Shots never cut a word in half: cut points are snapped to gaps between transcript words (falling back to the
  quietest nearby second when a clip has no transcript).
- Two plans to choose between (the second a different shot choice), shown as a strip of shots; the creator can drop a
  shot or move it earlier or later before building.
- The montage lands in the library as a clip with reason "autocut", framed by the clip editor's layouts.

## Non-goals (first version)

- Own photo, video or music uploads, beat sync, and talking-video mode (step two, with an upload flow).
- Retiming each shot by hand (the editor's trim covers fine-tuning of the result).
- Any AI ranking: shot choice uses the clip's own loudness and chat-heat signals, and views where known.

## Anti-goals

- Slowing live clipping. A montage job yields to live capture, like highlight videos.
- Touching the source clips. They are read, never changed.
- A second editor.

## Approaches considered

1. **Plan on the site, build on the PC** (chosen). The site has every clip's trim, transcript and signals in D1, so a
   pure planner (`lib/autocut.mjs`, shared with tests) answers instantly in the dialog. The worker just executes the
   plan: fetch each source, cut the shots, join them, then run the normal clip pipeline on the joined video.
2. Plan on the PC. More media analysis possible (scene changes), but the dialog would wait a round trip to the PC
   (minutes when it is busy or offline) to show anything.
3. Extend highlight videos. They are long, landscape and whole-clip; the shot logic, output and destination differ.
   Their source fetching and job queue are reused instead.

## Design

- **Planner** `lib/autocut.mjs`: `planAutocut(clips, options, variant) -> { shots:[{clip, start, end}], duration }`.
  Each clip gives candidate spans inside its trim, scored by signals (loudness + chat heat) and snapped to word gaps.
  Mode and pace set shot length (about 2–3 s fast, 3–5 s balanced, 5–8 s relaxed; Cinematic longer, Hype shorter)
  and order (Story: by clip time; others: by score, spread so one clip doesn't repeat back to back). Shots fill the
  length exactly; a clip is reused only when there are too few clips.
- **Table** `autocuts` (migration): id, owner, title, options JSON, plan JSON, state (queued / making / done /
  failed), clip_id, error, created_at, updated_at. At most one making at a time per workspace.
- **Site**: library selection bar gets **AutoCut…** (2–20 clips with sources). The dialog: mode, length, pace,
  transition, two plan strips to pick from, drop/move a shot, **Make montage**. POST stores the plan and queues it.
  A small "Montages" list (state, open the clip) sits with Highlights in the library.
- **Worker**: config lists queued autocuts; job kind "autocut" (one at a time, after live clips). It fetches each
  clip's unframed source (as highlight jobs do), cuts and joins the shots at the source's size (fades if chosen),
  then makes a clip from the joined video through the same path as "clip from recording" with `exact` length,
  reason "autocut" and the workspace's style, so framing, transcription, subtitles, title and upload are unchanged.
  It reports done (with the clip id) or failed (with why).
- **Order when going live**: the site (with "autocut" in the worker clip reason enum and the new routes) deploys
  before the worker restarts.

## Left to the builder

Exact score weights, shot length tables per mode and pace, dialog layout and copy (kept short: the user prefers little
text), the "this stream's best" preset (the newest stream's clips), and how the Montages list is shown.
