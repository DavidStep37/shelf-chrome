import {
  flatten,
  readingItems,
  search,
  host,
  safeURL,
  norm,
  clean,
} from "./core.js";
import { platform } from "./platform.js";
import { readState, applyChanges, setDone, patchConfig } from "./store.js";
import { icon } from "./icons.js";
import { setupDock } from "./search-motion.js";

const area = platform.area;
const RESULT_LIMIT = 100;
const PAINT_CACHE = "shelf-first-paint";
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
let state = null,
  showDone = false,
  expanded = [],
  version = 0,
  active = -1,
  timer,
  toastTimer,
  lastError = null,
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
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("#theme").replaceChildren(icon(theme === "dark" ? "sun" : "moon"));
}
const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  month: "short",
  day: "numeric",
});
function link(url, text) {
  const a = el("a", "item-link", text);
  a.href = safeURL(url);
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

// The reading list is rendered from a small serialisable view, which is also
// cached so the next new tab can paint it before storage and bookmarks load.
function readingView() {
  const folder = state.folders.find((f) => f.id === state.config.readingFolder);
  if (!folder) return { theme: state.config.theme, missing: true };
  const items = readingItems(state.bookmarks, folder.id, state.done, showDone);
  return {
    theme: state.config.theme,
    showDone,
    items: items.map((b) => {
      const m = state.meta[b.id] || {};
      return {
        id: b.id,
        title: b.title,
        url: b.url,
        dateAdded: b.dateAdded,
        zhTitle: m.zhTitle || "",
        summary: m.summary || "",
      };
    }),
  };
}
function paintReading(view) {
  const box = $("#reading-list");
  box.replaceChildren();
  $("#view-done").textContent = view.showDone ? "返回未读" : "已读";
  if (view.missing) {
    $("#reading-count").textContent = "";
    box.append(
      el(
        "p",
        "empty",
        "先在设置中选择 ReadingList 文件夹，之后新增书签会自动出现在这里。",
      ),
    );
    return;
  }
  $("#reading-count").textContent = String(view.items.length);
  if (!view.items.length) {
    box.append(
      el(
        "p",
        "empty",
        view.showDone
          ? "还没有已读内容。"
          : "清单读完了。下次遇到好文章，存进 ReadingList 就会出现在这里。",
      ),
    );
    return;
  }
  for (const b of view.items) {
    const row = el("article", "reading-row");
    row.dataset.bookmarkId = b.id;
    const content = el("div", "reading-content");
    content.append(link(b.url, b.zhTitle || b.title));
    if (b.zhTitle && b.zhTitle !== b.title)
      content.append(el("p", "original-title", b.title));
    if (b.summary) content.append(el("p", "summary", b.summary));
    const meta = el("div", "item-meta");
    meta.append(el("span", "domain", host(b.url)));
    const time = el("time", "", dateFormat.format(b.dateAdded || Date.now()));
    time.dateTime = new Date(b.dateAdded || Date.now()).toISOString();
    meta.append(time);
    if (!b.zhTitle) meta.append(el("span", "translation-note", "原始标题"));
    content.append(meta);
    const check = el("button", "check-button");
    check.dataset.id = b.id;
    check.append(icon(view.showDone ? "undo-2" : "check"));
    check.title = view.showDone ? "恢复为未读" : "标记已读（保留原书签）";
    check.setAttribute(
      "aria-label",
      `${view.showDone ? "恢复为未读" : "标记已读"}：${b.zhTitle || b.title}`,
    );
    row.append(content, check);
    box.append(row);
  }
}
function renderReading() {
  if (!state) return;
  const view = readingView();
  paintReading(view);
  if (!showDone)
    try {
      localStorage.setItem(PAINT_CACHE, JSON.stringify(view));
    } catch {}
}
async function toggleDone(id) {
  const old = state.done[id];
  const next = showDone ? undefined : Date.now();
  try {
    if (next) state.done[id] = next;
    else delete state.done[id];
    renderReading();
    await setDone(area, id, next);
    toast(showDone ? "已恢复为未读" : "已读，原书签已保留", () =>
      setDone(area, id, old).catch((e) => toast(e.message)),
    );
  } catch (e) {
    toast(e.message);
  }
}
$("#reading-list").addEventListener("click", (e) => {
  const button = e.target.closest(".check-button");
  if (button && state) toggleDone(button.dataset.id);
});

function setActive(i) {
  const rows = [...$("#results").querySelectorAll(".result-row")];
  rows[active]?.classList.remove("is-active");
  active = rows.length ? Math.max(0, Math.min(i, rows.length - 1)) : -1;
  const row = rows[active];
  const input = $("#search");
  if (!row) return input.removeAttribute("aria-activedescendant");
  row.classList.add("is-active");
  input.setAttribute("aria-activedescendant", row.id);
  row.scrollIntoView({ block: "nearest" });
}
function renderSearch() {
  const query = $("#search").value.trim(),
    filter = $("#folder-filter").value;
  const show = Boolean(state) && Boolean(query || filter) && !searchDismissed;
  dock.showResults(show);
  if (!show) return;
  const start = performance.now();
  const matches = search(state.bookmarks, state.meta, query, filter, expanded);
  $("#result-count").textContent = String(matches.length);
  const ms = Math.max(1, Math.round(performance.now() - start));
  $("#search-status").textContent =
    matches.length > RESULT_LIMIT
      ? `显示前 ${RESULT_LIMIT} 条 · ${ms} ms`
      : `${ms} ms`;
  const box = $("#results");
  box.replaceChildren();
  active = -1;
  $("#search").removeAttribute("aria-activedescendant");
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
  for (const [i, b] of matches.slice(0, RESULT_LIMIT).entries()) {
    const m = state.meta[b.id] || {},
      row = el("article", "result-row");
    row.id = `result-${i}`;
    row.setAttribute("role", "option");
    const body = el("div", "result-content");
    body.append(link(b.url, m.zhTitle || b.title));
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
  if (query) setActive(0);
}
function renderCategories() {
  const filter = $("#folder-filter"),
    old = filter.value;
  filter.replaceChildren(new Option("全部收藏", ""));
  for (const f of state.folders.filter((f) => f.depth >= 2))
    filter.add(new Option(clean(f.path), f.id));
  filter.value = old;
}
function renderEnrich() {
  const c = state.config;
  $("#enrich").title = !c.aiEnabled
    ? "配置 AI 后整理中文标题"
    : lastError
      ? `整理中文标题（上次出错：${lastError.message}）`
      : "整理中文标题";
}

async function loadTree() {
  Object.assign(state, flatten(await platform.tree()));
  renderCategories();
  renderReading();
  renderSearch();
}
async function load() {
  try {
    const [tree, data, extra] = await Promise.all([
      platform.tree(),
      readState(area),
      area.get("lastAIError"),
    ]);
    state = { ...flatten(tree), ...data };
    if (!state.config.readingFolder) {
      const f = state.folders.find((f) =>
        /reading\s*list|阅读清单/i.test(norm(f.title)),
      );
      if (f) state.config = await patchConfig(area, { readingFolder: f.id });
    }
    applyTheme(state.config.theme);
    renderCategories();
    renderReading();
    renderSearch();
    lastError = extra.lastAIError || null;
    renderEnrich();
  } catch (e) {
    $("#reading-list").replaceChildren(
      el("p", "empty", `读取失败：${e.message}`),
    );
  }
}
function onStorage(changes) {
  if (!state) return;
  const kinds = applyChanges(state, changes);
  if (kinds.has("config")) {
    applyTheme(state.config.theme);
    renderEnrich();
  }
  if (changes.lastAIError) {
    lastError = changes.lastAIError.newValue || null;
    renderEnrich();
  }
  if (kinds.has("meta") || kinds.has("done") || kinds.has("config"))
    renderReading();
  if (kinds.has("meta") || kinds.has("config")) renderSearch();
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
  if (!state) return;
  const theme = state.config.theme === "dark" ? "light" : "dark";
  state.config.theme = theme;
  applyTheme(theme);
  try {
    await patchConfig(area, { theme });
  } catch (e) {
    toast(e.message);
  }
};
$("#search").oninput = () => {
  searchDismissed = false;
  version++;
  expanded = [];
  renderSearch();
  clearTimeout(timer);
  if (
    state?.config.aiEnabled &&
    state.config.aiSearch &&
    $("#search").value.trim()
  )
    timer = setTimeout(expandQuery, 650);
  const url = new URL(location.href);
  if ($("#search").value) url.searchParams.set("q", $("#search").value);
  else url.searchParams.delete("q");
  history.replaceState(null, "", url);
};
// ↑/↓ move through results, Enter opens the highlighted one (like a click),
// Cmd/Ctrl+Enter opens it in a background tab.
$("#search").addEventListener("keydown", (e) => {
  if (e.isComposing || $("#search-section").hidden) return;
  const rows = $("#results").querySelectorAll(".result-row");
  if (!rows.length) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const step = e.key === "ArrowDown" ? 1 : -1;
    setActive(active < 0 ? 0 : (active + step + rows.length) % rows.length);
  } else if (e.key === "Enter") {
    const a = rows[Math.max(active, 0)].querySelector("a");
    if (!a) return;
    e.preventDefault();
    if ((e.metaKey || e.ctrlKey) && globalThis.chrome?.tabs)
      chrome.tabs.create({ url: a.href, active: false });
    else a.click();
  }
});
$("#results").addEventListener("pointermove", (e) => {
  const row = e.target.closest(".result-row");
  if (row) setActive(Number(row.id.slice(7)));
});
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
    const c = state?.config;
    if (!c?.aiEnabled || !c.apiKey || !c.model) {
      platform.settings();
      return;
    }
    const { queued } = await platform.message({ type: "queueReading" });
    toast(
      queued
        ? `已将 ${queued} 条加入后台队列，中文标题会陆续更新`
        : "阅读清单都已整理过",
    );
  } catch (e) {
    toast(e.message);
  }
};

$("#search").value = new URL(location.href).searchParams.get("q") || "";
try {
  const cached = JSON.parse(localStorage.getItem(PAINT_CACHE) || "null");
  if (cached) {
    applyTheme(cached.theme);
    paintReading(cached);
  }
} catch {}
let refresh;
platform.watch({
  onStorage,
  onBookmarks() {
    clearTimeout(refresh);
    refresh = setTimeout(() => state && loadTree(), 120);
  },
});
load();
