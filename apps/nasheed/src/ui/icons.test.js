// Owner, 2026-12-04: on the iPhone the typed symbols became emoji boxes. No
// button of the site may show one of them; each shows a drawn icon instead.
const fs = require("fs");
const path = require("path");

const SRC = path.join(__dirname, "..");
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return files(p);
  return /\.jsx$/.test(e.name) ? [p] : [];
});

test("no button shows a typed symbol that a phone may draw as an emoji", () => {
  const bad = /[⏮⏭⏸⏯▶◀▲▼✕✖⠿🔍🔎]/u;
  const found = [];
  for (const file of files(SRC)) {
    fs.readFileSync(file, "utf8").split("\n").forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line)) return;
      if (bad.test(line)) found.push(`${path.relative(SRC, file)}:${i + 1}`);
    });
  }
  expect(found).toEqual([]);
});
