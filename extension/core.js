export const DEFAULTS = {
  readingFolder: "",
  endpoint: "https://api.openai.com/v1",
  model: "",
  apiKey: "",
  aiEnabled: false,
  aiSearch: false,
  theme: "dark",
  excludedHosts: "",
  rules:
    "按具体页面的主要使用目的分类，每个页面只有一个主要归属。\nStyle Specs 只收具体的 design.md 或已提取的品牌风格实例，聚合站放 Reference 根目录。\nSkills 是可安装调用的工具，放 Gadget/skills；讲解方法的文章放 ReadingList。\nF*cking Good Libraries 是综合技术方案索引，留在 Gadget。\n个人作品集放 Portfolio；系列专题展示放 Gallery；欣赏成品网站放 AwesomeDesign。\n图标、字体、素材、组件和实现文档优先放 Design 的专门子目录。\n完整基础规范与组件体系放 DesignSystem；局部组件和代码放 Component。\n渐变、纹理、模糊、Shader 等放 Effect；运动和动画实现放 Animation。\n主要交付运行中软件的平台放 Coding，编辑设计稿的平台放 Design，媒体生成放 Gen，通用助手放 Chat。\n公司内部工作入口放 Work；Agent 编排运行资源放 Harness，评测放 Eval。",
};
export const clean = (s) =>
  String(s || "")
    .replace(/[^\p{L}\p{N}\s&./-]/gu, "")
    .trim();
