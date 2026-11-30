import {
  DEFAULTS,
  flatten,
  readingItems,
  search,
  host,
  safeURL,
  norm,
  clean,
} from "./core.js";
import { platform, isExtension } from "./platform.js";
import { icon } from "./icons.js";
import { setupDock } from "./search-motion.js";
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
let state = {
    bookmarks: [],
    folders: [],
    meta: {},
    done: {},
    config: DEFAULTS,
  },
  showDone = false,
  expanded = [],
  version = 0,
  timer,
  toastTimer,
  searchDismissed = false;
const dock = setupDock({
  onDismiss: () => {
    searchDismissed = true;
    renderSearch();
  },
  onFocus: () => {
    searchDismissed = false;
    renderSearch();
  },
});
function toast(message, undo) {
  const box = $("#toast");
  box.querySelector("span").textContent = message;
  const b = box.querySelector("button");
  b.hidden = !undo;
  b.onclick = () => {
    undo();
    box.hidden = true;
  };
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.hidden = true), 6500);
}
function applyTheme() {
  document.documentElement.dataset.theme = state.config.theme;
  $("#theme").replaceChildren(
    icon(state.config.theme === "dark" ? "sun" : "moon"),
  );
}
function displayDate(t) {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "short",
    day: "numeric",
  }).format(t || Date.now());
}
function link(b, text) {
  const a = el("a", "item-link", text);
  a.href = safeURL(b.url);
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}
function renderReading() {
  const box = $("#reading-list");
  box.replaceChildren();
  const folder = state.folders.find((f) => f.id === state.config.readingFolder);
  if (!folder) {
    box.append(
      el(
        "p",
        "empty",
        "先在设置中选择 ReadingList 文件夹，之后新增书签会自动出现在这里。",
      ),
    );
    return;
  }
  const items = readingItems(state.bookmarks, folder.id, state.done, showDone);
  $("#reading-count").textContent = String(items.length);
  $("#view-done").textContent = showDone ? "返回未读" : "已读";
  if (!items.length) {
    box.append(
      el(
        "p",
        "empty",
        showDone
          ? "还没有已读内容。"
          : "清单读完了。下次遇到好文章，存进 ReadingList 就会出现在这里。",
      ),
    );
    return;
  }
  for (const [i, b] of items.entries()) {
    const m = state.meta[b.id] || {},
      row = el("article", "reading-row");
    row.dataset.bookmarkId = b.id;
    const content = el("div", "reading-content");
    content.append(link(b, m.zhTitle || b.title));
    if (m.zhTitle && m.zhTitle !== b.title)
      content.append(el("p", "original-title", b.title));
    if (m.summary) content.append(el("p", "summary", m.summary));
    const meta = el("div", "item-meta");
    meta.append(el("span", "domain", host(b.url)));
    const time = el("time", "", displayDate(b.dateAdded));
    time.dateTime = new Date(b.dateAdded || Date.now()).toISOString();
    meta.append(time);
    if (!m.zhTitle) meta.append(el("span", "translation-note", "原始标题"));
    content.append(meta);
    const check = el("button", "check-button");
    check.append(icon(showDone ? "undo-2" : "check"));
    check.title = showDone ? "恢复为未读" : "标记已读（保留原书签）";
    check.setAttribute(
      "aria-label",
      `${showDone ? "恢复为未读" : "标记已读"}：${m.zhTitle || b.title}`,
    );
    check.onclick = async () => {
      try {
        const latest = await platform.get(["done"]);
        const old = { ...latest.done };
        const done = { ...old };
        if (showDone) delete done[b.id];
        else done[b.id] = Date.now();
        state.done = done;
        await platform.set({ done });
        renderReading();
        toast(showDone ? "已恢复为未读" : "已读，原书签已保留", async () => {
          const data = await platform.get(["done"]);
          const next = { ...data.done };
          if (old[b.id]) next[b.id] = old[b.id];
          else delete next[b.id];
          await platform.set({ done: next });
        });
      } catch (e) {
        toast(e.message);
      }
    };
    row.append(content, check);
    box.append(row);
  }
}
function renderSearch() {
  const query = $("#search").value.trim(),
    filter = $("#folder-filter").value;
  const active = Boolean(query || filter) && !searchDismissed;
  dock.showResults(active);
  if (!active) return;
  const start = performance.now();
  const matches = search(state.bookmarks, state.meta, query, filter, expanded);
  $("#result-count").textContent = String(matches.length);
  $("#search-status").textContent =
    `${Math.max(1, Math.round(performance.now() - start))} ms`;
  const box = $("#results");
  box.replaceChildren();
  if (!matches.length) {
    box.append(
      el(
        "p",
        "empty",
        "收藏里还没找到。试试更短的关键词，或用 AI 扩展查询词。",
      ),
    );
    return;
  }
  for (const b of matches.slice(0, 100)) {
    const m = state.meta[b.id] || {},
      row = el("article", "result-row");
    const body = el("div", "result-content");
    body.append(link(b, m.zhTitle || b.title));
    if (m.summary) body.append(el("p", "summary", m.summary));
    const meta = el("div", "item-meta");
    meta.append(
      el("span", "", host(b.url)),
      el("span", "folder-path", clean(b.path)),
    );
    body.append(meta);
    const arrow = icon("arrow-up-right");
    arrow.classList.add("external-icon");
    row.append(body, arrow);
    box.append(row);
  }
}
function renderCategories() {
  const filter = $("#folder-filter"),
    old = filter.value;
  filter.replaceChildren(new Option("全部收藏", ""));
  for (const f of state.folders.filter((f) => f.depth >= 2))
    filter.add(new Option(clean(f.path), f.id));
  filter.value = old;
}
async function load() {
  try {
    const [tree, data] = await Promise.all([
      platform.tree(),
      platform.get(["config", "meta", "done"]),
    ]);
    state = {
      ...flatten(tree),
      ...data,
      config: { ...DEFAULTS, ...data.config },
      meta: data.meta || {},
      done: data.done || {},
    };
    if (!state.config.readingFolder) {
      const f = state.folders.find((f) =>
        /reading\s*list|阅读清单/i.test(norm(f.title)),
      );
      if (f) {
        state.config.readingFolder = f.id;
        await platform.set({ config: state.config });
      }
    }
    applyTheme();
    renderCategories();
    renderReading();
    renderSearch();
    $("#enrich").title = state.config.aiEnabled
      ? "整理中文标题"
      : "配置 AI 后整理中文标题";
  } catch (e) {
    $("#reading-list").replaceChildren(
      el("p", "empty", `读取失败：${e.message}`),
    );
  }
}
async function expandQuery() {
  const q = $("#search").value.trim();
  if (!q) return;
  const v = version;
  const button = $("#understand");
  button.disabled = true;
  button.textContent = "理解中…";
  try {
    const data = await platform.message({ type: "expand", query: q });
    if (v === version) {
      expanded = data.terms;
      renderSearch();
      $("#search-status").textContent = "已补充中英文相关词";
    }
  } catch (e) {
    toast(e.message);
  } finally {
    button.disabled = false;
    button.textContent = "AI 扩展查询";
  }
}

