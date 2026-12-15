import { test } from "node:test";
import assert from "node:assert/strict";
import { extractPalette, fallback, songPhase } from "../src/atmosphere.ts";

test("cover colors stay distinct and transparent pixels are ignored", () => {
  const pixels = new Uint8ClampedArray([
    255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 0,
  ]);
  const result = extractPalette(pixels);
  assert.deepEqual(result, [
    [230, 0, 0],
    [0, 230, 0],
    [0, 0, 230],
  ]);
  assert.deepEqual(extractPalette(new Uint8ClampedArray(4)), fallback);
});
test("tracks from the same album can have distinct stable lighting", () => {
  assert.equal(songPhase("first"), songPhase("first"));
  assert.notEqual(songPhase("first"), songPhase("second"));
});
