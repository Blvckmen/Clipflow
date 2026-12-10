import { test } from "node:test";
import assert from "node:assert/strict";
import { firstVisit, pageName, viewDay } from "../lib/page-views.mjs";

// A stand-in for sessionStorage.
const storage = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

test("a tab counts each page once a day", () => {
  const tab = storage(), monday = Date.UTC(2026, 11, 7, 9), later = monday + 5 * 3600_000, tuesday = monday + 24 * 3600_000;
  assert.equal(firstVisit(tab, "Overview", monday), true);
  assert.equal(firstVisit(tab, "Overview", later), false, "opened again the same day");
  assert.equal(firstVisit(tab, "Clip library", later), true, "another page still counts");
  assert.equal(firstVisit(tab, "Overview", tuesday), true, "a new day starts over");
  assert.equal(firstVisit(storage(), "Overview", later), true, "another tab counts on its own");
  // Unreadable or full storage never stops a count.
  assert.equal(firstVisit({ getItem: () => "{bad", setItem: () => {} }, "Overview", monday), true);
  assert.equal(firstVisit({ getItem: () => null, setItem: () => { throw new Error("full"); } }, "Overview", monday), true);
});

test("only known pages are counted, with their Settings tab or Queue view", () => {
  for (const ok of ["Overview", "Clip library", "Settings/look", "Settings/pc", "Publishing/week", "Publishing/list", "Editor", "Review feed", "Clip player"]) assert.equal(pageName(ok), ok);
  // Settings and the Queue are always counted with their tab or view.
  assert.equal(pageName("Settings"), null);
  assert.equal(pageName("Publishing"), null);
  for (const bad of ["Highlights", "Calendar", "Settings/nope", "Publishing/month", "Settings/look/x", "", "x".repeat(41), null, 3, { page: "Overview" }]) assert.equal(pageName(bad), null);
});

test("views are counted per UTC day", () => {
  assert.equal(viewDay(Date.UTC(2026, 11, 4, 23, 59)), "2026-12-04");
  assert.equal(viewDay(Date.UTC(2026, 11, 5, 0, 0)), "2026-12-05");
});
