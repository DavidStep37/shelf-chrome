import { DEFAULTS, flatten, clean } from "./core.js";
import { platform, isExtension } from "./platform.js";
const $ = (s) => document.querySelector(s),
  fields = Object.keys(DEFAULTS);
function status(message, error = false) {
  $("#status").textContent = message;
  $("#status").className = "message " + (error ? "error" : "success");
}
function values() {
  const c = {};
  for (const k of fields) {
    const input = $("#" + k);
    c[k] = input.type === "checkbox" ? input.checked : input.value.trim();
  }
  return c;
}
async function save() {
  const cfg = values(),
    url = new URL(cfg.endpoint);
  if (
    url.protocol !== "https:" &&
    !["localhost", "127.0.0.1"].includes(url.hostname)
  )
    throw Error("接口需使用 HTTPS，或本机 localhost 服务");
  cfg.endpoint = cfg.endpoint
    .replace(/\/+$/, "")
    .replace(/\/chat\/completions$/, "");
  if (cfg.aiEnabled && (!cfg.apiKey || !cfg.model))
    throw Error("请填写 API Key 和模型名称");
  if (isExtension && cfg.aiEnabled) {
    const granted = await chrome.permissions.request({
      origins: [url.origin + "/*"],
    });
    if (!granted) throw Error("没有获得 API 域名访问权限，设置尚未保存");
  }
  await platform.set({ config: cfg });
  document.documentElement.dataset.theme = cfg.theme;
  status(isExtension ? "已保存" : "预览设置已保存；API 在扩展中生效");
  return cfg;
}
$("#config-form").onsubmit = async (e) => {
  e.preventDefault();
  try {
    await save();
  } catch (err) {
    status(err.message, true);
  }
};
$("#test-api").onclick = async () => {
  const b = $("#test-api");
  b.disabled = true;
  status("连接中…");
  try {
    await save();
    await platform.message({ type: "test" });
    status("连接成功，可以开始整理阅读清单");
  } catch (e) {
    status(e.message, true);
  } finally {
    b.disabled = false;
  }
};
(async () => {
  try {
    const [tree, data] = await Promise.all([
      platform.tree(),
      platform.get(["config"]),
    ]);
    const cfg = { ...DEFAULTS, ...data.config };
    const select = $("#readingFolder");
    select.add(new Option("请选择阅读清单文件夹", ""));
    for (const f of flatten(tree).folders)
      select.add(new Option(clean(f.path), f.id));
    for (const k of fields) {
      const input = $("#" + k);
      if (input.type === "checkbox") input.checked = cfg[k];
      else input.value = cfg[k];
    }
    document.documentElement.dataset.theme = cfg.theme;
  } catch (e) {
    status(e.message, true);
  }
})();
