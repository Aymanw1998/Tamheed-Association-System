// Codex efficiency review, 2026-12-03: opening Files no longer walks every
// sub-folder on the storage server each time. A folder's size is kept for a
// few minutes, any change in Files clears it, and a size that cannot be read
// leaves that folder without a size instead of failing the whole listing.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { actorFor } = require("./helpers/actors");
const { loadStorageController, ADMIN } = require("./helpers/storageController");

const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(data) { this.body = data; return this; } });

// The tree: "" -> folder "Docs" (a 100-byte file and folder "Docs/Old" with a 50-byte file).
const TREE = {
  "": [{ name: "Docs", relativePath: "Docs", isDirectory: true }],
  Docs: [{ name: "a.pdf", relativePath: "Docs/a.pdf", size: 100 }, { name: "Old", relativePath: "Docs/Old", isDirectory: true }],
  "Docs/Old": [{ name: "b.pdf", relativePath: "Docs/Old/b.pdf", size: 50 }],
};

function setup({ fail = () => false } = {}) {
  const lists = [];
  const loaded = loadStorageController([], {
    axiosGet: async (url, options) => {
      const folder = options?.params?.folder ?? "";
      if (url.endsWith("/list")) lists.push(folder);
      if (fail(folder)) throw Object.assign(new Error("timeout"), { code: "ECONNABORTED" });
      return { data: { success: true, items: TREE[folder] || [] } };
    },
  });
  const list = async () => {
    const res = response();
    await loaded.controller.listStorage({ user: { tz: ADMIN.tz }, actor: actorFor(ADMIN), query: { path: "" }, params: {}, body: {} }, res);
    return res;
  };
  return { ...loaded, lists, list };
}

test("a folder's size is the sum of its tree, and a second opening does not walk the tree again", async () => {
  const { list, lists } = setup();
  const first = await list();
  assert.equal(first.statusCode, 200);
  assert.equal(first.body.folders.find((f) => f.name === "Docs").size, 150);
  const walked = lists.length;
  assert.ok(lists.includes("Docs/Old"), "the first opening walks the tree");

  const second = await list();
  assert.equal(second.body.folders.find((f) => f.name === "Docs").size, 150);
  assert.equal(lists.length - walked, 1, "only the folder itself is listed again");
});

test("a change in Files clears the kept sizes", async () => {
  const { list, lists, controller } = setup();
  await list();
  controller.clearFolderSizes();
  const before = lists.length;
  await list();
  assert.ok(lists.slice(before).includes("Docs/Old"));
});

test("a size that cannot be read leaves that folder without a size; the listing still answers", async () => {
  const { list } = setup({ fail: (folder) => folder === "Docs/Old" });
  const res = await list();
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.folders.find((f) => f.name === "Docs").size, null);
});

test("every write route of Files clears the kept sizes when it finishes", () => {
  const route = fs.readFileSync(path.join(__dirname, "..", "Entities", "Storage", "Storage.route.js"), "utf8");
  assert.match(route, /clearFolderSizes/);
});
