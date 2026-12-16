import test from "node:test";
import assert from "node:assert/strict";
import { captions, rank, variants, shift } from "../src/lookup.ts";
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
