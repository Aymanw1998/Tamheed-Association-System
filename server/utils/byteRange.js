// One "bytes=" range against a file's size (RFC 9110). null: send the whole
// file (no header, another unit, several ranges, or nonsense);
// "unsatisfiable": answer 416. Used for the nasheed recordings, which an
// iPhone plays only with ranges (owner, 2026-12-03).
function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header || "").trim());
  if (!match || (match[1] === "" && match[2] === "")) return null;
  let start;
  let end;
  if (match[1] === "") {
    const suffix = Number(match[2]);
    if (suffix === 0) return "unsatisfiable";
    start = Math.max(size - suffix, 0);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  if (start >= size || start > end) return "unsatisfiable";
  return { start, end };
}

module.exports = { parseRange };
