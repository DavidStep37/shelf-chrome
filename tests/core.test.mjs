import { test } from "node:test";
import assert from "node:assert/strict";
import {
  flatten,
  search,
  readingItems,
  localSuggest,
  parseAI,
  validateMeta,
  excluded,
  DEFAULTS,
} from "../extension/core.js";
const tree = [
  {
    id: "0",
    children: [
      {
        id: "1",
        title: "书签栏",
        children: [
          {
            id: "10",
            title: "Design",
            children: [
              {
                id: "11",
                title: "Icon",
                children: [
                  {
                    id: "101",
                    title: "Lucide icons",
                    url: "https://lucide.dev/icons",
                    dateAdded: 100,
                  },
                ],
              },
              {
                id: "12",
                title: "Component",
                children: [
                  {
                    id: "102",
                    title: "Components for AI agents",
                    url: "https://components.example/",
                    dateAdded: 300,
                  },
                ],
              },
            ],
          },
          {
            id: "20",
            title: "ReadingList",
            children: [
              {
                id: "103",
                title: "Article",
                url: "https://reading.example/",
                dateAdded: 200,
              },
              {
                id: "21",
                title: "Learning",
                children: [
                  {
                    id: "104",
                    title: "New Article",
                    url: "https://reading.example/new",
                    dateAdded: 400,
                  },
                ],
              },
            ],
          },
          {
            id: "30",
            title: "Gadget",
            children: [{ id: "31", title: "skills", children: [] }],
          },
        ],
      },
    ],
  },
];
const { bookmarks, folders } = flatten(tree);
test("flatten retains paths, dates and ancestor IDs", () => {
  assert.equal(bookmarks.length, 4);
  assert.equal(bookmarks[0].path, "书签栏 / Design / Icon");
  assert.deepEqual(bookmarks.at(-1).folderIds, ["1", "20", "21"]);
});
test("Chinese icon search and agent component ranking", () => {
  assert.equal(search(bookmarks, {}, "图标")[0].id, "101");
  assert.equal(search(bookmarks, {}, "AI Agent 适用的组件库")[0].id, "102");
  assert.equal(search(bookmarks, {}, "notexisting").length, 0);
  assert.equal(search(bookmarks, {}, "", "11").length, 1);
});
test("reading queue includes descendants, newest first, done state reversible", () => {
  assert.deepEqual(
    readingItems(bookmarks, "20", {}).map((x) => x.id),
    ["104", "103"],
  );
  assert.deepEqual(
    readingItems(bookmarks, "20", { 104: 500 }).map((x) => x.id),
    ["103"],
  );
  assert.deepEqual(
    readingItems(bookmarks, "20", { 104: 500 }, true).map((x) => x.id),
    ["104"],
  );
});
test("classification chooses a real leaf", () => {
  assert.equal(
    localSuggest(
      { title: "Lucide icon library", url: "https://lucide.dev" },
      folders,
    )[0].id,
    "11",
  );
  assert.equal(
    localSuggest(
      { title: "design skill", url: "https://skills.example" },
      folders,
    )[0].id,
    "31",
  );
});
test("untrusted AI output cannot invent a folder or inject structure", () => {
  const x = validateMeta(
    parseAI(
      '```json\n{"zhTitle":"<script>x</script>","folderId":"999","confidence":8,"tags":[1,"icon"]}\n```',
    ),
    folders,
  );
  assert.equal(x.folderId, undefined);
  assert.equal(x.confidence, 1);
  assert.deepEqual(x.tags, ["icon"]);
  assert.throws(() => parseAI("not json"));
});
test("internal and configured sites stay local", () => {
  for (const u of [
    "http://localhost/a",
    "https://10.0.0.1",
    "https://test.blocked.example/a",
    "https://private.internal/",
  ])
    assert.equal(
      excluded(u, { ...DEFAULTS, excludedHosts: "blocked.example" }),
      true,
    );
  assert.equal(excluded("https://lucide.dev", DEFAULTS), false);
});
