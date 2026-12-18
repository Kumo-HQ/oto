import test from "node:test";
import assert from "node:assert/strict";
import { annotate, spoken, japanese, splitReading } from "../src/japanese.ts";
import { searchLibrary } from "../src/libraryControl.ts";
import kuromoji from "@faanau/kuromoji";
test("Japanese detection is conservative and can be overridden", () => {
  assert.equal(japanese("陳奕迅 任我行"), false);
  assert.equal(japanese("優しい彗星"), true);
  assert.equal(japanese("君を待つ"), true);
  assert.equal(japanese("彗星", "on"), true);
  assert.equal(japanese("夜に駆ける", "off"), false);
});
test("keep kana suffixes and unknown words intact", () => {
  assert.deepEqual(splitReading("優しい", "ヤサシイ"), [
    { text: "優", reading: "やさ" },
    { text: "しい" },
  ]);
  assert.deepEqual(splitReading("彗星"), [{ text: "彗星" }]);
  assert.deepEqual(
    annotate("語 !", () => [{ surface_form: "語", reading: "ゴ" }]),
    [{ text: "語 !" }],
  );
});
test("real dictionary generates searchable readings without modifying lyrics", async () => {
  const tokenizer = await new Promise<import("@faanau/kuromoji").Tokenizer>(
    (resolve, reject) =>
      kuromoji
        .builder({ dicPath: "node_modules/@faanau/kuromoji/dict" })
        .build((err, t) => (err ? reject(err) : resolve(t))),
  );
  const read = (s: string) => annotate(s, (v) => tokenizer.tokenize(v));
  const track = {
    id: "1",
    artist: "Artist",
    title: "優しい彗星",
    duration: 200,
  };
  const line = "今日も君を待つ";
  const parts = read(line);
  assert.equal(parts.map((p) => p.text).join(""), line);
  const entry = {
    title: track.title,
    kana: spoken(read(track.title)),
    lines: [parts],
    search: spoken(parts),
  };
  assert.equal(entry.kana, "やさしいすいせい");
  assert.equal(entry.search, "きょうもきみをまつ");
  for (const [kind, query] of [
    ["song", "ヤサシイスイセイ"],
    ["lyrics", "きみをまつ"],
  ] as const) {
    const req = { action: "searchLibrary" as const, kind, query };
    assert.equal(searchLibrary(req, [track], {}, () => line).length, 0);
    assert.equal(
      searchLibrary(
        req,
        [track],
        {},
        () => line,
        () => entry,
      )[0].name,
      track.title,
    );
  }
});

import { cueReadings } from "../src/japanese.ts";
test("controller readings use original UTF-16 offsets and omit stale or clipped text", () => {
  const parts = [{ text: "🎵優", reading: "やさ" }, { text: "しい" }];
  assert.deepEqual(cueReadings("🎵優しい", parts), [[0, 3, "やさ"]]);
  assert.deepEqual(cueReadings("other", parts), []);
  const long = "a".repeat(159);
  assert.deepEqual(
    cueReadings(long + "彗星", [
      { text: long },
      { text: "彗星", reading: "すいせい" },
    ]),
    [],
  );
});
