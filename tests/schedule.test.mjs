import test from "node:test";
import assert from "node:assert/strict";
import { readSchedule, onSchedule, effectiveStatus, nextChange, describeSchedule, localTime } from "../lib/schedule.mjs";

// 2026-12-08 is a Tuesday; London is on UTC in December.
const at = iso => new Date(iso);
const evenings = readSchedule({ tz: "Europe/London", slots: [{ days: [2, 4], start: 20 * 60, end: 23 * 60 }] });

test("readSchedule keeps valid slots and refuses the rest", () => {
  assert.deepEqual(evenings, { tz: "Europe/London", slots: [{ days: [2, 4], start: 1200, end: 1380 }] });
  assert.equal(readSchedule(null), null);
  assert.equal(readSchedule("not json"), null);
  assert.equal(readSchedule({ tz: "Mars/Base", slots: [{ days: [1], start: 0, end: 60 }] }), null);
  assert.equal(readSchedule({ tz: "UTC", slots: [{ days: [], start: 0, end: 60 }] }), null);
  assert.equal(readSchedule({ tz: "UTC", slots: [{ days: [1], start: 7, end: 60 }] }), null, "not on a quarter hour");
  assert.equal(readSchedule({ tz: "UTC", slots: [{ days: [1], start: 60, end: 60 }] }), null, "empty slot");
  assert.deepEqual(readSchedule(JSON.stringify({ tz: "UTC", slots: [{ days: [3, 1, 1, 9], start: 0, end: 1440 }] })).slots, [{ days: [1, 3], start: 0, end: 1440 }]);
});

test("onSchedule follows the owner's time zone and days", () => {
  assert.equal(onSchedule(evenings, at("2026-12-08T20:30:00Z")), true);
  assert.equal(onSchedule(evenings, at("2026-12-08T19:59:00Z")), false);
  assert.equal(onSchedule(evenings, at("2026-12-08T23:00:00Z")), false, "the end is not included");
  assert.equal(onSchedule(evenings, at("2026-12-09T21:00:00Z")), false, "Wednesday");
  assert.equal(onSchedule(null, at("2026-12-09T21:00:00Z")), true, "no schedule is any time");
  const ny = readSchedule({ tz: "America/New_York", slots: [{ days: [2], start: 20 * 60, end: 22 * 60 }] });
  assert.equal(onSchedule(ny, at("2026-12-09T01:30:00Z")), true, "Tue 20:30 in New York is Wed 01:30 UTC");
  assert.deepEqual(localTime(at("2026-12-09T01:30:00Z"), "America/New_York"), { day: 2, minute: 20 * 60 + 30 });
});

test("a slot past midnight runs into the next day", () => {
  const late = readSchedule({ tz: "UTC", slots: [{ days: [6], start: 22 * 60, end: 2 * 60 }] });  // Sat 22:00–02:00
  assert.equal(onSchedule(late, at("2026-12-12T23:00:00Z")), true);
  assert.equal(onSchedule(late, at("2026-12-13T01:45:00Z")), true, "Sunday morning");
  assert.equal(onSchedule(late, at("2026-12-13T02:00:00Z")), false);
  assert.equal(onSchedule(late, at("2026-12-12T01:00:00Z")), false, "Saturday morning belongs to Friday");
});

test("effectiveStatus stops an enabled channel outside its slots only", () => {
  const off = at("2026-12-08T12:00:00Z"), on = at("2026-12-08T21:00:00Z");
  assert.equal(effectiveStatus("armed", evenings, off), "stopped");
  assert.equal(effectiveStatus("armed", evenings, on), "armed");
  assert.equal(effectiveStatus("paused", evenings, on), "paused");
  assert.equal(effectiveStatus("armed", null, off), "armed");
});

test("nextChange finds when it turns on and off", () => {
  assert.deepEqual(nextChange(evenings, at("2026-12-08T12:07:00Z")), { at: at("2026-12-08T20:00:00Z"), on: true });
  assert.deepEqual(nextChange(evenings, at("2026-12-08T21:00:00Z")), { at: at("2026-12-08T23:00:00Z"), on: false });
  assert.deepEqual(nextChange(evenings, at("2026-12-08T23:30:00Z")), { at: at("2026-12-10T20:00:00Z"), on: true });
  assert.equal(nextChange(readSchedule({ tz: "UTC", slots: [{ days: [0, 1, 2, 3, 4, 5, 6], start: 0, end: 1440 }] }), at("2026-12-08T12:00:00Z")), null);
});

test("describeSchedule reads naturally", () => {
  assert.equal(describeSchedule(evenings), "Tue, Thu 20:00–23:00");
  assert.equal(describeSchedule(readSchedule({ tz: "UTC", slots: [{ days: [1, 2, 3, 4, 5], start: 1200, end: 120 }, { days: [0, 1, 2, 3, 4, 5, 6], start: 600, end: 660 }] })), "Mon–Fri 20:00–02:00; Every day 10:00–11:00");
  assert.equal(describeSchedule(null), "Any time");
});
