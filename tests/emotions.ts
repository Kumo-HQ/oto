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
