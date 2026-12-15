import { test } from "node:test";
import assert from "node:assert/strict";
import { groupsFor, matchSongs } from "../src/library.ts";
const tracks = [
  {
    id: "3",
    album: "Live",
    albumId: "a",
    artist: "One",
    title: "Third",
    discNumber: 2,
    track: 1,
    duration: 8,
  },
  {
    id: "2",
    album: "Live",
    albumId: "a",
    artist: "One",
    title: "Second",
    track: 2,
    duration: 9,
  },
  {
    id: "1",
    album: "Live",
    albumId: "a",
    artist: "One",
    title: "First",
    track: 1,
    duration: 10,
  },
  {
    id: "4",
    album: "Live",
    albumId: "b",
    artist: "Two",
    title: "New",
    track: 1,
    duration: 9,
  },
];
test("distinct releases with the same name stay separate and discs play in order", () => {
  const albums = groupsFor(tracks, "Albums");
  assert.equal(albums.length, 2);
  assert.deepEqual(
    albums[0].tracks.map((t) => t.id),
    ["1", "2", "3"],
  );
  assert.equal(tracks[0].id, "3");
});
test("artist selection includes featured artists and scopes tag searches", () => {
  const artists = groupsFor(
    [
      ...tracks,
      { ...tracks[3], id: "5", artists: [{ name: "One" }, { name: "Two" }] },
    ],
    "Artists",
  );
  assert.deepEqual(
    artists.map((a) => a.tracks.length),
    [4, 2],
  );
  assert.deepEqual(
    matchSongs(artists[0].tracks, "live drive", {
      "1": ["Drive"],
      "4": ["Drive"],
    }).map((t) => t.id),
    ["1"],
  );
});
import { albumCovers, artwork } from "../src/artwork.ts";
test("artwork falls back within the same release, excluding identically titled albums", () => {
  const covers = albumCovers([
    { ...tracks[0], cover: "broken" },
    { ...tracks[1], cover: "shared" },
    { ...tracks[3], cover: "other" },
  ]);
  assert.deepEqual(
    artwork("host", { ...tracks[0], cover: "broken" }, covers, true),
    ["host/thumb/broken", "host/thumb/shared", "host/thumb/a", "/oto.png"],
  );
  assert.deepEqual(artwork("host", tracks[2], covers), [
    "host/cover/broken",
    "host/cover/shared",
    "host/cover/a",
    "/oto.png",
  ]);
});
