"use client";
// The "Edit streamer" dialog's recording schedule (lib/schedule.mjs): record this channel any time, or only at set
// times, such as weekday evenings. Times are in the owner's time zone, taken from this browser when first set.
import { Plus, X } from "lucide-react";
import { DAY_NAMES, MAX_SLOTS, STEP, clockText, describeSchedule, nextChange, onSchedule, readSchedule } from "../lib/schedule.mjs";

export type Schedule = NonNullable<ReturnType<typeof readSchedule>>;
type Slot = Schedule["slots"][number];

const browserZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };
const times = Array.from({ length: 1440 / STEP + 1 }, (_, i) => i * STEP);
const when = (d: Date, tz: string) => d.toLocaleString("en-GB", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit" });

// A channel card's tag: whether it's in its recording times now, and when that changes. Nothing for any time.
export function ScheduleTag({ schedule, now }: { schedule?: string | null; now: number }) {
  const s = readSchedule(schedule ?? null);
  if (!s) return null;
  const at = new Date(now), inside = onSchedule(s, at), next = nextChange(s, at);
  return <span className={"tag" + (inside ? " lime" : "")} title={"Recording times: " + describeSchedule(s) + " (" + s.tz + ")"}>
    {inside ? "Recording times" + (next ? " until " + when(next.at, s.tz).replace(/^\w+ /, "") : "") : "Off until " + (next ? when(next.at, s.tz) : "its times")}</span>;
}

export function ScheduleFields({ value, onChange }: { value: Schedule | null; onChange: (v: Schedule | null) => void }) {
  const on = !!value, tz = value?.tz ?? browserZone();
  const setSlots = (slots: Slot[]) => onChange({ tz, slots });
  const setSlot = (i: number, patch: Partial<Slot>) => value && setSlots(value.slots.map((s, j) => j === i ? { ...s, ...patch } : s));
  const valid = value && readSchedule(value);
  const now = new Date(), next = valid ? nextChange(valid, now) : null;
  return <fieldset className="schedule-fields"><legend>Recording times</legend>
    <label className="switch-row"><input type="checkbox" checked={on} onChange={e => onChange(e.target.checked ? { tz, slots: [{ days: [1, 2, 3, 4, 5], start: 19 * 60, end: 23 * 60 }] } : null)} />Only record at set times
      <small>Off: whenever they&apos;re live. On: only in the times below; clips caught before a slot ends are still made.</small></label>
    {value && <>
      {value.slots.map((s, i) => <div key={i} className="schedule-slot">
        <div className="schedule-days" role="group" aria-label={"Days for time slot " + (i + 1)}>
          {DAY_NAMES.map((d, n) => <button key={d} type="button" aria-pressed={s.days.includes(n)} className={s.days.includes(n) ? "active" : ""} onClick={() => setSlot(i, { days: s.days.includes(n) ? s.days.filter(x => x !== n) : [...s.days, n].sort() })}>{d}</button>)}
        </div>
        <label>From<select value={s.start} onChange={e => setSlot(i, { start: Number(e.target.value) })}>{times.slice(0, -1).map(t => <option key={t} value={t}>{clockText(t)}</option>)}</select></label>
        <label>To<select value={s.end} onChange={e => setSlot(i, { end: Number(e.target.value) })}>{times.slice(1).map(t => <option key={t} value={t}>{t === 1440 ? "24:00" : clockText(t)}</option>)}</select></label>
        <button type="button" className="icon-button" aria-label={"Remove time slot " + (i + 1)} title="Remove" disabled={value.slots.length === 1} onClick={() => setSlots(value.slots.filter((_, j) => j !== i))}><X size={14} /></button>
        {s.end <= s.start && s.days.length > 0 && <small className="schedule-note">Runs past midnight into the next day.</small>}
        {!s.days.length && <small className="error">Pick at least one day.</small>}
        {s.end === s.start && <small className="error">The start and end are the same.</small>}
      </div>)}
      {value.slots.length < MAX_SLOTS && <button type="button" className="secondary" onClick={() => setSlots([...value.slots, { days: [0, 6], start: 12 * 60, end: 18 * 60 }])}><Plus size={14} />Add times</button>}
      <small className="field-note" role="status">{valid ? describeSchedule(valid) + " (" + tz + "). " + (onSchedule(valid, now) ? "Recording now" : "Not recording now") + (next ? "; " + (next.on ? "starts " : "stops ") + when(next.at, tz) + "." : ".") : "Fix the times above; until then this channel is recorded any time."}</small>
    </>}
  </fieldset>;
}
