// TikTok LIVE chat, gifts and battles, through Euler Stream (a third-party relay for TikTok's unofficial LIVE feed; TikTok
// has no public API for someone else's live). Off unless EULER_API_KEY is set in worker/.env: the TikTok username is
// sent to Euler Stream to connect. It gives TikTok what Twitch chat gives (chat.mjs TwitchChat, same fields): chat
// spikes, "!clip", chat lines for the AI writer and on clips, and big gifts and battle endings as clip triggers
// (triggers.mjs eventTrigger, kinds "coins" and "battle"). If the feed breaks, TikTok falls back to audio alone, as before.
//
// Frames may be JSON or protobuf (Euler's docs disagree). JSON: { messages: [{ type, data }] } or one { type, data }.
// Protobuf: Euler's wrapper holds each TikTok message as a type name ("WebcastGiftMessage") beside its bytes; rather than
// depend on the wrapper's layout, any sub-message with that pair is found and decoded with TikTok's own field numbers
// (from tiktok-live-proto v2).

const KEEP_MS = 10 * 60_000;
const HOST = process.env.EULER_WS_URL || "wss://ws.eulerstream.com";

// ---- Minimal protobuf reading ----
function varint(b, i) {
  let v = 0n, s = 0n;
  for (;;) { if (i >= b.length) throw new Error("truncated"); const x = b[i++]; v |= BigInt(x & 0x7f) << s; if (x < 0x80) return [v, i]; s += 7n; if (s > 70n) throw new Error("varint too long"); }
}
/** Fields of one protobuf message: [{ no, wire, v }] where v is a BigInt (varint) or Uint8Array (length-delimited). */
export function fields(b) {
  const out = [];
  let i = 0;
  while (i < b.length) {
    let key; [key, i] = varint(b, i);
    const no = Number(key >> 3n), wire = Number(key & 7n);
    if (no < 1) throw new Error("bad field");
    if (wire === 0) { let v; [v, i] = varint(b, i); out.push({ no, wire, v }); }
    else if (wire === 2) { let n; [n, i] = varint(b, i); const end = i + Number(n); if (end > b.length) throw new Error("truncated"); out.push({ no, wire, v: b.subarray(i, end) }); i = end; }
    else if (wire === 1) { i += 8; if (i > b.length) throw new Error("truncated"); }
    else if (wire === 5) { i += 4; if (i > b.length) throw new Error("truncated"); }
    else throw new Error("unsupported wire type " + wire);
  }
  return out;
}
const utf8 = new TextDecoder("utf-8", { fatal: true });
const text = v => { try { return v instanceof Uint8Array ? utf8.decode(v) : null; } catch { return null; } };
const tryFields = b => { try { return fields(b); } catch { return null; } };
const one = (fs, no) => fs.find(f => f.no === no)?.v;
const num = (fs, no) => { const v = one(fs, no); return typeof v === "bigint" ? Number(BigInt.asIntN(64, v)) : 0; };
const str = (fs, no) => text(one(fs, no)) ?? "";
const sub = (fs, no) => { const v = one(fs, no); return v instanceof Uint8Array ? tryFields(v) ?? [] : []; };

