import test from "node:test";
import assert from "node:assert/strict";
import { readingKey, exchangeReading, decodeReading } from "../src/metadata.ts";
const title = "優しい彗星",
  texts = ["夜を歩く", "a".repeat(165) + "星"];
const payload = {
  kana: "やさしいすいせい",
  lines: [
    [
      [0, 1, "よる"],
      [2, 3, "ある"],
    ],
    [[165, 166, "ほし"]],
  ],
};
test("metadata keys isolate edited words and song titles", async () => {
  const key = await readingKey(title, texts);
  assert.match(key.fingerprint, /^[a-f0-9]{64}$/);
  assert.deepEqual(await readingKey(title, [...texts]), key);
  assert.notDeepEqual(await readingKey(title, ["夜"]), key);
  assert.notDeepEqual(await readingKey("Live", texts), key);
});
test("a second PC reconstructs the original text and searchable readings including long lines", async () => {
  const local = decodeReading(title, texts, payload);
  let stored: unknown = null;
  const send = async (_key: unknown, data?: unknown) => {
    if (data) stored = data;
    return { data: stored, created: !!data };
  };
  assert.equal(
    await exchangeReading(title, texts, send, () => true),
    undefined,
  );
  assert.equal(
    (await exchangeReading(title, texts, send, () => true, local))?.created,
    true,
  );
  assert.deepEqual(stored, payload);
  const remote = await exchangeReading(title, texts, send, () => true);
  assert.deepEqual(remote?.reading, local);
  assert.equal(remote?.reading.lines[0].map((p) => p.text).join(""), texts[0]);
  assert.ok(remote?.reading.search.includes("よるをあるく"));
});
test("ignore late responses and reject invalid offsets and readings", async () => {
  let active = true;
  const result = await exchangeReading(
    title,
    texts,
    async () => {
      active = false;
      return { data: payload, created: false };
    },
    () => active,
  );
  assert.equal(result, undefined);
  for (const bad of [
    [[0, 10, "よる"]],
    [
      [0, 1, "よる"],
      [0, 1, "よ"],
    ],
    [[0, 1, "invalid"]],
  ]) {
    assert.throws(() =>
      decodeReading(title, texts, { ...payload, lines: [bad, []] }),
    );
  }
});
