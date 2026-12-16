// Scheduled recording: a channel can have set times when it's recorded ("Tue and Thu 20:00–23:00", in the owner's time
// zone). Outside them the site tells the worker the channel is stopped (app/api/worker/config): nothing new is recorded,
// a capture running at the end of a slot ends, and clips already caught are still made (worker/core.mjs queuedClip). The
// streamer's own status is untouched, so Pause and Stop still win. No schedule (null) means any time, as before.
// Stored on streamers.schedule as JSON: { tz, slots: [{ days: [0-6, Sunday 0], start, end }] }, start and end in minutes
// after local midnight; an end at or before the start runs past midnight into the next day.

export const MAX_SLOTS = 14;
export const STEP = 15;  // slot times are on quarter hours
export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const validZone = tz => { try { new Intl.DateTimeFormat("en-GB", { timeZone: tz }); return true; } catch { return false; } };
const minute = v => Number.isInteger(v) && v >= 0 && v <= 1440 && v % STEP === 0;

/** @returns {{ tz: string, slots: { days: number[], start: number, end: number }[] } | null} */
export function readSchedule(value) {
  let v = value;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { return null; } }
  if (!v || typeof v !== "object" || typeof v.tz !== "string" || v.tz.length > 64 || !validZone(v.tz) || !Array.isArray(v.slots)) return null;
  const slots = v.slots.slice(0, MAX_SLOTS).flatMap(s => {
    const days = Array.isArray(s?.days) ? [...new Set(s.days.filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
    if (!days.length || !minute(s.start) || !minute(s.end) || s.start === 1440 || s.start === s.end) return [];
    return [{ days, start: s.start, end: s.end }];
  });
  return slots.length ? { tz: v.tz, slots } : null;
}

const formats = new Map();
// The weekday (Sunday 0) and minutes after midnight at `date` in time zone `tz`.
export function localTime(date, tz) {
  let f = formats.get(tz);
  if (!f) formats.set(tz, f = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }));
  const parts = Object.fromEntries(f.formatToParts(date).map(p => [p.type, p.value]));
  return { day: DAY_NAMES.indexOf(parts.weekday), minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

// Whether `date` falls in one of the schedule's slots. A slot past midnight counts on the day it starts.
export function onSchedule(schedule, date = new Date()) {
  if (!schedule) return true;
  const { day, minute: m } = localTime(date, schedule.tz), before = (day + 6) % 7;
  return schedule.slots.some(s => s.end > s.start
    ? s.days.includes(day) && m >= s.start && m < s.end
    : (s.days.includes(day) && m >= s.start) || (s.days.includes(before) && m < s.end));
}

// The status the worker should act on now: an enabled channel outside its schedule reads as stopped.
export function effectiveStatus(status, schedule, date = new Date()) {
  return status === "armed" && schedule && !onSchedule(schedule, date) ? "stopped" : status;
}

// When the schedule next turns on or off after `date` (within 8 days), and which: { at: Date, on: boolean } or null.
export function nextChange(schedule, date = new Date()) {
  if (!schedule) return null;
  const now = onSchedule(schedule, date), step = STEP * 60_000;
  for (let t = Math.floor(date.getTime() / step) * step + step, end = date.getTime() + 8 * 86_400_000; t <= end; t += step)
    if (onSchedule(schedule, new Date(t)) !== now) return { at: new Date(t), on: !now };
  return null;
}

export const clockText = m => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
// "Mon–Fri 20:00–23:00; Sat 14:00–02:00"
export function describeSchedule(schedule) {
  if (!schedule) return "Any time";
  return schedule.slots.map(s => dayText(s.days) + " " + clockText(s.start) + "–" + clockText(s.end)).join("; ");
}
function dayText(days) {
  if (days.length === 7) return "Every day";
  const runs = [];
  for (const d of days) { const last = runs.at(-1); if (last && last[1] === d - 1) last[1] = d; else runs.push([d, d]); }
  return runs.map(([a, b]) => a === b ? DAY_NAMES[a] : b === a + 1 ? DAY_NAMES[a] + ", " + DAY_NAMES[b] : DAY_NAMES[a] + "–" + DAY_NAMES[b]).join(", ");
}