// TikTok's message fields (tiktok-live-proto v2).
const userOf = fs => ({ name: str(fs, 3) || str(fs, 38), login: str(fs, 38) });
function protoMessage(type, bytes) {
  const fs = tryFields(bytes);
  if (!fs) return null;
  if (type === "WebcastChatMessage") {
    const ident = sub(fs, 18);
    return { type: "chat", user: userOf(sub(fs, 2)), comment: str(fs, 3), mod: num(ident, 5) === 1 || num(ident, 6) === 1 };
  }
  if (type === "WebcastGiftMessage") {
    const gift = sub(fs, 15);
    return { type: "gift", user: userOf(sub(fs, 7)), giftType: num(gift, 11), diamonds: num(gift, 12), name: str(gift, 16), repeatCount: num(fs, 5), repeatEnd: num(fs, 9) };
  }
  if (type === "WebcastLinkMicBattle") return { type: "battle", action: num(fs, 4) };
  return null;
}
const TYPE = /^Webcast(ChatMessage|GiftMessage|LinkMicBattle)$/;
// Every TikTok message inside a protobuf frame, however Euler wraps it: a sub-message with a known type name and bytes.
export function protoFrame(bytes, depth = 0, out = []) {
  const fs = tryFields(bytes);
  if (!fs || depth > 5) return out;
  const name = fs.map(f => text(f.v)).find(t => t && TYPE.test(t));
  if (name) {
    // The payload: the largest other bytes field (an alias, if any, is a short string).
    const payload = fs.filter(f => f.v instanceof Uint8Array && text(f.v) !== name).sort((a, b) => b.v.length - a.v.length)[0];
    const m = payload && protoMessage(name, payload.v);
    if (m) out.push(m);
    return out;
  }
  // Protobuf bytes are often valid text too, so any field that reads as protobuf is searched.
  for (const f of fs) if (f.v instanceof Uint8Array && f.v.length > 2) protoFrame(f.v, depth + 1, out);
  return out;
}

// The same from a JSON frame (ts-proto JSON names, camelCase; snake_case accepted too).
const pick = (o, ...keys) => { for (const k of keys) if (o && o[k] != null) return o[k]; return undefined; };
const jsonUser = u => ({ name: String(pick(u, "nickname", "uniqueId", "unique_id") ?? "").slice(0, 25), login: String(pick(u, "uniqueId", "unique_id") ?? "") });
function jsonMessage(type, d) {
  if (!d || typeof d !== "object") return null;
  const t = String(type ?? "").replace(/^Webcast/, "").toLowerCase();
  if (t === "chatmessage" || t === "chat") {
    const id = pick(d, "userIdentity", "user_identity") ?? {};
    return { type: "chat", user: jsonUser(d.user), comment: String(pick(d, "comment", "content") ?? ""), mod: !!(pick(id, "isModeratorOfAnchor", "is_moderator_of_anchor") || pick(id, "isAnchor", "is_anchor")) };
  }
  if (t === "giftmessage" || t === "gift") {
    const g = pick(d, "giftDetails", "gift_details", "gift") ?? {};
    return { type: "gift", user: jsonUser(d.user), giftType: Number(pick(g, "giftType", "gift_type", "type") ?? 0), diamonds: Number(pick(g, "diamondCount", "diamond_count") ?? pick(d, "diamondCount") ?? 0), name: String(pick(g, "giftName", "gift_name", "name") ?? ""), repeatCount: Number(pick(d, "repeatCount", "repeat_count") ?? 1), repeatEnd: Number(pick(d, "repeatEnd", "repeat_end") ?? 0) };
  }
  if (t === "linkmicbattle") { const a = pick(d, "action"); return { type: "battle", action: typeof a === "string" ? (/FINISH/.test(a) ? 5 : 0) : Number(a ?? 0) }; }
  return null;
}
export function jsonFrame(value) {
  let v = value;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { return []; } }
  const list = Array.isArray(v) ? v : Array.isArray(v?.messages) ? v.messages : Array.isArray(v?.events) ? v.events : v ? [v] : [];
  return list.map(m => jsonMessage(pick(m, "type", "event", "name"), pick(m, "data", "json", "payload") ?? m)).filter(Boolean);
}

/**
 * What one TikTok message adds: a chat line ({ chat: { text, name, mod, login } }) or a stream event ({ event: { kind,
 * amount, by } }). A gift streak (giftType 1) is counted once, when it ends (repeatEnd 1), for all its repeats; coins
 * are what viewers paid (diamondCount per gift times the repeats). A battle counts when it finishes (action 5).
 */
