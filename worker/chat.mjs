// Read-only chat activity for highlight detection. Twitch chat allows anonymous read-only connections. TikTok LIVE
// works through Euler Stream when worker/.env has EULER_API_KEY (tiktok-live.mjs). Kick and YouTube need registered API
// apps, so they fall back to audio alone.
import { TikTokLive, tiktokLogin } from "./tiktok-live.mjs";
const KEEP_MS = 10 * 60_000;

export function twitchLogin(url) {
  const u = new URL(url);
  return u.hostname.replace(/^www\./, "") === "twitch.tv" ? u.pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? null : null;
}

// A "!clip" chat command: who typed it (a login) and whether they're the streamer, a moderator or a VIP.
// `line` is one IRC line with Twitch tags (@badges=...;mod=1;... :nick!nick@nick.tmi.twitch.tv PRIVMSG #chan :!clip).
export function clipCommand(line) {
  const at = line.indexOf(" PRIVMSG #");
  if (at < 0) return null;
  const text = line.slice(line.indexOf(" :", at) + 2).trim();
  if (!/^!clip(?:\s|$)/i.test(text)) return null;
  const tags = line.startsWith("@") ? Object.fromEntries(line.slice(1, line.indexOf(" ")).split(";").map(kv => { const i = kv.indexOf("="); return [kv.slice(0, i), kv.slice(i + 1)]; })) : {};
  const badges = (tags.badges ?? "").split(",").map(b => b.split("/")[0]);
  const rest = line.startsWith("@") ? line.slice(line.indexOf(" ") + 1) : line;
  const by = rest.startsWith(":") ? rest.slice(1).split("!")[0].toLowerCase() : "";
  return { by, mod: tags.mod === "1" || badges.some(b => b === "broadcaster" || b === "moderator" || b === "vip") };
}

