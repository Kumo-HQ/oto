import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defaults,
  modes,
  plan,
  preferences,
  type Track,
} from "../src/music.ts";
function track(
  i: number,
  artist = "artist" + (i % 11),
  albumId = "album" + (i % 31),
): Track {
  return {
    id: String(i),
    title: String(i),
    artist,
    albumId,
    duration: 180,
    track: i + 1,
  };
}
const fixed = () => 0.42;
test("every mode includes the complete unique selection, even beyond 50,000 songs", () => {
  const songs = Array.from({ length: 50001 }, (_, i) => track(i));
  for (const mode of modes) {
    const result = plan([...songs, songs[0]], { ...defaults, mode });
    assert.equal(result.length, songs.length);
    assert.equal(new Set(result.map((t) => t.id)).size, songs.length);
    assert.equal(songs[0].id, "0");
    assert.deepEqual(plan([], { ...defaults, mode }), []);
  }
});
test("balanced spacing is honored when possible and gracefully relaxed otherwise", () => {
  const songs = Array.from({ length: 110 }, (_, i) => track(i));
  for (const gap of [1, 3, 10]) {
    const result = plan(
      songs,
      { ...defaults, gap },
      {},
      "Songs",
      undefined,
      fixed,
    );
    result.forEach((t, i) =>
      assert(
        !result
          .slice(Math.max(0, i - gap), i)
          .some((p) => p.artist === t.artist),
      ),
    );
  }
  const uneven = Array.from({ length: 7 }, (_, i) =>
    track(i, i < 6 ? "A" : "B"),
  );
  const out = plan(uneven, { ...defaults, gap: 5 });
  assert.equal(out.length, 7);
  assert.notEqual(out[0].artist, out[1].artist);
});
test("single artist alternates releases, one album shuffles freely", () => {
  const songs = Array.from({ length: 16 }, (_, i) =>
    track(i, "same", String(i % 2)),
  );
  const result = plan(songs, defaults);
  assert(result.every((s, i) => !i || s.albumId !== result[i - 1].albumId));
  const album = songs.map((s) => ({ ...s, albumId: "one" }));
  assert.deepEqual(
    plan(album, defaults, {}, "Albums", undefined, fixed),
    plan(
      album,
      { ...defaults, mode: "True Random" },
      {},
      "Albums",
      undefined,
      fixed,
    ),
  );
});
test("album shuffle keeps releases intact in disc and track order", () => {
  const a = [
    { ...track(0, "x", "a"), discNumber: 2 },
    track(2, "x", "a"),
    track(1, "x", "a"),
    track(3, "x", "b"),
  ];
  const out = plan(
    a,
    { ...defaults, mode: "Album Shuffle" },
    {},
    "Songs",
    a[0],
  );
  assert.deepEqual(
    out.map((t) => t.id),
    ["3", "1", "2", "0"],
  );
});
test("Discovery puts unheard then oldest first, Smart delays recent tracks", () => {
  const list = [track(0), track(1), track(2)];
  const now = 1700000000000;
  const recent = { "0": now - 100, "1": now - 200 };
  for (const mode of ["Discovery", "Smart Shuffle"] as const)
    assert.deepEqual(
      plan(
        list,
        { ...defaults, mode },
        recent,
        "Songs",
        undefined,
        fixed,
        now,
      ).map((t) => t.id),
      ["2", "1", "0"],
    );
});
test("saved options are normalized", () => {
  assert.deepEqual(preferences({ gap: -1, days: 400 }), defaults);
});
