import test from "node:test";
import assert from "node:assert/strict";
import {
  searchLibrary,
  selection,
  type Request,
} from "../src/libraryControl.ts";
const library = [
  {
    id: "2",
    title: "Moonlight",
    artist: "Kai",
    album: "Dawn",
    track: 2,
    duration: 10,
  },
  {
    id: "1",
    title: "Sky",
    artist: "Kai",
    album: "Dawn",
    track: 1,
    duration: 10,
  },
  {
    id: "3",
    title: "Sky",
    artist: "Lin",
    album: "Dawn",
    track: 1,
    duration: 10,
  },
];
function find(kind: Request["kind"], query: string, artist?: string) {
  return searchLibrary(
    { action: "searchLibrary", kind, query, artist },
    library,
    { "1": ["peaceful"] },
    (t) => (t.id === "1" ? "[00:01.00]Over the hill" : ""),
  );
}
test("separate identically named albums and preserve track order", () => {
  assert.equal(find("album", "Dawn").length, 2);
  const album = find("album", "Dawn", "Kai")[0];
  const q = selection(album, library, undefined);
  assert.deepEqual(
    q.queue.map((t) => t.id),
    ["1", "2"],
  );
  assert.equal(q.random, false);
  assert.equal(selection(album, library, "shuffle").random, true);
});
test("artist shuffle stays within the artist", () => {
  const artist = find("artist", "Kai")[0];
  const q = selection(artist, library, undefined);
  assert.equal(q.random, true);
  assert.equal(q.queue.length, 2);
  assert.ok(q.queue.every((t) => t.artist === "Kai"));
  assert.equal(selection(artist, library, "ordered").random, false);
});
test("songs and lyrics play first before shuffle", () => {
  for (const item of [
    find("song", "Sky", "Kai")[0],
    find("lyrics", "over the hill")[0],
  ]) {
    const q = selection(item, library, undefined);
    assert.equal(q.queue[0].id, "1");
    assert.equal(q.random, true);
    assert.equal(new Set(q.queue).size, 3);
    assert.equal(selection(item, library, "only").queue.length, 1);
    const ordered = selection(item, library, "ordered");
    assert.equal(ordered.queue[ordered.index].id, "1");
  }
});
test("mood synonyms and all-library shuffle", () => {
  assert.equal(find("mood", "relaxing")[0].tracks[0].id, "1");
  assert.equal(find("library", "")[0].tracks.length, 3);
  assert.equal(find("auto", "no such name").length, 0);
});

test("local matching can list every artist without sending lyrics or changing playback", () => {
  const tracks = Array.from({ length: 25 }, (_, i) => ({
    ...library[0],
    id: String(i),
    artist: "Artist " + i,
  }));
  const request = {
    action: "searchLibrary",
    kind: "artist",
    listAll: true,
  } as const;
  const results = searchLibrary(request, tracks, {}, () => {
    throw Error("no lyrics");
  });
  assert.equal(results.length, 25);
  assert.equal(
    searchLibrary({ ...request, action: "playSelection" }, tracks, {}, () => "")
      .length,
    0,
  );
  assert.equal(
    searchLibrary({ ...request, kind: "lyrics" }, tracks, {}, () => "").length,
    0,
  );
  assert.equal(
    searchLibrary({ ...request, query: "artist" }, tracks, {}, () => "").length,
    10,
  );
});
