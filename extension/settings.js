import { DEFAULTS, flatten, clean } from "./core.js";
import { platform, isExtension } from "./platform.js";
import { readConfig, patchConfig } from "./store.js";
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
  const cfg = values();
  if (!cfg.endpoint && !cfg.aiEnabled) cfg.endpoint = DEFAULTS.endpoint;
  let url;
  try {
    url = new URL(cfg.endpoint);
  } catch {
    throw Error("请填写有效的 Base URL，例如 https://api.openai.com/v1");
  }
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
  await patchConfig(platform.area, cfg);
  document.documentElement.dataset.theme = cfg.theme;
  status(isExtension ? "已保存" : "预览设置已保存；API 在扩展中生效");
  return cfg;
}
// Background queue health: pending items, pause reason and recent failures.
function showQueue(queue, lastAIError) {
  const box = $("#queue-status");
  if (!box) return;
  const parts = [];
  const pending = queue?.items?.length || 0;
  const failed = Object.keys(queue?.failed || {}).length;
  if (pending) parts.push(`后台队列还有 ${pending} 条待整理`);
  if (queue?.pausedUntil > Date.now())
    parts.push(
      `已暂停至 ${new Date(queue.pausedUntil).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}，保存设置或测试连接可立即恢复`,
    );
  if (failed)
    parts.push(`${failed} 条多次失败后已跳过，点「整理中文标题」可重试`);
  if (lastAIError?.message)
    parts.push(
      `最近错误：${lastAIError.message}（${new Date(lastAIError.at).toLocaleString("zh-CN")}）`,
    );
  box.textContent = parts.join("。");
  box.hidden = !parts.length;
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
    const [tree, cfg, { lastAIError, queue }] = await Promise.all([
      platform.tree(),
      readConfig(platform.area),
      platform.area.get(["lastAIError", "queue"]),
    ]);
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
    showQueue(queue, lastAIError);
  } catch (e) {
    status(e.message, true);
  }
})();
