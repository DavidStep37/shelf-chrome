// Runs the same pages inside the extension and as a plain web preview.
// `area` mirrors the chrome.storage.local promise API in both modes.
import { DEFAULTS } from "./core.js";
import { META } from "./store.js";

export const isExtension = Boolean(globalThis.chrome?.bookmarks?.getTree);

let demo;
const loadDemo = async () =>
  (demo ||= await (await fetch("./demo-data.json")).json());

const LS = "shelf-preview-v2";
const listeners = new Set();
const pick = (all, keys) => {
  if (keys == null) return { ...all };
  const list = typeof keys === "string" ? [keys] : keys;
  return Object.fromEntries(
    list.filter((k) => k in all).map((k) => [k, all[k]]),
  );
};

async function previewAll() {
  const d = await loadDemo();
  const seeded = {
    config: { ...DEFAULTS, readingFolder: d.readingFolder },
    ...Object.fromEntries(
      Object.entries(d.meta || {}).map(([id, m]) => [META + id, m]),
    ),
  };
  const all = { ...seeded, ...JSON.parse(localStorage.getItem(LS) || "{}") };
  // `null` marks a removed key (JSON cannot store undefined).
  for (const k of Object.keys(all)) if (all[k] === null) delete all[k];
  return all;
}

function previewWrite(fn) {
  const saved = JSON.parse(localStorage.getItem(LS) || "{}");
  const changes = fn(saved);
  localStorage.setItem(LS, JSON.stringify(saved));
  for (const l of listeners) l(changes, "local");
}

const previewArea = {
  async get(keys) {
    return pick(await previewAll(), keys);
  },
  async set(items) {
    await loadDemo();
    previewWrite((saved) => {
      Object.assign(saved, items);
      return Object.fromEntries(
        Object.entries(items).map(([k, newValue]) => [k, { newValue }]),
      );
    });
  },
  async remove(keys) {
    const list = typeof keys === "string" ? [keys] : keys;
    previewWrite((saved) => {
      // Seeded demo keys cannot be deleted from localStorage, so mask them.
      for (const k of list) saved[k] = null;
      return Object.fromEntries(list.map((k) => [k, { newValue: undefined }]));
    });
  },
};

export const platform = {
  area: isExtension ? chrome.storage.local : previewArea,
  async tree() {
    if (isExtension) return chrome.bookmarks.getTree();
    return (await loadDemo()).tree;
  },
  async message(msg) {
    if (!isExtension)
      throw Error("这是界面预览；AI 和真实书签操作需要安装扩展");
    const res = await chrome.runtime.sendMessage(msg);
    if (!res?.ok) throw Error(res?.error || "扩展后台未响应");
    return res.data;
  },
  settings() {
    if (isExtension) chrome.runtime.openOptionsPage();
    else location.href = "settings.html";
  },
  // onStorage(changes) receives chrome.storage.onChanged payloads;
  // onBookmarks() fires on any bookmark tree change.
  watch({ onStorage, onBookmarks }) {
    if (isExtension) {
      if (onStorage)
        chrome.storage.onChanged.addListener(
          (changes, name) => name === "local" && onStorage(changes),
        );
      if (onBookmarks)
        for (const evt of ["onCreated", "onChanged", "onRemoved", "onMoved"])
          chrome.bookmarks[evt].addListener(() => onBookmarks());
    } else if (onStorage) listeners.add((changes) => onStorage(changes));
  },
};
