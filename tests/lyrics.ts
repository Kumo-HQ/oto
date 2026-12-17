import test from "node:test";
import assert from "node:assert/strict";
import {
  defaultLyricsQuery,
  lookup,
  firstTitleMatch,
  captions,
  rank,
  variants,
  shift,
} from "../src/lookup.ts";
const song = {
  id: "test",
  title: "任我行",
  artist: "陳奕迅 Eason Chan",
  duration: 250,
};
const match = {
  id: 1,
  trackName: "任我行",
  artistName: "陳奕迅",
  duration: 249,
  albumName: "",
  syncedLyrics: "[00:01.00]test",
};
test("rank the recording above covers and live versions", () => {
  const rows = rank(
    [
      { ...match, id: 2, artistName: "Other" },
      { ...match, id: 3, duration: 320 },
      { ...match, id: 4, trackName: "任我行 (Live)" },
      match,
      match,
    ],
    song,
    [song.title],
    song.artist,
  );
  assert.equal(rows.length, 4);
  assert.deepEqual(
    rows.filter((r) => r.strong).map((r) => r.id),
    [1],
  );
  assert.equal(rows[0].id, 1);
});
test("Chinese variants and full width titles", async () => {
  assert.ok((await variants("所多瑪城")).includes("所多玛城"));
  assert.ok((await variants("所多玛城")).includes("所多瑪城"));
  assert.deepEqual(await variants("夜に駆ける"), ["夜に駆ける"]);
  assert.deepEqual(await variants("ＹＯＡＳＯＢＩ"), ["YOASOBI"]);
});
test("YouTube VTT and SRT timing, repeated rolling captions and offsets", () => {
  assert.equal(
    captions(
      "WEBVTT\n\n00:01.250 --> 00:02.200 align:start\n<c>one</c>\n\n00:02.200 --> 00:03.500\none\ntwo",
    ),
    "[00:01.25]one\n[00:02.20]two",
  );
  assert.equal(
    captions("1\r\n01:00:01,123 --> 01:00:04,123\r\n夜"),
    "[60:01.12]夜",
  );
  assert.equal(shift("[00:00.50][01:02.30]a", -1000), "[00:00.00][01:01.30]a");
});

test("auto-use the first title match even for conflicting timestamps or durations", () => {
  const recording = { ...song, album: "The Key" };
  const exact = {
    ...match,
    albumName: "The Key",
    artistName: song.artist,
    id: 8,
  };
  const alias = { ...match, albumName: "The Key", id: 9 };
  const another = { ...exact, id: 10, syncedLyrics: "[00:13.22]other" };
  const pick = (rows: (typeof match)[]) =>
    firstTitleMatch(rank(rows, recording, [song.title], song.artist));
  assert.equal(pick([match, alias, exact])?.id, 8);
  assert.equal(pick([exact, another])?.id, 8);
  assert.equal(pick([{ ...exact, duration: 100 }])?.id, 8);
  assert.equal(pick([{ ...exact, artistName: "Other" }])?.id, 8);
  assert.equal(pick([{ ...exact, trackName: "任我行 remix" }]), undefined);
  assert.equal(
    pick([{ ...exact, syncedLyrics: "", plainLyrics: "untimed" }])?.id,
    8,
  );
  assert.equal(pick([]), undefined);
});
test("accept alternate title scripts but skip empty results", async () => {
  const recording = { ...song, title: "所多瑪城" };
  const list = rank(
    [
      { ...match, trackName: "所多玛城" },
      { ...match, id: 2, trackName: "所多瑪城", syncedLyrics: "" },
    ],
    recording,
    await variants(recording.title),
    song.artist,
  );
  assert.equal(firstTitleMatch(list)?.id, 1);
});
import { applyTiming, dragOffset } from "../src/timing.ts";

test("drag offsets scale with zoom and preserve the source and spacing", () => {
  const lines = [
    { time: -1, text: "untimed" },
    { time: 1.75, text: "a" },
    { time: 5.25, text: "b" },
  ];
  assert.equal(dragOffset(250, 100, 50), 2250);
  assert.equal(dragOffset(250, -100, 100), -750);
  const times = (ms: number) => applyTiming(lines, ms).map((l) => l.time);
  assert.deepEqual(times(-750), [-1, 1, 4.5]);
  assert.deepEqual(times(500), [-1, 2.25, 5.75]);
  assert.deepEqual(times(-2000), [-1, 0, 3.25]);
  assert.deepEqual(times(0), [-1, 1.75, 5.25]);
});
import { moveBoundary, retime } from "../src/timing.ts";