export function tiktokEvent(m) {
  if (m?.type === "chat") return m.comment ? { chat: { text: m.comment.slice(0, 200), name: (m.user.name || m.user.login).slice(0, 25), login: m.user.login.toLowerCase(), mod: !!m.mod } } : null;
  if (m?.type === "gift") {
    if (m.giftType === 1 && m.repeatEnd !== 1) return null;
    const coins = Math.max(0, m.diamonds) * Math.max(1, m.repeatCount);
    return coins > 0 ? { event: { kind: "coins", amount: Math.min(10_000_000, coins), by: (m.user.name || m.user.login).slice(0, 25), gift: m.name.slice(0, 40) } } : null;
  }
  if (m?.type === "battle" && m.action === 5) return { event: { kind: "battle", amount: 1, by: "" } };
  return null;
}

export function tiktokLogin(url) {
  try { const u = new URL(url); return u.hostname.replace(/^www\./, "") === "tiktok.com" ? u.pathname.split("/").find(p => p.startsWith("@"))?.slice(1) || null : null; } catch { return null; }
}

// Close codes from Euler Stream (ClientCloseCode).
const NOT_LIVE = 4404, INVALID_AUTH = 4401, NO_PERMISSION = 4403, TOO_MANY = 4429;

export class TikTokLive {
  constructor(login, apiKey) {
    this.login = login; this.apiKey = apiKey;
    this.times = []; this.lines = []; this.commands = []; this.events = [];
    this.since = Date.now(); this.closed = false; this.attempt = 0; this.seenFrame = false;
    this.connect();
  }

  connect() {
    if (this.closed) return;
    const ws = this.ws = new WebSocket(HOST + "?" + new URLSearchParams({ uniqueId: this.login, apiKey: this.apiKey }));
    ws.binaryType = "arraybuffer";
    ws.addEventListener("open", () => { this.attempt = 0; });
    ws.addEventListener("message", event => {
      const binary = event.data instanceof ArrayBuffer;
      const messages = binary ? protoFrame(new Uint8Array(event.data)) : jsonFrame(String(event.data));
      if (!this.seenFrame) { this.seenFrame = true; console.log("TikTok LIVE events for @" + this.login + ": connected (" + (binary ? "protobuf" : "JSON") + " frames)"); }
      this.add(messages, Date.now());
    });
    ws.addEventListener("close", e => {
      if (this.closed) return;
      this.since = Date.now();
      if (e.code === INVALID_AUTH || e.code === NO_PERMISSION) { console.warn("TikTok LIVE events: Euler Stream refused EULER_API_KEY (" + e.code + "); TikTok gifts and chat are off until it's fixed"); this.closed = true; return; }
      const wait = e.code === TOO_MANY ? 5 * 60_000 : e.code === NOT_LIVE ? 60_000 : Math.min(120_000, 3_000 * 2 ** this.attempt++);
      setTimeout(() => this.connect(), wait);
    });
    ws.addEventListener("error", () => {});
  }

  // Exposed for tests: what a batch of messages adds, at `now`.
  add(messages, now) {
    for (const m of messages) {
      const r = tiktokEvent(m);
      if (r?.chat) {
        this.times.push(now);
        this.lines.push({ t: now, text: r.chat.text, name: r.chat.name, color: null });
        if (/^!clip(?:\s|$)/i.test(r.chat.text.trim())) this.commands.push({ t: now, by: r.chat.login || r.chat.name, mod: r.chat.mod });
      } else if (r?.event) this.events.push({ t: now, ...r.event });
    }
    if (this.events.length && this.events[0].t < now - KEEP_MS) this.events = this.events.filter(e => e.t >= now - KEEP_MS).slice(-500);
    if (this.times.length && this.times[0] < now - KEEP_MS) this.times = this.times.filter(t => t >= now - KEEP_MS);
    if (this.commands.length > 200) this.commands = this.commands.slice(-200);
    if (this.lines.length > 3000 || (this.lines.length && this.lines[0].t < now - KEEP_MS)) this.lines = this.lines.filter(l => l.t >= now - KEEP_MS).slice(-3000);
  }

  close() { this.closed = true; try { this.ws?.close(); } catch { /* already closed */ } }
}
