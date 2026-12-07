// Test helper: an in-memory lock collection with a unique `key`, as services/locks.js
// expects. A conditional upsert that does not match an existing key throws
// E11000, like MongoDB. A tick between the check and the write lets two
// concurrent acquires both reach it.
function lockModel() {
  const rows = new Map();
  const matchesCond = (row, cond) => Object.entries(cond).every(([field, expected]) => {
    if (field === "$or") return expected.some((c) => matchesCond(row, c));
    if (expected && typeof expected === "object" && "$lt" in expected) return new Date(row[field]) < expected.$lt;
    return row[field] === expected;
  });
  return {
    rows,
    async get({ key }) { return { success: true, result: rows.has(key) ? [{ ...rows.get(key) }] : [] }; },
    async acquire(filter, data) {
      await new Promise((resolve) => setImmediate(resolve));
      const existing = rows.get(filter.key);
      if (existing && !matchesCond(existing, filter)) {
        const error = new Error("E11000 duplicate key");
        error.code = 11000;
        throw error;
      }
      const row = { ...(existing || {}), ...data };
      rows.set(filter.key, row);
      return { success: true, result: { ...row } };
    },
    async updateExisting(filter, data) {
      const row = rows.get(filter.key);
      if (!row || row.clientId !== filter.clientId) return { success: true, result: null };
      Object.assign(row, data);
      return { success: true, result: { ...row } };
    },
    async delete(filter) {
      const row = rows.get(filter.key);
      const hit = row && (filter.clientId === undefined || row.clientId === filter.clientId);
      if (hit) rows.delete(filter.key);
      return { success: true, result: { deletedCount: hit ? 1 : 0 } };
    },
  };
}

module.exports = { lockModel };
