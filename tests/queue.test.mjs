import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readState,
  readConfig,
  patchConfig,
  setDone,
  setMeta,
  applyChanges,
  migrate,
  prune,
} from "../extension/store.js";
import {
  createQueue,
  QueueError,
  MAX_ATTEMPTS,
  backoff,
} from "../extension/queue.js";

// Minimal in-memory stand-in for chrome.storage.local.
export function memoryArea(initial = {}) {
  const data = structuredClone(initial);
  const pick = (keys) => {
    if (keys == null) return structuredClone(data);
    const list = typeof keys === "string" ? [keys] : keys;
    return Object.fromEntries(
      list.filter((k) => k in data).map((k) => [k, structuredClone(data[k])]),
    );
  };
  return {
    data,
    get: async (keys) => pick(keys),
    set: async (items) => void Object.assign(data, structuredClone(items)),
    remove: async (keys) => {
      for (const k of typeof keys === "string" ? [keys] : keys) delete data[k];
    },
  };
}

test("config patches do not overwrite fields changed elsewhere", async () => {
  const area = memoryArea({ config: { apiKey: "old", theme: "dark" } });
  // The new tab loaded config before settings saved a new key…
  const stale = await readConfig(area);
  await patchConfig(area, { apiKey: "new" });
  // …and then toggles the theme. Only the theme should change.
  await patchConfig(area, { theme: stale.theme === "dark" ? "light" : "dark" });
  assert.equal(area.data.config.apiKey, "new");
  assert.equal(area.data.config.theme, "light");
});

test("per-bookmark keys let concurrent writers coexist", async () => {
  const area = memoryArea();
  await Promise.all([
    setMeta(area, "1", { zhTitle: "一" }),
    setDone(area, "2", 5),
    setMeta(area, "3", { zhTitle: "三" }),
  ]);
  const s = await readState(area);
  assert.deepEqual(Object.keys(s.meta).sort(), ["1", "3"]);
  assert.deepEqual(s.done, { 2: 5 });
  await setDone(area, "2", undefined);
  assert.deepEqual((await readState(area)).done, {});
});

test("applyChanges reports which parts of state changed", () => {
  const state = { meta: {}, done: { 9: 1 }, config: {} };
  const kinds = applyChanges(state, {
    "meta:1": { newValue: { zhTitle: "x" } },
    "done:9": { newValue: undefined },
    queue: { newValue: {} },
  });
  assert.deepEqual([...kinds].sort(), ["done", "meta", "other"]);
  assert.equal(state.meta[1].zhTitle, "x");
  assert.deepEqual(state.done, {});
});

test("migrate splits legacy objects and prune drops deleted bookmarks", async () => {
  const area = memoryArea({
    config: { theme: "light" },
    meta: { 1: { zhTitle: "a" }, 2: { zhTitle: "b" } },
    done: { 2: 10 },
    pending: ["1"],
  });
  assert.deepEqual(Object.keys((await readState(area)).meta), ["1", "2"]);
  assert.equal(await migrate(area), true);
  assert.equal(area.data.meta, undefined);
  assert.equal(area.data.pending, undefined);
  assert.equal(area.data["done:2"], 10);
  assert.equal(await migrate(area), false);
  assert.equal(await prune(area, ["1"]), 2);
  assert.deepEqual(Object.keys(area.data).sort(), ["config", "meta:1"]);
});

function harness(process, start = 1_000_000) {
  let clock = start;
  const area = memoryArea();
  const scheduled = [];
  const errors = [];
  const q = createQueue({
    area,
    process,
    now: () => clock,
    schedule: (ms) => scheduled.push(ms),
    onError: (e, id) => errors.push([id, e.message]),
  });
  return {
    q,
    area,
    scheduled,
    errors,
    tick: (ms) => (clock += ms),
  };
}

test("a failing bookmark does not block the rest of the queue", async () => {
  const seen = [];
  const h = harness(async (id) => {
    seen.push(id);
    if (id === "bad") throw Error("bad JSON");
  });
  await h.q.add(["bad", "a", "b"], { delay: 0 });
  await h.q.drain();
  assert.deepEqual(seen, ["bad", "a", "b"]);
  const s = await h.q.status();
  assert.deepEqual(
    s.items.map((x) => [x.id, x.attempts]),
    [["bad", 1]],
  );
  assert.equal(h.scheduled.at(-1), backoff(1));
});

test("items are dropped into `failed` after MAX_ATTEMPTS", async () => {
  const h = harness(async () => {
    throw Error("always");
  });
  await h.q.add(["x"], { delay: 0 });
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    await h.q.drain();
    h.tick(backoff(MAX_ATTEMPTS));
  }
  const s = await h.q.status();
  assert.equal(s.items.length, 0);
  assert.equal(s.failed.x, "always");
  // Re-adding (manual "整理" click) clears the failure and retries.
  await h.q.add(["x"], { delay: 0 });
  assert.equal((await h.q.status()).failed.x, undefined);
});

test("auth and rate-limit errors pause the whole queue", async () => {
  let calls = 0;
  const h = harness(async () => {
    calls++;
    throw new QueueError("429", "pause", 120_000);
  });
  await h.q.add(["a", "b", "c"], { delay: 0 });
  await h.q.drain();
  assert.equal(calls, 1, "stops after the first pause");
  const s = await h.q.status();
  assert.equal(s.items.length, 3);
  assert.equal(s.items[0].attempts, 0, "pause does not burn retries");
  assert.equal(h.scheduled.at(-1), 120_000);
  await h.q.drain();
  assert.equal(calls, 1, "still paused");
  await h.q.resume();
  await h.q.drain();
  assert.equal(calls, 2);
});

test("deleted bookmarks are dropped without retry", async () => {
  const h = harness(async (id) => {
    if (id === "gone") throw new QueueError("missing", "gone");
  });
  await h.q.add(["gone", "ok"], { delay: 0 });
  await h.q.drain();
  const s = await h.q.status();
  assert.equal(s.items.length, 0);
  assert.deepEqual(s.failed, {});
});

test("the queue processes a whole batch per run, not three items", async () => {
  const seen = [];
  const h = harness(async (id) => void seen.push(id));
  const ids = Array.from({ length: 20 }, (_, i) => String(i));
  await h.q.add(ids, { delay: 0 });
  await h.q.drain();
  assert.equal(seen.length, 8);
  assert.ok(h.scheduled.at(-1) === 0, "remaining items run right away");
  await h.q.drain();
  await h.q.drain();
  assert.equal(seen.length, 20);
  assert.equal(new Set(seen).size, 20);
});

test("items are not processed before their delay and duplicates merge", async () => {
  const seen = [];
  const h = harness(async (id) => void seen.push(id));
  await h.q.add(["a"]);
  await h.q.add(["a"]);
  await h.q.drain();
  assert.deepEqual(seen, []);
  assert.equal((await h.q.status()).items.length, 1);
  h.tick(30_000);
  await h.q.drain();
  assert.deepEqual(seen, ["a"]);
});

test("concurrent drains share one run", async () => {
  let active = 0,
    max = 0;
  const h = harness(async () => {
    max = Math.max(max, ++active);
    await new Promise((r) => setTimeout(r, 1));
    active--;
  });
  await h.q.add(["a", "b"], { delay: 0 });
  await Promise.all([h.q.drain(), h.q.drain(), h.q.drain()]);
  assert.equal(max, 1);
});