// One chat message's text, the sender's display name and their name colour (#rrggbb, or null when they never set one).
export function chatMessage(line) {
  const at = line.indexOf(" PRIVMSG #");
  if (at < 0) return null;
  const text = line.slice(line.indexOf(" :", at) + 2).trim().slice(0, 200);
  const tags = line.startsWith("@") ? Object.fromEntries(line.slice(1, line.indexOf(" ")).split(";").map(kv => { const i = kv.indexOf("="); return [kv.slice(0, i), kv.slice(i + 1)]; })) : {};
  const rest = line.startsWith("@") ? line.slice(line.indexOf(" ") + 1) : line;
  const login = rest.startsWith(":") ? rest.slice(1).split("!")[0] : "";
  // Display names can be in other scripts; the login is the plain fallback. "s" in a tag value is an escaped space.
  const name = (tags["display-name"] || login).replace(/\\s/g, " ").slice(0, 25);
  return { text, name, color: /^#[0-9a-f]{6}$/i.test(tags.color ?? "") ? tags.color.toLowerCase() : null };
}

// ---- Stream events: subs, gifted subs, bits and raids ----
// Twitch sends them in the same chat connection: USERNOTICE lines (with twitch.tv/commands) and the bits tag on a
// cheer. `amount`: subs gifted, bits cheered, or raiders. A gift to the whole community (submysterygift) arrives with
// one subgift line per sub, each carrying its community-gift id: those are counted in the mystery gift, not again.
// Single subs and resubs are kept (amount 1) for the AI's context but are never enough on their own to clip.
const tagsOf = line => line.startsWith("@") ? Object.fromEntries(line.slice(1, line.indexOf(" ")).split(";").map(kv => { const i = kv.indexOf("="); return [kv.slice(0, i), kv.slice(i + 1).replace(/\\s/g, " ")]; })) : {};
/** @returns {{ kind: "gift" | "bits" | "raid" | "sub", amount: number, by: string } | null} */
export function streamEvent(line) {
  const tags = tagsOf(line), by = (tags["display-name"] || tags.login || "").slice(0, 25);
  if (line.includes(" PRIVMSG #")) { const bits = Number(tags.bits); return Number.isInteger(bits) && bits > 0 ? { kind: "bits", amount: bits, by } : null; }
  if (!line.includes(" USERNOTICE #")) return null;
  const id = tags["msg-id"], n = key => Math.max(1, Math.min(100_000, Number(tags[key]) || 1));
  if (id === "submysterygift") return { kind: "gift", amount: n("msg-param-mass-gift-count"), by };
  if (id === "subgift") return tags["msg-param-community-gift-id"] ? null : { kind: "gift", amount: 1, by };
  if (id === "raid") return { kind: "raid", amount: n("msg-param-viewerCount"), by: (tags["msg-param-displayName"] || by).slice(0, 25) };
  if (id === "sub" || id === "resub" || id === "giftpaidupgrade" || id === "primepaidupgrade") return { kind: "sub", amount: 1, by };
  return null;
}
// How an event reads in logs and for the AI writer: "10 gifted subs from Kai", "5,000 bits from Kai", "a raid of 80",
// "1,500 coins of TikTok gifts from Kai", "a TikTok battle ending".
export function eventText(e) {
  const n = e.amount.toLocaleString("en-US"), from = e.by ? " from " + e.by : "";
  if (e.kind === "coins") return n + " coins of TikTok gifts" + (e.gift && e.amount < 100_000 ? " (" + e.gift + ")" : "") + from;
  if (e.kind === "battle") return e.amount > 1 ? n + " TikTok battles ending" : "a TikTok battle ending";
  return e.kind === "gift" ? (e.amount === 1 ? "a gifted sub" : n + " gifted subs") + from : e.kind === "bits" ? n + " bits" + from : e.kind === "raid" ? "a raid of " + n + " viewers" + from : "a new sub" + from;
}

// Twitch chat, or TikTok LIVE chat, gifts and battles when EULER_API_KEY is set (tiktok-live.mjs); null otherwise.
export function openChat(url) {
  const login = twitchLogin(url);
  if (login) return new TwitchChat(login);
  const tiktok = tiktokLogin(url), key = process.env.EULER_API_KEY?.trim();
  return tiktok && key ? new TikTokLive(tiktok, key) : null;
}

export class TwitchChat {
  constructor(login) {
    this.login = login;
    this.times = [];        // epoch ms of each chat message
    this.lines = [];        // { t, text, name, color } of recent messages: for the AI writer, and shown on clips
    this.commands = [];     // { t, by, mod } of recent "!clip" commands
    this.events = [];       // { t, kind, amount, by } of recent subs, gifts, bits and raids (streamEvent)
    this.since = Date.now(); // start of continuous observation, reset after a reconnect gap
    this.closed = false;
    this.attempt = 0;
    this.connect();
  }

  connect() {
    if (this.closed) return;
    const ws = this.ws = new WebSocket("wss://irc-ws.chat.twitch.tv:443");
    ws.addEventListener("open", () => {
      // justinfanNNNN is Twitch's anonymous, read-only login.
      // twitch.tv/commands adds USERNOTICE (subs, gifts, raids) to what an anonymous login receives.
      ws.send("CAP REQ :twitch.tv/tags twitch.tv/commands"); ws.send("PASS SCHMOOPIIE"); ws.send("NICK justinfan" + Math.floor(10_000 + Math.random() * 80_000)); ws.send("JOIN #" + this.login);
      this.attempt = 0;
    });
    ws.addEventListener("message", event => {
      const now = Date.now();
      for (const line of String(event.data).split("\r\n")) {
        if (line.startsWith("PING")) ws.send("PONG" + line.slice(4));
        else if (line.includes(" PRIVMSG #")) {
          this.times.push(now);
          const message = chatMessage(line);
          if (message?.text) this.lines.push({ t: now, ...message });
          const command = clipCommand(line);
          if (command) this.commands.push({ t: now, ...command });
        }
        // A cheer is a chat message too (counted above); subs, gifts and raids come as USERNOTICE.
        if (line.includes(" PRIVMSG #") || line.includes(" USERNOTICE #")) { const e = streamEvent(line); if (e) this.events.push({ t: now, ...e }); }
      }
      if (this.events.length && this.events[0].t < now - KEEP_MS) this.events = this.events.filter(e => e.t >= now - KEEP_MS).slice(-500);
      if (this.times.length && this.times[0] < now - KEEP_MS) this.times = this.times.filter(t => t >= now - KEEP_MS);
      if (this.commands.length > 200) this.commands = this.commands.slice(-200);
      if (this.lines.length > 3000 || (this.lines.length && this.lines[0].t < now - KEEP_MS)) this.lines = this.lines.filter(l => l.t >= now - KEEP_MS).slice(-3000);
    });
    ws.addEventListener("close", () => {
      if (this.closed) return;
      // Messages were missed while disconnected, so the baseline restarts after reconnecting.
      this.since = Date.now();
      setTimeout(() => this.connect(), Math.min(60_000, 2_000 * 2 ** this.attempt++));
    });
    ws.addEventListener("error", () => {});
  }

  close() { this.closed = true; try { this.ws?.close(); } catch { /* already closed */ } }
}
