import { test } from "node:test";
import assert from "node:assert/strict";
import { shuffle, parseLyrics, stamp } from "../src/music.ts";
test("all 50000 IDs appear once, source unchanged", () => {
  const ids = Array.from({ length: 50000 }, (_, i) => i);
  const copy = shuffle(ids);
  assert.deepEqual(
    copy.slice().sort((a, b) => a - b),
    ids,
  );
  assert.equal(ids[49999], 49999);
  assert.deepEqual(
    shuffle([1, 2, 3], () => 0),
    [2, 3, 1],
  );
});
test("LRC timestamps and multiple choruses", () => {
  assert.equal(stamp(59.999), "01:00.00");
  assert.deepEqual(
    parseLyrics("[ar:Oto]\n[00:10][00:04.50]a").map((x) => x.time),
    [4.5, 10],
  );
});
