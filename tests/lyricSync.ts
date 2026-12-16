import test from "node:test";
import assert from "node:assert/strict";
import {
  canPublish,
  verifySaved,
  waiting,
  confirmed,
  publishAutomatically,
  type Proof,
} from "../src/lyricSync.ts";
const lines = [{ text: "夜", time: 1.25 }];
const proof = {
  path: "song.wav",
  version: "old",
  target: JSON.stringify(["local", "/music"]),
};
test("existing or changed server copies require review", () => {
  assert.equal(canPublish("discovered", "song.wav", "missing", true), false);
  assert.equal(canPublish("discovered", "song.wav", "old", true, proof), true);
  assert.equal(canPublish("edited", "song.wav", "old", true), false);
  assert.equal(canPublish("edited", "song.wav", "old", true, proof), true);
  assert.equal(canPublish("edited", "song.wav", "new", true, proof), false);
  assert.equal(canPublish("edited", "other.wav", "old", true, proof), false);
});
test("verification checks times, offsets and text", () => {
  const data = [
    { synced: true, offset: 50, line: [{ start: 1200, value: "夜" }] },
  ];
  assert.ok(confirmed(data, lines));
  assert.ok(!confirmed(data, [{ ...lines[0], time: 1.9 }]));
  assert.ok(!confirmed(data, [{ ...lines[0], text: "other" }]));
  assert.ok(!confirmed(null, lines));
});
async function simulate(path: string, stale = false, verify = true) {
  const writes: string[] = [];
  let remembered: Proof | undefined;
  let active = true;
  const status = await publishAutomatically({
    lines,
    id: "1",
    kind: "discovered",
    active: () => active,
    remember: (value) => {
      remembered = value;
    },
    async call<T>(name: string, args: Record<string, unknown>) {
      if (name === "bridge_config")
        return { url: "local", prefix: "/music" } as T;
      if (name === "lyrics")
        return (
          writes.length && verify
            ? [{ synced: true, line: [{ start: 1250, value: "夜" }] }]
            : null
        ) as T;
      if (name === "bridge_path") return "" as T;
      if (name === "bridge_resolve") return path as T;
      if (args.lyrics) {
        assert.equal(args.version, "missing");
        writes.push(String(args.lyrics));
        return { version: "new" } as T;
      }
      active = !stale;
      return { version: "missing" } as T;
    },
  });
  return { status, writes, remembered };
}
test("discovery publishes the timed LRC and retains the bridge receipt while Navidrome catches up", async () => {
  const result = await simulate("song.wav");
  assert.deepEqual(result.writes, ["[00:01.25]夜\n"]);
  assert.equal(result.remembered?.version, "new");
  assert.equal(result.status.state, "Verified in Navidrome");
  const failed = await simulate("song.wav", false, false);
  assert.equal(failed.status.state, waiting);
  assert.equal(failed.remembered?.version, "new");
  assert.equal(failed.writes.length, 1);
});
test("no write for missing paths or stale previews", async () => {
  assert.equal((await simulate("")).status.state, "Review required");
  assert.deepEqual((await simulate("")).writes, []);
  assert.deepEqual((await simulate("song.wav", true)).writes, []);
});

test("verification tolerates a read failure and stale results, and stops after a song change", async () => {
  let n = 0;
  const read = async () => {
    if (++n === 1) throw Error("offline");
    return n === 2
      ? null
      : [{ synced: true, line: [{ start: 1250, value: "夜" }] }];
  };
  assert.equal(await verifySaved(read, lines, () => true, [0, 0, 0, 0]), true);
  assert.equal(n, 3);
  assert.equal(await verifySaved(read, lines, () => false, [0]), false);
  assert.equal(n, 3);
});
