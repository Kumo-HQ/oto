import test from "node:test";
import assert from "node:assert/strict";
import {
  candidates,
  markFirstSeen,
  mergeQueue,
  newestFirst,
  refreshMinutes,
} from "../src/librarySync.ts";
import { defaults, modes, plan, type Track } from "../src/music.ts";

const track = (id: string, artist = id, album = id): Track => ({
  id,
  title: id,
  artist,
  album,
  duration: 200,
});
const old = ["a", "b", "c", "d", "e"].map((x) => track(x));
const ids = (list: Track[]) => list.map((t) => t.id);
const extra = [track("x"), track("y")];

test("refresh defaults to 30 minutes, including invalid stored preferences", () => {
  for (const v of [null, undefined, -1, NaN, "0", 1])
    assert.equal(refreshMinutes(v), 30);
  for (const v of [0, 15, 30, 60, 180]) assert.equal(refreshMinutes(v), v);
});
for (const mode of modes)
  test(
    mode +
      " adds once without moving the current song or changing existing order",
    () => {
      const queue = [old[2], old[1], old[0], old[4], old[3]];
      const library = [...old, ...extra];
      const history = { b: 12345 };
      const order = (items: Track[]) =>
        plan(items, { ...defaults, mode }, history);
      const result = mergeQueue(
        queue,
        old,
        2,
        library,
        [...library, ...extra],
        mode,
        1,
        order,
      );
      assert.deepEqual(result.queue.slice(0, 3), queue.slice(0, 3));
      assert.equal(result.queue[2], queue[2]);
      assert.deepEqual(
        ids(result.queue.filter((t) => old.includes(t))),
        ids(queue),
      );
      assert.deepEqual(ids(result.original), ids(library));
      assert.deepEqual(ids(result.queue).sort(), ids(library).sort());
      assert.deepEqual(history, { b: 12345 });
      const again = mergeQueue(
        result.queue,
        result.original,
        2,
        library,
        library,
        mode,
        1,
        () => assert.fail("replanned"),
      );
      assert.deepEqual(ids(again.queue), ids(result.queue));
    },
  );
test("deleted tracks do not interrupt playback or erase the played prefix", () => {
  const library = [old[2], old[4], ...extra];
  const result = mergeQueue(
    old,
    old,
    1,
    library,
    extra,
    "Balanced",
    1,
    (x) => x,
  );
  assert.equal(result.queue[1], old[1]);
  assert.deepEqual(ids(result.queue.slice(0, 2)), ["a", "b"]);
  assert.ok(!ids(result.queue).includes("d"));
  assert.ok(ids(result.original).includes("b"));
});
test("album shuffle inserts within an upcoming album without splitting it", () => {
  const queue = [
    old[0],
    { ...track("t1", "band", "album"), track: 1 },
    { ...track("t3", "band", "album"), track: 3 },
    old[4],
  ];
  const t2 = { ...track("t2", "band", "album"), track: 2 };
  const result = mergeQueue(
    queue,
    queue,
    0,
    [...queue, t2],
    [t2],
    "Album Shuffle",
    1,
    (x) => x,
  );
  assert.deepEqual(ids(result.queue), ["a", "t1", "t2", "t3", "e"]);
});
test("preset, artist and search filters limit additions while static queues stay fixed", () => {
  const data = [
    track("new", "band"),
    track("new2", "solo"),
    track("old", "band"),
    track("new3", "band"),
  ];
  const catalog = [{ id: "p", tracks: data.slice(0, 3) }];
  assert.deepEqual(
    ids(
      candidates(
        { preset: "p", group: "band", query: "new" },
        "Artists",
        data,
        catalog,
        {},
      ),
    ),
    ["new"],
  );
  assert.deepEqual(candidates(null, "Songs", data, catalog, {}), []);
  assert.deepEqual(
    candidates({ preset: "deleted" }, "Songs", data, catalog, {}),
    [],
  );
});
test("recently added uses Navidrome dates and retains first-seen fallback across restarts", () => {
  const a = { ...track("a"), created: "2026-12-10T00:00:00Z" };
  const b = track("b");
  const c = track("c");
  const d = markFirstSeen([a, b], null, 1);
  const next = markFirstSeen([a, b, c], d, Date.parse("2026-12-11"));
  const none = markFirstSeen([a, b, c], next, Date.now());
  assert.deepEqual(none, next);
  assert.deepEqual(ids(newestFirst([a, b, c])), ["c", "a", "b"]);
});