export const norm = (s) => clean(s).toLowerCase();
export const safeURL = (s) => {
  try {
    const u = new URL(s);
    return /^https?:$/.test(u.protocol) ? u.href : "";
  } catch {
    return "";
  }
};
export const host = (s) => {
  try {
    return new URL(s).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};
export function flatten(tree) {
  const bookmarks = [],
    folders = [];
  function walk(n, trail, ids) {
    if (n.url) {
      if (safeURL(n.url))
        bookmarks.push({
          id: n.id,
          title: n.title || host(n.url),
          url: n.url,
          dateAdded: n.dateAdded || 0,
          parentId: n.parentId || ids.at(-1),
          path: trail.join(" / "),
          folderIds: ids,
        });
    } else {
      const next =
        n.id === "0"
          ? trail
          : [
              ...trail,
              n.title ||
                { 1: "书签栏", 2: "其他书签", 3: "移动设备书签" }[n.id] ||
                "文件夹",
            ];
      const nextIds = n.id === "0" ? ids : [...ids, n.id];
      if (n.id !== "0")
        folders.push({
          id: n.id,
          title: n.title,
          path: next.join(" / "),
          depth: next.length,
        });
      (n.children || []).forEach((c) => walk(c, next, nextIds));
    }
  }
  tree.forEach((n) => walk(n, [], []));
  return { bookmarks, folders };
}
const GROUPS = [
  ["icon", "icons", "图标", "符号", "lucide", "iconsax", "图标库"],
  [
    "component",
    "components",
    "组件",
    "控件",
    "组件库",
    "ui kit",
    "react",
    "shadcn",
  ],
  ["agent", "agents", "智能体", "ai agent", "代理"],
  ["animation", "motion", "动效", "动画", "运动"],
  ["gradient", "gradients", "渐变", "mesh"],
  ["texture", "textures", "纹理", "材质"],
  ["typography", "font", "fonts", "字体", "排版", "字库"],
  ["design system", "designsystem", "设计系统", "规范"],
  ["skill", "skills", "技能"],
  ["portfolio", "作品集", "个人主页"],
  ["gallery", "画廊", "合集", "专题"],
  ["ai", "人工智能", "模型"],
  ["readinglist", "阅读", "文章", "教程", "方法论"],
  ["video", "视频", "录屏"],
  ["screenshot", "截图"],
  ["reference", "灵感", "参考"],
  ["logo", "标志", "品牌标识"],
];
// ASCII terms are matched on word boundaries so "ai" no longer hits "gmail"
// and "icon" no longer hits "silicon". CJK terms have no word boundaries and
// keep substring matching.
const ASCII = /^[a-z0-9 &./-]+$/;
const EDGE = "[a-z0-9]";
const patterns = new Map();
const escapeRE = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function pattern(term, mode, flags = "") {
  const key = `${mode}${flags}:${term}`;
  let re = patterns.get(key);
  if (!re) {
    const tail = mode === "prefix" ? "" : `(?:e?s)?(?!${EDGE})`;
    re = new RegExp(`(^|[^a-z0-9])${escapeRE(term)}${tail}`, flags);
    patterns.set(key, re);
  }
  return re;
}
// mode: "word" = whole word (plural allowed), "prefix" = starts a word.
export function hasTerm(text, term, mode = "prefix") {
  if (!term) return false;
  if (!ASCII.test(term)) return text.includes(term);
  return pattern(term, mode).test(text);
}
// Short synonyms ("ai", "ui") must be whole words; longer ones may prefix a
// word, so "icon" still finds "iconography" and "font" finds "fontshare".
const groupMode = (w) => (w.length <= 3 ? "word" : "prefix");
const groupHit = (text, g) => g.some((w) => hasTerm(text, w, groupMode(w)));
export function inferredTags(b) {
  const s = norm(`${b.title} ${b.url} ${b.path}`);
  return GROUPS.filter((g) => groupHit(s, g)).flatMap((g) => g.slice(0, 5));
}
const STOP_ZH =
  /相关|适用的?|资源库?|浏览|有哪些|我想|想找|帮我|搜索|查找|一下|的/g;
const STOP_EN = new Set(["for", "with", "the", "a", "an", "and", "of", "to"]);
export function queryGroups(query) {
  const q = norm(query),
    groups = [];
  let rest = q;
  for (const g of GROUPS) {
    // In the query every synonym must be a whole word, so stripping it never
    // leaves a fragment such as "em" + "l" behind.
    if (g.some((w) => hasTerm(q, w, "word"))) {
      groups.push(g);
      for (const w of [...g].sort((a, b) => b.length - a.length))
        rest = ASCII.test(w)
          ? rest.replace(pattern(w, "word", "g"), "$1 ")
          : rest.replaceAll(w, " ");
    }
  }
  const words = rest
    .replace(STOP_ZH, " ")
    .split(/[\s/,&]+/)
    .filter((w) => w && !STOP_EN.has(w));
  return [...groups, ...words.map((w) => [w])];
}
const NO_META = Object.freeze({});
const index = new WeakMap();
// Normalised search fields are cached per bookmark object and rebuilt only
// when that bookmark's metadata object changes.
function indexed(b, m) {
  let e = index.get(b);
  if (e?.m !== m) {
    const direct = norm(`${b.title} ${host(b.url)} ${m.zhTitle || ""}`);
    const fields = norm(
      `${direct} ${b.path} ${(m.tags || []).join(" ")} ${m.summary || ""} ${inferredTags(b).join(" ")}`,
    );
    e = { m, direct, fields };
    index.set(b, e);
  }
  return e;
}
const termHit = (text, g) =>
  g.length === 1 ? hasTerm(text, g[0], "prefix") : groupHit(text, g);
export function search(bookmarks, meta, query, folderId = "", expanded = []) {
  const groups = queryGroups(query);
  const q = norm(query);
  const extraTerms = expanded.map(norm).filter(Boolean);
  const results = [];
  for (const b of bookmarks) {
    if (folderId && !b.folderIds.includes(folderId)) continue;
    const { direct, fields } = indexed(b, meta[b.id] || NO_META);
    const hits = groups.map((g) => termHit(fields, g));
    const extra = extraTerms.filter((w) => hasTerm(fields, w)).length;
    if (groups.length && !hits.some(Boolean) && !extra) continue;
    if (groups.length > 1 && !hits.every(Boolean)) continue;
    let score = groups.reduce(
      (s, g, i) => s + (termHit(direct, g) ? 12 : hits[i] ? 5 : 0),
      0,
    );
    if (q && hasTerm(direct, q)) score += 25;
    results.push({
      ...b,
      score: score + extra * 3,
      matched: hits.filter(Boolean).length,
    });
  }
  return results.sort((a, b) =>
    q
      ? b.score - a.score || b.dateAdded - a.dateAdded
      : b.dateAdded - a.dateAdded,
  );
}
export function readingItems(bookmarks, folderId, done, showDone = false) {
  return bookmarks
    .filter(
      (b) => b.folderIds.includes(folderId) && Boolean(done[b.id]) === showDone,
    )
    .sort((a, b) => b.dateAdded - a.dateAdded);
}
export function excluded(url, config) {
  const h = host(url);
  if (
    !safeURL(url) ||
    !h ||
    !h.includes(".") ||
    /^(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) ||
    /\.(local|internal|test)$/.test(h)
  )
    return true;
  return config.excludedHosts
    .split(/[\s,]+/)
    .filter(Boolean)
    .some((x) => h === x || h.endsWith("." + x));
}
// Compare URLs ignoring the fragment, a trailing slash and host case.
export function sameURL(a, b) {
  const key = (s) => {
    try {
      const u = new URL(s);
      u.hash = "";
      if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, "");
      return u.href;
    } catch {
      return String(s);
    }
  };
  return key(a) === key(b);
}
export function publicURL(url) {
  const u = new URL(url);
  u.username = "";
  u.password = "";
  u.search = "";
  u.hash = "";
  return u.href;
}
// Built-in heuristics for the default design-resource taxonomy. They only
// fire when a folder with one of the listed names exists.
const RULES = [
  [/design\.md|style\//, ["style specs", "stylespecs"], /getdesign\.md/],
  [/skill|\/skills\//, ["skills", "skill"]],
  [/icon|图标|lucide/, ["icon", "icons", "图标"]],
  [/gradient|texture|shader|blur|mesh|渐变|纹理/, ["effect", "effects"]],
  [/animation|motion|animate|动效|动画/, ["animation", "motion", "动效"]],
  [/design system|designsystem/, ["designsystem", "design system"]],
  [/font|typography|字体/, ["typography", "font", "fonts", "字体"]],
  [/logo|标志/, ["logo", "logos"]],
  [/component|react|shadcn|ui kit|组件/, ["component", "components", "组件"]],
  [/illustration|sticker|插画/, ["illustration", "插画"]],
  [/benchmark|evaluation|评测/, ["eval", "evals", "评测"]],
  [
    /\/blog\/|\/writing\/|\/articles?\/|教程|how we|how to/,
    ["readinglist", "reading list", "阅读清单"],
  ],
  [/portfolio|作品集|designer &/, ["portfolio", "作品集"]],
  [/gallery|archive|museum/, ["gallery", "画廊"]],
  [/newsletter|daily|周刊|日报/, ["news", "newsletter"]],
];
export function localSuggest(page, folders, bookmarks = []) {
  const text = norm(`${page.title} ${page.url} ${page.description || ""}`);
  const candidates = new Map();
  const add = (f, score, reason) => {
    const c = candidates.get(f.id);
    if (!c) candidates.set(f.id, { ...f, score, reason, best: score });
    else {
      c.score += score;
      if (score > c.best) Object.assign(c, { reason, best: score });
    }
  };
  const usable = folders.filter((f) => f.depth >= 2);
  const byId = new Map(usable.map((f) => [f.id, f]));
  // 1. Where earlier bookmarks from the same site were filed.
  const h = host(page.url);
  if (h) {
    const counts = new Map();
    for (const b of bookmarks)
      if (host(b.url) === h && byId.has(b.parentId))
        counts.set(b.parentId, (counts.get(b.parentId) || 0) + 1);
    for (const [id, n] of counts)
      add(byId.get(id), 3 + Math.min(n, 5), `同一网站已有 ${n} 条收藏在这里`);
  }
  // 2. Built-in rules for the default taxonomy.
  if (/(^|[./-])(intranet|internal)([./-]|$)/.test(page.url))
    for (const f of usable)
      if (norm(f.title) === "work") add(f, 3, "内部站点放在工作目录");
  // First rule that matches the page and has a folder in this tree wins.
  for (const [re, names, unless] of RULES) {
    if (!re.test(text) || unless?.test(text)) continue;
    const hit = usable.filter((f) => names.includes(norm(f.title)));
    for (const f of hit) add(f, 2.5, "依据标题、网址和内置规则匹配");
    if (hit.length) break;
  }
  // 3. Your own folder names, including synonyms (图标 ↔ icon).
  const pageGroups = GROUPS.filter((g) => groupHit(text, g));
  for (const f of usable) {
    const title = norm(f.title);
    if (!title) continue;
    if (title.length >= 3 && hasTerm(text, title, "word"))
      add(f, 2, `页面提到目录名「${f.title}」`);
    else if (pageGroups.some((g) => groupHit(title, g)))
      add(f, 1.5, `页面与目录「${f.title}」主题相近`);
  }
  if (!candidates.size)
    for (const f of usable)
      if (["gadget", "reference"].includes(norm(f.title)))
        add(f, 0.5, "没有明确线索，放到通用目录");
  return [...candidates.values()]
    .sort((a, b) => b.score - a.score || b.depth - a.depth)
    .slice(0, 3)
    .map(({ score, best, ...f }) => ({
      ...f,
      confidence: Math.min(0.9, 0.4 + score / 12),
    }));
}
// Accepts fenced code blocks and stray prose around the JSON object.
export function parseAI(text) {
  const s = String(text);
  const a = s.indexOf("{"),
    b = s.lastIndexOf("}");
  if (a < 0 || b < a) throw Error("AI 返回格式不正确");
  let result;
  try {
    result = JSON.parse(s.slice(a, b + 1));
  } catch {
    throw Error("AI 返回的 JSON 无法解析");
  }
  if (!result || Array.isArray(result) || typeof result !== "object")
    throw Error("AI 返回格式不正确");
  return result;
}
export function validateMeta(data, folders) {
  const result = {
    zhTitle: String(data.zhTitle || "").slice(0, 150),
    summary: String(data.summary || "").slice(0, 350),
    tags: Array.isArray(data.tags)
      ? data.tags
          .filter((x) => typeof x === "string")
          .slice(0, 12)
          .map((x) => x.slice(0, 40))
      : [],
    updatedAt: Date.now(),
  };
  if (folders.some((f) => f.id === String(data.folderId)))
    result.folderId = String(data.folderId);
  result.reason = String(data.reason || "").slice(0, 240);
  result.confidence = Math.min(1, Math.max(0, Number(data.confidence) || 0));
  return result;
}
