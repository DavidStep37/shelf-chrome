// Storage layout shared by every extension context.
//
// Each bookmark's AI metadata and read state live under their own keys
// (`meta:<id>`, `done:<id>`), so writes from the new tab, the popup and the
// background worker never overwrite one another. Config is updated by patch,
// so a page holding a stale copy cannot clobber fields it did not change.
//
// `area` is anything with chrome.storage.local's promise API:
// get(keys | null), set(items), remove(keys).
import { DEFAULTS } from "./core.js";

export const META = "meta:";
export const DONE = "done:";

export function splitState(all) {
  // Legacy v0.1 objects are read as a fallback until migrate() has run.
  const meta = { ...all.meta },
    done = { ...all.done };
  for (const [k, v] of Object.entries(all)) {
    if (k.startsWith(META)) meta[k.slice(META.length)] = v;
    else if (k.startsWith(DONE)) done[k.slice(DONE.length)] = v;
  }
  return { config: { ...DEFAULTS, ...all.config }, meta, done };
}

export async function readState(area) {
  return splitState(await area.get(null));
}

export async function readConfig(area) {
  const { config } = await area.get("config");
  return { ...DEFAULTS, ...config };
}

export async function patchConfig(area, patch) {
  const { config } = await area.get("config");
  const next = { ...config, ...patch };
  await area.set({ config: next });
  return { ...DEFAULTS, ...next };
}

export async function getMeta(area, id) {
  const key = META + id;
  return (await area.get(key))[key];
}

export const setMeta = (area, id, meta) => area.set({ [META + id]: meta });

export const setDone = (area, id, at) =>
  at ? area.set({ [DONE + id]: at }) : area.remove(DONE + id);

// Applies a chrome.storage.onChanged payload to an in-memory state object and
// reports which parts changed, so pages can re-render without a full reload.
export function applyChanges(state, changes) {
  const kinds = new Set();
  for (const [k, { newValue }] of Object.entries(changes)) {
    let bag, id;
    if (k.startsWith(META)) [bag, id] = [state.meta, k.slice(META.length)];
    else if (k.startsWith(DONE)) [bag, id] = [state.done, k.slice(DONE.length)];
    if (bag) {
      if (newValue === undefined) delete bag[id];
      else bag[id] = newValue;
      kinds.add(bag === state.meta ? "meta" : "done");
    } else if (k === "config") {
      state.config = { ...DEFAULTS, ...newValue };
      kinds.add("config");
    } else kinds.add("other");
  }
  return kinds;
}

// One-time upgrade from the v0.1 layout, where `meta` and `done` were single
// objects keyed by bookmark ID.
export async function migrate(area) {
  const { meta, done } = await area.get(["meta", "done"]);
  if (!meta && !done) return false;
  const items = {};
  for (const [id, v] of Object.entries(meta || {})) items[META + id] = v;
  for (const [id, v] of Object.entries(done || {})) items[DONE + id] = v;
  await area.set(items);
  await area.remove(["meta", "done", "pending"]);
  return true;
}

// Drops metadata and read state for bookmarks that no longer exist.
export async function prune(area, liveIds) {
  const live = new Set(liveIds);
  const stale = Object.keys(await area.get(null)).filter((k) => {
    const id = k.startsWith(META)
      ? k.slice(META.length)
      : k.startsWith(DONE)
        ? k.slice(DONE.length)
        : null;
    return id !== null && !live.has(id);
  });
  if (stale.length) await area.remove(stale);
  return stale.length;
}

export function forgetKeys(ids) {
  return ids.flatMap((id) => [META + id, DONE + id]);
}
