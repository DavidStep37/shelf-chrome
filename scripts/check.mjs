import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const root = fileURLToPath(new URL("../extension/", import.meta.url));
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "manifest.json"), "utf8"),
);
if (manifest.manifest_version !== 3) throw Error("Expected Manifest V3");
const refs = [
  manifest.background.service_worker,
  manifest.action.default_popup,
  manifest.options_page,
  manifest.chrome_url_overrides.newtab,
  ...Object.values(manifest.icons),
];
for (const name of refs)
  if (!fs.existsSync(path.join(root, name)))
    throw Error(`Missing manifest resource: ${name}`);
for (const name of fs.readdirSync(root).filter((n) => n.endsWith(".js"))) {
  const result = spawnSync(
    process.execPath,
    ["--check", path.join(root, name)],
    { stdio: "inherit" },
  );
  if (result.status !== 0) process.exit(1);
}
for (const name of fs.readdirSync(root).filter((n) => n.endsWith(".html"))) {
  const html = fs.readFileSync(path.join(root, name), "utf8");
  for (const match of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
    if (/^https?:/.test(match[1])) continue;
    if (!fs.existsSync(path.join(root, match[1])))
      throw Error(`Missing HTML resource: ${name} -> ${match[1]}`);
  }
}
// Every relative ES module import must resolve inside the extension.
for (const name of fs.readdirSync(root).filter((n) => n.endsWith(".js"))) {
  const src = fs.readFileSync(path.join(root, name), "utf8");
  for (const match of src.matchAll(/from\s+"(\.[^"]+)"/g))
    if (!fs.existsSync(path.join(root, match[1])))
      throw Error(`Missing import: ${name} -> ${match[1]}`);
}
console.log("Manifest, JavaScript syntax, imports and HTML resources checked.");
