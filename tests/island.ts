import assert from "node:assert/strict";
import test from "node:test";
import { islandLines, islandProgress } from "../src/island.ts";

test("the notch separates words, never a reading and its kanji", () => {
  const words = islandLines("violet morning", undefined, "", "", true);
  assert.deepEqual(
    words.map((p) => p.text.trim()),
    ["violet", "morning"],
  );
  const reading = { text: "明日", reading: "あした" };
  const ja = islandLines("明日の空", [reading, { text: "の空" }], "", "", true);
  assert.deepEqual(ja[0].parts, [reading]);
  assert.equal(ja[1].text, "の空");
  assert.deepEqual(islandProgress(ja, 0.25), [0.5, 0]);
  assert.deepEqual(islandProgress(ja, 0.75), [1, 0.5]);
});
test("one word stays visible on one side and unnotched screens use one line", () => {
  assert.deepEqual(
    islandLines("Moonlight", undefined, "", "", true).map((p) => p.text),
    ["", "Moonlight"],
  );
  assert.equal(islandLines("Moonlight", undefined, "", "", false).length, 1);
  assert.deepEqual(
    islandLines("", undefined, "Rain", "Oto", true).map((p) => p.text),
    ["Rain", "Oto"],
  );
  assert.equal(
    islandLines("", undefined, "Rain", "Oto", false)[0].text,
    "Rain · Oto",
  );
});
test("Cantonese text and emoji stay intact across the camera gap", () => {
  const line = "星光🌙朝早";
  const sides = islandLines(line, undefined, "", "", true);
  assert.equal(sides.map((p) => p.text).join(""), line);
  assert.ok(sides.every((p) => p.text.length));
});
