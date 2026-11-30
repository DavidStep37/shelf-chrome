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
export function inferredTags(b) {
  const s = norm(`${b.title} ${b.url} ${b.path}`);
  return GROUPS.filter((g) => g.some((w) => s.includes(w))).flatMap((g) =>
    g.slice(0, 5),
  );
}
const STOP =
  /相关|适用的?|资源库?|浏览|有哪些|我想|想找|帮我|搜索|查找|一下|的|for|with/gi;
export function queryGroups(query) {
  const q = norm(query),
    groups = [];
  let rest = q;
  for (const g of GROUPS) {
    if (g.some((w) => q.includes(w))) {
      groups.push(g);
      for (const w of [...g].sort((a, b) => b.length - a.length))
        rest = rest.replaceAll(w, " ");
    }
  }
  const words = rest
    .replace(STOP, " ")
    .split(/[\s/,&]+/)
    .filter(Boolean);
  return [...groups, ...words.map((w) => [w])];
}
export function search(bookmarks, meta, query, folderId = "", expanded = []) {
  const groups = queryGroups(query);
  const q = norm(query);
  return bookmarks
    .filter((b) => !folderId || b.folderIds.includes(folderId))
    .map((b) => {
      const m = meta[b.id] || {};
      const direct = norm(`${b.title} ${host(b.url)} ${m.zhTitle || ""}`);
      const fields = norm(
        `${direct} ${b.path} ${(m.tags || []).join(" ")} ${m.summary || ""} ${inferredTags(b).join(" ")}`,
      );
      const hits = groups.map((g) => g.some((w) => fields.includes(w)));
      let score = groups.reduce(
        (s, g) =>
          s +
          (g.some((w) => direct.includes(w))
            ? 12
            : g.some((w) => fields.includes(w))
              ? 5
              : 0),
        0,
      );
      if (q && direct.includes(q)) score += 25;
      const extra = expanded.filter((w) => fields.includes(norm(w))).length;
      if (groups.length && !hits.some(Boolean) && !extra) return null;
      if (groups.length > 1 && !hits.every(Boolean)) return null;
      return {
        ...b,
        score: score + extra * 3,
        matched: hits.filter(Boolean).length,
      };
    })
    .filter(Boolean)
    .sort((a, b) =>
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
export function publicURL(url) {
  const u = new URL(url);
  u.username = "";
  u.password = "";
  u.search = "";
  u.hash = "";
  return u.href;
}
export function localSuggest(page, folders) {
  const s = norm(`${page.title} ${page.url} ${page.description || ""}`);
  let targets = [];
  if (/(^|[./-])(intranet|internal)([./-]|$)/.test(page.url))
    targets = ["work"];
  else if (/design\.md|style\//.test(s) && !/getdesign\.md/.test(s))
    targets = ["style specs"];
  else if (/skill|\/skills\//.test(s)) targets = ["skills"];
  else if (/icon|图标|lucide/.test(s)) targets = ["icon"];
  else if (/gradient|texture|shader|blur|mesh|渐变|纹理/.test(s))
    targets = ["effect"];
  else if (/animation|motion|animate|动效|动画/.test(s))
    targets = ["animation"];
  else if (/design system|designsystem/.test(s)) targets = ["designsystem"];
  else if (/font|typography|字体/.test(s)) targets = ["typography"];
  else if (/logo|标志/.test(s)) targets = ["logo"];
  else if (/component|react|shadcn|ui kit|组件/.test(s))
    targets = ["component"];
  else if (/illustration|sticker|插画/.test(s)) targets = ["illustration"];
  else if (/benchmark|evaluation|评测/.test(s)) targets = ["eval"];
  else if (/\/blog\/|\/writing\/|\/articles?\/|教程|how we|how to/.test(s))
    targets = ["readinglist"];
  else if (/portfolio|作品集|designer &/.test(s)) targets = ["portfolio"];
  else if (/gallery|archive|museum/.test(s)) targets = ["gallery"];
  else if (/newsletter|daily|周刊|日报/.test(s)) targets = ["news"];
  else targets = ["gadget", "reference"];
  return folders
    .filter((f) => targets.includes(norm(f.title)))
    .map((f) => ({
      ...f,
      reason: "依据标题、网址和目录规则匹配",
      confidence: 0.65,
    }))
    .slice(0, 3);
}
export function parseAI(text) {
  const raw = String(text)
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  const result = JSON.parse(raw);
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
