import { test } from "node:test";
import assert from "node:assert/strict";
import { weeklyMixes, monday, mix } from "../src/library.ts";
const tracks = Array.from({ length: 202 }, (_, i) => ({
  id: String(i),
  artist: "Sky",
  title: "Night",
  duration: 90,
  genre: "Pop",
  moods: ["oto-emotion:happy"],
}));
test("presets preserve legacy searches and do not cap matches", () => {
  assert.equal(mix(tracks, "sky night", {}).length, 202);
  assert.equal(
    mix(tracks, "", {}, { include: "Happy, Jazz", exclude: "", all: false })
      .length,
    202,
  );
});
test("personal tags and removed moods take precedence over embedded emotions", () => {
  const tags = {
    "0": ["Japanese"],
    "1": ["Japanese", "happy"],
    "2": ["Japanese", "happy", "live"],
  };
  const filter = {
    include: "Japanese, happy, POP",
    exclude: "live",
    all: true,
  };
  assert.deepEqual(mix(tracks, "sky", tags, filter), [tracks[1]]);
  assert.deepEqual(
    mix(tracks, "", tags, { include: "", exclude: "happy", all: false }),
    [tracks[0]],
  );
});

test("collections combine releases with individual picks and still respect exclusions", () => {
  const source = tracks
    .slice(0, 4)
    .map((t, i) => ({ ...t, albumId: i < 2 ? "album" : "other" }));
  const rules = {
    include: "",
    exclude: "Live",
    all: false,
    albums: ["album"],
    songs: ["0", "2"],
  };
  assert.deepEqual(mix(source, "", { "1": ["Live"] }, rules), [
    source[0],
    source[2],
  ]);
  assert.deepEqual(
    mix(source, "", {}, { ...rules, albums: ["missing"], songs: [] }),
    [],
  );
});

test("weekly naming follows actual tag pairs and respects dismissals", () => {
  const now = new Date(2026, 11, 16).getTime();
  assert.equal(monday(now), new Date(2026, 11, 14).getTime());
  const lib = tracks.slice(0, 10).map((t) => ({ ...t, genre: "", moods: [] }));
  const tags = Object.fromEntries(
    lib.map((t, i) => [
      t.id,
      i < 5 ? ["Cantonese", "Calm"] : ["Japanese", "romantic"],
    ]),
  );
  const w = weeklyMixes(lib, tags, {}, now, []);
  const first = w.items[0];
  assert.ok(["Harbour Breeze", "Sakura Letters"].includes(first.name));
  assert.equal(mix(lib, "", tags, first.rules).length, 5);
  assert.ok(w.items.length <= 4);
  const next = weeklyMixes(
    lib,
    tags,
    {},
    now,
    [],
    { ...w, hidden: [first.id] },
    true,
  );
  assert.ok(!next.items.some((t) => t.id === first.id));
  const saved = weeklyMixes(lib, tags, {}, now, [
    { name: "Mine", tracks: lib },
  ]);
  assert.ok(saved.items.every((i) => mix(lib, "", tags, i.rules).length < 10));
});
test("history filters stay dynamic after saving", () => {
  const now = Date.now(),
    recent = { "0": now, "1": now - 40 * 86400000 };
  const rules = { include: "", exclude: "", all: false };
  assert.deepEqual(
    mix(
      tracks.slice(0, 3),
      "",
      {},
      { ...rules, history: "unheard" },
      recent,
      now,
    ),
    [tracks[2]],
  );
  assert.deepEqual(
    mix(
      tracks.slice(0, 3),
      "",
      {},
      { ...rules, history: "forgotten" },
      recent,
      now,
    ),
    [tracks[1]],
  );
});
