import {
  DEFAULTS,
  flatten,
  localSuggest,
  safeURL,
  sameURL,
  clean,
  host,
} from "./core.js";
import { platform, isExtension } from "./platform.js";
import { readConfig, setMeta } from "./store.js";
const $ = (s) => document.querySelector(s);
let page,
  folders = [],
  existing,
  aiResult,
  config = DEFAULTS;
const status = (msg, error = false) => {
  $("#status").textContent = msg;
  $("#status").className = "message " + (error ? "error" : "success");
};
$("#settings").onclick = () => platform.settings();
async function suggestAI() {
  if (!page) return;
  const b = $("#ai");
  b.disabled = true;
  const key = page.url;
  try {
    status("正在判断，原有本地建议仍可使用…");
    const result = await platform.message({
      type: "analyze",
      page: { ...page, id: existing?.id },
    });
    if (page.url !== key) return;
    aiResult = result;
    const f = folders.find((x) => x.id === result.folderId);
    if (f) {
      $("#target-folder").value = f.id;
      $("#suggested-folder").textContent = clean(f.path);
      $("#reason").textContent = result.reason || "按你的分类规则建议";
    }
    status("AI 建议已就绪，请确认目录后收藏");
  } catch (e) {
    status(e.message, true);
  } finally {
    b.disabled = false;
  }
}
$("#ai").onclick = suggestAI;
$("#target-folder").onchange = () => {
  const f = folders.find((x) => x.id === $("#target-folder").value);
  if (f) {
    $("#suggested-folder").textContent = clean(f.path);
    $("#reason").textContent = "已手动选择目录";
  }
};
$("#save").onclick = async () => {
  if (!isExtension || !page) return;
  const b = $("#save");
  b.disabled = true;
  $("#ai").disabled = true;
  try {
    const folder = $("#target-folder").value;
    if (!folders.some((f) => f.id === folder)) throw Error("请选择有效文件夹");
    let saved;
    if (existing)
      saved = await chrome.bookmarks.move(existing.id, { parentId: folder });
    else
      saved = await chrome.bookmarks.create({
        parentId: folder,
        title: page.title,
        url: page.url,
      });
    if (aiResult)
      await setMeta(platform.area, saved.id, {
        ...aiResult,
        url: saved.url || page.url,
        originalTitle: saved.title || page.title,
      });
    existing = saved;
    status("已保存到 " + clean(folders.find((f) => f.id === folder).path));
    b.textContent = "已收藏";
  } catch (e) {
    status(e.message, true);
    b.disabled = false;
    $("#ai").disabled = false;
  }
};
(async () => {
  try {
    const [tree, cfg] = await Promise.all([
      platform.tree(),
      readConfig(platform.area),
    ]);
    const flat = flatten(tree);
    folders = flat.folders;
    config = cfg;
    document.documentElement.dataset.theme = config.theme;
    if (isExtension) {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (!safeURL(tab?.url)) throw Error("当前页面无法收藏，请在普通网页使用");
      page = { title: tab.title || host(tab.url), url: tab.url };
      try {
        const [capture] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => ({
            description:
              document.querySelector('meta[name="description"]')?.content || "",
            excerpt: (
              document.querySelector("article,main")?.innerText || ""
            ).slice(0, 2400),
          }),
        });
        Object.assign(page, capture?.result);
      } catch {}
      existing = flat.bookmarks.find((b) => sameURL(b.url, page.url));
    } else
      page = {
        title: "React Micro-Interaction Components — interior.dev",
        url: "https://www.interior.dev/docs",
      };
    $("#page-title").textContent = page.title;
    $("#page-url").textContent = host(page.url);
    const select = $("#target-folder");
    for (const f of folders) select.add(new Option(clean(f.path), f.id));
    const best = localSuggest(page, folders, flat.bookmarks)[0];
    if (existing) select.value = existing.parentId;
    else if (best) select.value = best.id;
    $("#suggested-folder").textContent = clean(
      folders.find((f) => f.id === select.value)?.path || "请选择目录",
    );
    $("#reason").textContent = existing
      ? "已经收藏，可确认后移动到新的目录。"
      : best?.reason || "暂未找到明确分类，请手动选择。";
    $("#save").disabled = !isExtension;
    $("#save").textContent = existing ? "移动到这里" : "收藏到这里";
    $("#ai").disabled = false;
    if (!isExtension) status("预览模式，安装后可收藏当前网页");
    else if (config.aiEnabled) suggestAI();
  } catch (e) {
    $("#page-title").textContent = "暂时无法读取这个页面";
    status(e.message, true);
  }
})();
