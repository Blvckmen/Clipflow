import { test } from "node:test";
import assert from "node:assert/strict";
import { usageAlert, usageLevel } from "../lib/d1-usage.mjs";

test("the level is the higher of reads and writes against the free allowance", () => {
  assert.equal(usageLevel({ rowsRead: 3_000_000, rowsWritten: 40_000 }), 0);
  assert.equal(usageLevel({ rowsRead: 3_600_000, rowsWritten: 0 }), 70);
  assert.equal(usageLevel({ rowsRead: 0, rowsWritten: 92_000 }), 90);
  assert.equal(usageLevel({ rowsRead: 5_200_000, rowsWritten: 10 }), 100);
  assert.equal(usageLevel({ rowsRead: 3_600_000 }, { rowsRead: 25e9, rowsWritten: 50e6 }), 0, "paid limits");
});

test("each step is said once a day, and the count starts again the next day", () => {
  const day = "2026-12-04";
  const first = usageAlert({ rowsRead: 3_600_000, rowsWritten: 30_000 }, day, null);
  assert.match(first.message, /used 70% of its daily allowance \(2026-12-04 UTC\): 3\.6M of 5M rows read \(72%\), 30k of 100k rows written \(30%\)/);
  assert.equal(first.note, day + ":70");
  assert.equal(usageAlert({ rowsRead: 3_900_000 }, day, first.note).message, null, "still 70%: quiet");
  const second = usageAlert({ rowsRead: 4_600_000 }, day, first.note);
  assert.match(second.message, /used 90%/);
  assert.equal(second.note, day + ":90");
  assert.match(usageAlert({ rowsRead: 5_100_000 }, day, second.note).message, /over its daily allowance.*errors until midnight UTC/);
  assert.equal(usageAlert({ rowsRead: 1_000 }, day, second.note).note, day + ":90", "the day's high mark is kept");
  assert.match(usageAlert({ rowsRead: 3_600_000 }, "2026-12-05", second.note).message, /70%/, "a new day");
  assert.equal(usageAlert({ rowsRead: 10 }, "2026-12-05", null).message, null);
});
