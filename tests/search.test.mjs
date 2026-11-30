import { test } from "node:test";
import assert from "node:assert/strict";
import {
  flatten,
  search,
  queryGroups,
  inferredTags,
  localSuggest,
  parseAI,
  sameURL,
} from "../extension/core.js";

const bm = (id, title, url, parentId = "x", path = "Misc") => ({
  id,
  title,
  url,
  parentId,
  path,
  folderIds: [parentId],
  dateAdded: Number(id),
});

test("short English terms match whole words, not substrings", () => {
  assert.deepEqual(
    inferredTags(bm("1", "Gmail detail", "https://mail.google.com")),
    [],
  );
  assert.deepEqual(
    inferredTags(bm("1", "Silicon Valley news", "https://x.example/a")),
    [],
  );
  const items = [
    bm("1", "Gmail", "https://mail.google.com"),
    bm("2", "OpenAI", "https://openai.com"),
    bm("3", "AI tools directory", "https://tools.example"),
  ];
  assert.deepEqual(
    search(items, {}, "ai").map((b) => b.id),
    ["3"],
  );
});

test("longer terms still match word prefixes and plurals", () => {
  assert.ok(
    inferredTags(bm("1", "Iconography guide", "https://x.example")).includes(
      "icon",
    ),
  );
  const items = [bm("1", "Free fonts", "https://f.example")];
  assert.equal(search(items, {}, "font").length, 1);
  assert.equal(search(items, {}, "fo").length, 1, "typing prefix still hits");
});

test("query parsing does not shred ordinary words", () => {
  assert.deepEqual(queryGroups("email"), [["email"]]);
  assert.deepEqual(queryGroups("format"), [["format"]]);
  assert.deepEqual(queryGroups("tools for design"), [["tools"], ["design"]]);
  const g = queryGroups("AI Agent 适用的组件库");
  assert.ok(g.some((x) => x.includes("agent")));
  assert.ok(g.some((x) => x.includes("component")));
});

test("search index refreshes when metadata changes", () => {
  const items = [bm("1", "Some page", "https://p.example")];
  assert.equal(search(items, {}, "图标").length, 0);
  assert.equal(search(items, { 1: { tags: ["图标"] } }, "图标").length, 1);
  assert.equal(search(items, {}, "图标").length, 0);
});

test("AI-expanded terms only add whole-word prefix hits", () => {
  const items = [
    bm("1", "Gmail", "https://mail.google.com"),
    bm("2", "Agent kit", "https://kit.example"),
  ];
  assert.deepEqual(
    search(items, {}, "智能体", "", ["ai", "agent"]).map((b) => b.id),
    ["2"],
  );
});

test("local suggestions learn from where the same site was filed", () => {
  const { folders, bookmarks } = flatten([
    {
      id: "0",
      children: [
        {
          id: "1",
          title: "Bar",
          children: [
            {
              id: "10",
              title: "Recipes",
              children: [
                { id: "100", title: "Pasta", url: "https://food.example/a" },
                { id: "101", title: "Soup", url: "https://food.example/b" },
              ],
            },
            { id: "11", title: "Travel", children: [] },
            { id: "12", title: "Icons", children: [] },
          ],
        },
      ],
    },
  ]);
  const page = { title: "Curry", url: "https://food.example/c" };
  const [best] = localSuggest(page, folders, bookmarks);
  assert.equal(best.id, "10");
  assert.match(best.reason, /同一网站/);
  // Custom folder names work without any built-in rule.
  assert.equal(
    localSuggest(
      { title: "Travel tips for Japan", url: "https://t.example" },
      folders,
    )[0].id,
    "11",
  );
  // Synonyms map Chinese page text onto English folder names.
  assert.equal(
    localSuggest({ title: "免费图标", url: "https://i.example" }, folders)[0]
      .id,
    "12",
  );
});

test("AI output with prose around the JSON still parses", () => {
  assert.deepEqual(parseAI('Here you go:\n```json\n{"a":1}\n```\nDone.'), {
    a: 1,
  });
  assert.throws(() => parseAI("[1,2]"), /格式/);
  assert.throws(() => parseAI("{nope}"), /JSON/);
});

test("sameURL ignores fragment, trailing slash and host case", () => {
  assert.ok(sameURL("https://A.example/x/#top", "https://a.example/x"));
  assert.ok(sameURL("https://a.example/", "https://a.example"));
  assert.ok(!sameURL("https://a.example/x?p=1", "https://a.example/x?p=2"));
});
