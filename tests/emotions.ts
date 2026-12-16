import test from "node:test";
import assert from "node:assert/strict";
import { moodInfo, suggestions } from "../src/emotions.ts";
const analysis = {
  model: "test",
  energy: 6,
  valence: 5,
  scores: {
    christmas: 0.92,
    energetic: 0.88,
    fun: 0.82,
    fast: 0.79,
    happy: 0.78,
  },
};
test("cap suggestions and suppress weak seasonal predictions", () =>
  assert.deepEqual(suggestions(analysis), ["energetic", "fun", "fast"]));
test("manual changes override new predictions and embedded moods", () => {
  const result = moodInfo(
    { analysis, added: ["horror"], removed: ["energetic", "fun"] },
    ["oto-emotion:fun", "oto-emotion:happy", "Personal"],
  );
  assert.deepEqual(result.tags, ["horror", "happy", "fast"]);
  assert.equal(result.effect, "bats");
  assert.equal(result.energy, 6);
});
test("manually chosen snow works without an analyzer", () =>
  assert.equal(moodInfo({ added: ["christmas"] }).effect, "snow"));

test("seasonal effects use snowflakes and hearts for manual and server tags", () => {
  for (const tag of ["love", "romantic"]) {
    assert.equal(moodInfo({ added: [tag] }).effect, "hearts");
    assert.equal(moodInfo({}, ["oto-emotion:" + tag]).effect, "hearts");
  }
  assert.equal(moodInfo({ added: ["christmas"] }).effect, "snow");
});

test("scene selection follows tag order, corrections and server tags", () => {
  const server = ["oto-emotion:travel"];
  assert.equal(moodInfo({ added: ["retro"] }, server).effect, "retrowave");
  assert.equal(
    moodInfo({ removed: ["travel"], analysis }, server).effect,
    "sparks",
  );
  assert.equal(moodInfo({}, server).effect, "peaks");
  assert.equal(
    moodInfo({ analysis: { ...analysis, scores: { dream: 0.97 } } }).effect,
    "aurora",
  );
  assert.equal(moodInfo({ added: ["spring"] }).effect, "petals");
  assert.equal(moodInfo({ added: ["unmapped"] }).effect, "none");
});

import { effects, moodKinds } from "../src/effects/catalog.ts";
test("every renderer effect has a tag and every tag maps to a supported effect", () => {
  assert.deepEqual(new Set(Object.values(effects)), new Set(moodKinds));
});

test("Sakura Garden follows style tags independently of language", () => {
  for (const tag of [
    "sakura",
    "hanami",
    "wafuu",
    "japanese-traditional",
    "zen",
  ]) {
    assert.equal(
      moodInfo({ added: [tag] }, ["oto-emotion:stars"]).effect,
      "sakura",
    );
    assert.equal(moodInfo({}, ["oto-emotion:" + tag]).effect, "sakura");
  }
  assert.equal(moodInfo({ added: ["japanese"] }).effect, "none");
  assert.equal(
    moodInfo({ removed: ["sakura"] }, [
      "oto-emotion:sakura",
      "oto-emotion:ballad",
    ]).effect,
    "petals",
  );
});
