import { DEFAULTS } from "./core.js";
export const isExtension = Boolean(globalThis.chrome?.bookmarks?.getTree);
const memory = {};
let preview;
export const platform = {
  async tree() {
    if (isExtension) return chrome.bookmarks.getTree();
    preview ||= await (await fetch("./demo-data.json")).json();
    return preview.tree;
  },
  async get(keys) {
    if (isExtension) return chrome.storage.local.get(keys);
    preview ||= await (await fetch("./demo-data.json")).json();
    let all = {
      config: { ...DEFAULTS, readingFolder: preview.readingFolder },
      meta: preview.meta || {},
      done: {},
      ...JSON.parse(localStorage.getItem("shelf-preview") || "{}"),
      ...memory,
    };
    return Object.fromEntries(keys.map((k) => [k, all[k]]));
  },
  async set(obj) {
    if (isExtension) return chrome.storage.local.set(obj);
    Object.assign(memory, obj);
    let old = JSON.parse(localStorage.getItem("shelf-preview") || "{}");
    localStorage.setItem("shelf-preview", JSON.stringify({ ...old, ...obj }));
    window.dispatchEvent(new Event("shelf-change"));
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
  watch(fn) {
    if (isExtension) {
      chrome.storage.onChanged.addListener(fn);
      for (const evt of ["onCreated", "onChanged", "onRemoved", "onMoved"])
        chrome.bookmarks[evt].addListener(fn);
    } else window.addEventListener("shelf-change", fn);
  },
};
