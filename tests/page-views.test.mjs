import { test } from "node:test";
import assert from "node:assert/strict";
import { pageName, viewDay } from "../lib/page-views.mjs";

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
