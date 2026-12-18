import assert from "node:assert/strict";
import test from "node:test";
import { islandLine } from "../src/island.ts";

test("the expanded island keeps a complete lyric with its readings", () => {
  const parts = [{ text: "明日", reading: "あした" }, { text: "の空" }];
  assert.deepEqual(islandLine("明日の空", parts, "", ""), {
    text: "明日の空",
    parts,
  });
  assert.deepEqual(islandLine("星光🌙朝早", parts, "", ""), {
    text: "星光🌙朝早",
    parts: undefined,
  });
});

test("instrumentals fall back to track metadata without stale readings", () => {
  assert.deepEqual(islandLine("", [{ text: "夜" }], "Rain", "Oto"), {
    text: "Rain · Oto",
    parts: undefined,
  });
  assert.equal(islandLine("", undefined, "Rain", "").text, "Rain");
});
