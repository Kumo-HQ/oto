import { test } from "node:test";
import assert from "node:assert/strict";
import { queueExtras, offlineMoods, serverLyrics } from "../src/queueExtras.ts";
import type { Profile } from "../src/profile.ts";

const track = { id: "a", title: "さくら", artist: "Test", duration: 90 };
function fixture() {
  const docs: Record<string, string> = {};
  return {
    docs,
    read: (key: string) => JSON.parse(docs[key] ?? "null"),
    save: (values: Record<string, string>) => Object.assign(docs, values),
  } as Profile;
}

test("a second details pass fills gaps without replacing saved lyrics or fetching audio", async () => {
  const owner = fixture();
  const calls: string[] = [];
  let retry = false;
  const pass = () =>
    queueExtras(owner, {
      active: () => true,
      cover: async (id) => {
        calls.push(id);
        return true;
      },
      lyrics: async () => {
        calls.push("lyrics");
        return [
          {
            synced: true,
            offset: 50,
            line: [{ value: "桜の花", start: 1200 }],
          },
        ];
      },
      moods: async () => {
        calls.push("tags");
        return retry ? ["oto-emotion:love"] : [];
      },
      reading: async (key) => {
        assert.equal(key.language, "ja");
        assert.equal("data" in key, false);
        calls.push("reading");
        return {
          created: false,
          data: { kana: "さくら", lines: [[[0, 1, "さくら"]]] },
        };
      },
    });
  const fill = pass();
  assert.deepEqual((await fill(track, ["album"])).absent, ["tags"]);
  assert.equal(owner.docs["lyrics:remote:a"], "[00:01.25]桜の花");
  assert.equal(owner.read("jp:reading:a").lines[0][0].reading, "さくら");
  retry = true;
  calls.length = 0;
  await fill(track, ["album"]);
  assert.deepEqual(calls, ["tags"]);
  assert.deepEqual(offlineMoods(owner, track), ["oto-emotion:love"]);
  calls.length = 0;
  await pass()(track, ["album"]);
  assert.deepEqual(calls, ["album"]); // disk check only
});

test("manual changes, rejected lyrics and server emotions win over optional providers", async () => {
  const owner = fixture();
  owner.save({
    "lyrics:a": "edited",
    "emotion:a": '{"removed":["happy"]}',
    "lyrics:rejected:b": "true",
  });
  let calls = 0;
  const fill = queueExtras(owner, {
    active: () => true,
    cover: async () => true,
    lyrics: async () => {
      calls++;
      return null;
    },
    search: async () => {
      calls++;
      return "guess";
    },
    analyze: async () => {
      calls++;
    },
    moods: async () => {
      calls++;
      return [];
    },
  });
  await fill(track, []);
  await fill({ ...track, id: "b", moods: ["oto-emotion:happy"] }, []);
  assert.equal(calls, 0);
  assert.equal(owner.docs["lyrics:a"], "edited");
});

test("optional fallback runs only on confirmed gaps and caches results", async () => {
  const owner = fixture();
  let calls = 0;
  const fill = queueExtras(owner, {
    active: () => true,
    cover: async () => true,
    lyrics: async () => null,
    search: async () => {
      calls++;
      return "local lyrics";
    },
    analyze: async (id) => {
      calls++;
      owner.save({ ["emotion:" + id]: '{"analysis":{}}' });
    },
    moods: async () => [],
  });
  await fill(track, ["cover"]);
  await fill(track, ["cover"]);
  assert.equal(calls, 2);
  assert.equal(owner.docs["lyrics:remote:a"], "local lyrics");
  assert.equal(serverLyrics([]), "");
});

test("metadata refresh updates server copies while preserving edits", async () => {
  const owner = fixture();
  owner.save({
    "lyrics:remote:a": "old",
    "lyrics:b": "manual",
    "emotion:a": '{"added":["love"]}',
  });
  const fill = queueExtras(owner, {
    active: () => true,
    cover: async (_, refresh) => {
      assert.equal(refresh, true);
      return true;
    },
    lyrics: async (id) => {
      assert.equal(id, "a");
      return [{ line: [{ value: "updated" }] }];
    },
    moods: async () => ["oto-emotion:happy"],
  });
  await fill(track, ["album"], true);
  await fill({ ...track, id: "b" }, ["album"], true);
  assert.equal(owner.docs["lyrics:remote:a"], "updated");
  assert.equal(owner.docs["lyrics:b"], "manual");
  assert.deepEqual(owner.read("emotion:a").added, ["love"]);
  assert.deepEqual(offlineMoods(owner, track), ["oto-emotion:happy"]);
});