$("#settings").onclick = () => platform.settings();
$("#theme").onclick = async () => {
  state.config.theme = state.config.theme === "dark" ? "light" : "dark";
  applyTheme();
  await platform.set({ config: state.config });
};
$("#search").oninput = () => {
  searchDismissed = false;
  version++;
  expanded = [];
  renderSearch();
  clearTimeout(timer);
  if (
    state.config.aiEnabled &&
    state.config.aiSearch &&
    $("#search").value.trim()
  )
    timer = setTimeout(expandQuery, 650);
  const url = new URL(location.href);
  if ($("#search").value) url.searchParams.set("q", $("#search").value);
  else url.searchParams.delete("q");
  history.replaceState(null, "", url);
};
$("#understand").onclick = expandQuery;
$("#folder-filter").onchange = () => {
  searchDismissed = false;
  renderSearch();
};
$("#clear-search").onclick = () => {
  $("#search").value = "";
  $("#folder-filter").value = "";
  expanded = [];
  version++;
  renderSearch();
  history.replaceState(null, "", location.pathname);
};
document.querySelectorAll("[data-query]").forEach(
  (b) =>
    (b.onclick = () => {
      $("#search").value = b.dataset.query;
      $("#search").dispatchEvent(new Event("input"));
      $("#search").focus();
    }),
);
$("#view-done").onclick = () => {
  showDone = !showDone;
  renderReading();
};
$("#enrich").onclick = async () => {
  try {
    if (
      !state.config.aiEnabled ||
      !state.config.apiKey ||
      !state.config.model
    ) {
      platform.settings();
      return;
    }
    await platform.message({ type: "queueReading" });
    toast("已加入后台队列，中文标题会陆续更新");
  } catch (e) {
    toast(e.message);
  }
};
$("#search").value = new URL(location.href).searchParams.get("q") || "";
let refresh;
platform.watch(() => {
  clearTimeout(refresh);
  refresh = setTimeout(load, 120);
});
load();
