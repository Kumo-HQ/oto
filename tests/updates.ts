import assert from "node:assert/strict";
import test from "node:test";
import { get } from "svelte/store";
import { createUpdates } from "../src/updates.ts";

function fixture(fail = "") {
  const events: string[] = [];
  function step(name: string) {
    events.push(name);
    if (name === fail) throw new Error(name);
  }
  const updates = createUpdates({
    async check() { step("check"); return "0.1.7"; },
    async download(version, progress) {
      assert.equal(version, "0.1.7");
      progress(42);
      step("download");
    },
    async save() { step("save"); },
    async install() { step("install"); },
  });
  return { updates, events };
}

test("checking does not install and repeated clicks cannot start multiple installs", async () => {
  const { updates, events } = fixture();
  await Promise.all([updates.check(), updates.check()]);
  assert.deepEqual(events, ["check"]);
  assert.equal(get(updates).version, "0.1.7");
  const job = updates.install();
  assert.equal(get(updates).percent, 42);
  await Promise.all([job, updates.install(), updates.check()]);
  assert.deepEqual(events, ["check", "download", "save", "install"]);
});

for (const failure of ["check", "download", "save"]) {
  test(failure + " failure stops installation", async () => {
    const { updates, events } = fixture(failure);
    await updates.check();
    await updates.install();
    assert.equal(get(updates).phase, "error");
    assert.equal(events.at(-1), failure);
  });
}
