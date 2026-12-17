import { test } from "node:test";
import assert from "node:assert/strict";
import { breakdown, totals, elapsed, type EventRow } from "../src/insights.ts";
import {
  renameTag,
  updateTags,
  cleanTags,
  resolveFilter,
} from "../src/personalTags.ts";
const library = ["a", "b", "c"].map((id) => ({
  id,
  artist: "Sky",
  album: "Night",
  title: id,
  duration: 180,
}));
const now = new Date(2026, 11, 10, 10).getTime();
test("separate listening time from coverage and keep discovery independent of range", () => {
  const rows: EventRow[] = [
    ["a", now, 5000, false],
    ["b", now, 60000, true],
    ["b", now - 3600000, 50000, true],
    ["c", now - 100 * 86400000, 50000, true],
    ["deleted", now, 50000, true],
  ];
  const result = totals(rows, library, 7, now, { b: ["happy", "calm"] });
  assert.equal(result.duration, 165000);
  assert.equal(result.plays, 3);
  assert.equal(result.unique, 1);
  assert.deepEqual(result.artists, [["Sky", 115000]]);
  assert.deepEqual(result.moods, [["happy", 110000]]);
  assert.deepEqual(result.unheard, [library[0]]);
  assert.deepEqual(result.forgotten, [library[2]]);
  assert.equal(result.calendar.at(-1)?.ms, 165000);
  assert.equal(result.calendar.length, 7);
  assert.equal(totals(rows, library, 0, now, {}).unique, 2);
  assert.equal(elapsed(3900000), "1h 5m");
});
test("rename deduplicates across tracks and aliases follow later corrections", () => {
  const before = { a: ["Cantonesse", "Cantonese", "Live"], b: ["cantonesse"] };
  const one = renameTag(before, {}, "Cantonesse", "Cantonese");
  assert.deepEqual(one.tags.a, ["Cantonese", "Live"]);
  const two = renameTag(one.tags, one.aliases, "Cantonese", "廣東話");
  assert.deepEqual(cleanTags(["CANTONESSE", "Cantonese"], two.aliases), [
    "廣東話",
  ]);
  assert.deepEqual(
    resolveFilter(
      { include: "cantonesse, live", exclude: "Cantonese" },
      two.aliases,
    ),
    { include: "廣東話, live", exclude: "廣東話" },
  );
  assert.equal(before.a.length, 3);
});
test("bulk assignment and removal are limited to selected IDs", () => {
  const tags = { a: ["Live"], b: ["old"] },
    aliases = { old: "New" };
  const next = updateTags(tags, aliases, ["a", "c"], "old", false);
  assert.deepEqual(next, { a: ["Live", "New"], b: ["old"], c: ["New"] });
  assert.deepEqual(updateTags(next, aliases, ["a"], "old", true).a, ["Live"]);
  assert.deepEqual(tags.a, ["Live"]);
});

test("all time spans years and includes quiet months", () => {
  const info = totals(
    [
      ["a", new Date(2024, 11, 1).getTime(), 5000, false],
      ["a", now, 7000, false],
    ],
    library,
    0,
    now,
    {},
  );
  assert.equal(info.trend.length, 25);
  assert.deepEqual(info.trend[1], { key: "2025-01", ms: 0 });
  assert.equal(
    info.trend.reduce((acc, d) => acc + d.ms, 0),
    12000,
  );
});
test("single day includes time for missing songs in the breakdown", () => {
  const info = totals(
    [
      ["a", now, 3000, false],
      ["missing", now, 1000, false],
    ],
    library,
    0,
    now,
    { a: ["love", "happy"] },
  );
  assert.equal(info.trend.length, 1);
  assert.deepEqual(breakdown(info.moods, info.duration, "Other"), [
    { name: "love", ms: 3000, start: 0, end: 75 },
    { name: "Other", ms: 1000, start: 75, end: 100 },
  ]);
});