test("a divider edits one boundary without moving later lyrics", () => {
  const lines = [0, 4, 4, 8, 12].map((time) => ({ time, text: String(time) }));
  const move = (ms: number) => moveBoundary(lines, {}, 4000, ms, 24, 0);
  assert.deepEqual(
    retime(lines, move(5000)).map((l) => l.time),
    [0, 5, 5, 8, 12],
  );
  assert.equal(move(12000)[4000], 7950);
  assert.equal(move(-20)[4000], 50);
  assert.deepEqual(moveBoundary(lines, move(5000), 4000, 4000, 24, 0), {});
  assert.deepEqual(
    applyTiming(retime(lines, move(5000)), 500).map((l) => l.time),
    [0.5, 5.5, 5.5, 8.5, 12.5],
  );
});
import { appendMark } from "../src/timing.ts";
test("plain lyrics get one ordered mark per line, including zero", () => {
  const first = appendMark([], 0, 3, 10);
  assert.deepEqual(first, [0]);
  assert.equal(appendMark(first, 0.01, 3, 10), first);
  const second = appendMark(first, 3.456, 3, 10);
  assert.deepEqual(second, [0, 3460]);
  assert.equal(appendMark(second, 1, 3, 10), second);
  assert.equal(appendMark(second, 10, 3, 10), second);
  const final = appendMark(second, 7, 3, 10);
  assert.deepEqual(final, [0, 3460, 7000]);
  assert.equal(appendMark(final, 8, 3, 10), final);
});
test("a collection artist never blocks title search", async () => {
  const collection = { ...song, artist: "My collection" };
  const result = await lookup(
    collection,
    () => true,
    song.title,
    async (q) => (q.artist ? [] : [match]),
  );
  assert.equal(firstTitleMatch(result)?.id, 1);
});
test("parse artist before or after title and merge duplicate hits", async () => {
  for (const input of [
    "任我行 陳奕迅",
    "陳奕迅 - 任我行 (Official MV)",
    "陳奕迅　任我行",
    "任我行—陳奕迅",
  ]) {
    const queries: string[] = [];
    const result = await lookup(
      { ...song, title: input, artist: "Collection" },
      () => true,
      input,
      async (q) => {
        queries.push(JSON.stringify(q));
        return q.general || q.title === match.trackName ? [match] : [];
      },
    );
    assert.equal(firstTitleMatch(result)?.id, 1, input);
    assert.equal(result.length, 1);
    assert.equal(new Set(queries).size, queries.length);
    assert.ok(queries.length <= 5);
  }
});
test("mixed script names and multiword titles can match in either order", async () => {
  for (const [input, title, artist] of [
    ["Eason Chan 任我行", "任我行", "Eason Chan"],
    ["夜に駆ける YOASOBI", "夜に駆ける", "YOASOBI"],
    ["Taylor Swift Love Story", "Love Story", "Taylor Swift"],
  ]) {
    const result = await lookup(
      { ...song, title },
      () => true,
      input,
      async (q) =>
        q.title === title
          ? [{ ...match, trackName: title, artistName: artist }]
          : [],
    );
    assert.equal(firstTitleMatch(result)?.id, 1, input);
  }
});
test("no automatic selection on fragment alone, stop stale searches", async () => {
  const result = await lookup(
    song,
    () => true,
    "任我行 Other",
    async () => [match],
  );
  assert.equal(firstTitleMatch(result), undefined);
  let calls = 0;
  assert.deepEqual(
    await lookup(
      song,
      () => calls === 0,
      "任我行 Other",
      async () => {
        calls++;
        return [match];
      },
    ),
    [],
  );
  assert.equal(calls, 1);
});

test("lyrics search defaults to the title and full artist or just the title", () => {
  assert.equal(defaultLyricsQuery(song), song.title + " - " + song.artist);
  assert.equal(defaultLyricsQuery({ ...song, artist: "  " }), song.title);
});
