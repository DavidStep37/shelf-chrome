import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../extension/", import.meta.url)),
  dist = fileURLToPath(new URL("../dist/", import.meta.url));
const table = Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
const files = [];
function walk(dir, relative = "") {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const name = relative + entry.name;
    if (entry.isDirectory()) {
      if (entry.name === "icons") walk(path.join(dir, entry.name), name + "/");
    } else if (
      !["demo-data.json", "preview-data.json", "icon.svg"].includes(name) &&
      !name.startsWith("dev-")
    )
      files.push({ name, data: fs.readFileSync(path.join(dir, entry.name)) });
  }
}
walk(root);
const local = [],
  central = [];
let offset = 0;
for (const { name, data } of files) {
  const filename = Buffer.from(name),
    crc = crc32(data),
    head = Buffer.alloc(30);
  head.writeUInt32LE(0x04034b50);
  head.writeUInt16LE(20, 4);
  head.writeUInt16LE(0x800, 6);
  head.writeUInt32LE(crc, 14);
  head.writeUInt32LE(data.length, 18);
  head.writeUInt32LE(data.length, 22);
  head.writeUInt16LE(filename.length, 26);
  local.push(head, filename, data);
  const record = Buffer.alloc(46);
  record.writeUInt32LE(0x02014b50);
  record.writeUInt16LE(20, 4);
  record.writeUInt16LE(20, 6);
  record.writeUInt16LE(0x800, 8);
  record.writeUInt32LE(crc, 16);
  record.writeUInt32LE(data.length, 20);
  record.writeUInt32LE(data.length, 24);
  record.writeUInt16LE(filename.length, 28);
  record.writeUInt32LE(offset, 42);
  central.push(record, filename);
  offset += head.length + filename.length + data.length;
}
const directory = Buffer.concat(central),
  end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(directory.length, 12);
end.writeUInt32LE(offset, 16);
fs.mkdirSync(dist, { recursive: true });
const version = JSON.parse(
  fs.readFileSync(path.join(root, "manifest.json")),
).version;
const output = path.join(dist, `shelf-chrome-v${version}.zip`);
fs.writeFileSync(output, Buffer.concat([...local, directory, end]));
console.log(`${output} (${files.length} files; no demo or personal data)`);
