import test from "node:test";
import assert from "node:assert/strict";
import {
  recentMiss,
  nextForPreparation,
  upcomingAudio,
  playbackProgress,
} from "../src/preload.ts";
import { lookup } from "../src/lookup.ts";

const a = { title: "First", artist: "Collection", id: "a", duration: 180 };
const b = { ...a, id: "b", title: "Second" };
test("prepare only a predictable next song", () => {
  assert.equal(nextForPreparation([a, b], 0, false, false), b);
  assert.equal(nextForPreparation([a, b], 0, true, true), undefined);
  assert.equal(nextForPreparation([a, b], 1, false, false), undefined);
  assert.equal(nextForPreparation([a, b], 1, false, true), a);
  assert.equal(nextForPreparation([a, a], 0, false, true), undefined);
});
test("seek jumps cannot trigger preparation", () => {
  assert.equal(playbackProgress(14, 15, 14), 15);
  assert.equal(playbackProgress(1, 60, 1), 0);
  assert.equal(playbackProgress(15, 0, 15), 0);
});
test("misses expire at 24 hours and invalidate on metadata changes", () => {
  const record = [100, a.title, a.artist];
  assert.equal(recentMiss(record, a, 100 + 86399999), true);
  assert.equal(recentMiss(record, a, 100 + 86400000), false);
  assert.equal(recentMiss(record, b, 101), false);
  assert.equal(recentMiss(record, { ...a, artist: "New" }, 101), false);
});
test("429 stops query variants without reporting a cacheable miss", async () => {
  let calls = 0,
    complete = true;
  await assert.rejects(
    lookup(
      a,
      () => true,
      a.title,
      async () => {
        if (++calls === 1) return [];
        throw "LRCLIB cooldown 2000000000";
      },
      () => {
        complete = false;
      },
    ),
    /cooling down/,
  );
  assert.equal(calls, 2);
  assert.equal(complete, false);
});

test("prefetch two predictable songs without changing the queue", () => {
  const queue = [a, b, { ...a, id: "c" }, { ...b, id: "d" }];
  assert.deepEqual(upcomingAudio(queue, 0, false, false), ["b", "c"]);
  assert.deepEqual(upcomingAudio(queue, 2, false, false), ["d"]);
  assert.deepEqual(upcomingAudio(queue, 2, false, true), ["d", "a"]);
  assert.deepEqual(upcomingAudio(queue, 0, true, true), []);
  assert.deepEqual(upcomingAudio([a, b], 0, false, true), ["b"]);
  assert.deepEqual(upcomingAudio([a, a, b], 0, false, false), ["b"]);
  assert.deepEqual(
    queue.map((t) => t.id),
    ["a", "b", "c", "d"],
  );
});
