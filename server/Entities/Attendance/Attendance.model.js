const { DB_NAME } = require("../../utils/dbName");
const api = require("../api");
const { ensureIndexes, collectionOf } = require("../../utils/ensureIndexes");

const AttendanceModelDef = {
  dbName: DB_NAME,

  collections: {
    active: "Attendances",
  },

  fields: {
    lesson: { type: "string", required: true },
    // A row is either a student's or a participating user's (owner,
    // 2026-11-09): exactly one of `student` / `user` is set.
    student: { type: "string", required: false },
    user: { type: "string", required: false },

    dateKey: { type: "number", required: true },
    status: { type: "string", required: true, default: "حاضر" },

    day: { type: "number", required: true },
    month: { type: "number", required: true },
    year: { type: "number", required: true },

    notes: { type: "string", required: false, default: "" },
    // true: created absent by the nightly job; false: saved by a person.
    auto: { type: "boolean", required: false },
    // The user who last saved this row (absent on nightly automatic rows).
    updatedBy: { type: "string", required: false },
    updatedByName: { type: "string", required: false },

    createdAt: {
      type: "date",
      required: false,
      default: () => new Date(),
    },
    updatedAt: {
      type: "date",
      required: false,
      default: () => new Date(),
    },
  },
};

AttendanceModelDef.get = async function (filter = {}) {
  return await api.read({
    dbName: this.dbName,
    collection: this.collections.active,
    filter,
  });
};

AttendanceModelDef.create = async function (data) {
  return await api.create({
    dbName: this.dbName,
    collection: this.collections.active,
    data,
  });
};

AttendanceModelDef.update = async function (filter, newData) {
  return await api.update({
    dbName: this.dbName,
    collection: this.collections.active,
    filter,
    newData,
  });
};

// Like update() but never creates a row: result is null when nothing matches.
AttendanceModelDef.updateExisting = async function (filter, newData) {
  return await api.updateExisting({
    dbName: this.dbName,
    collection: this.collections.active,
    filter,
    newData,
  });
};

// A student's rows up to toKey, newest first, at most `limit` (alert job).
AttendanceModelDef.latestOfStudent = async function (studentId, toKey, limit = 100) {
  const res = await api.readSorted({
    dbName: this.dbName,
    collection: this.collections.active,
    filter: { student: String(studentId), dateKey: { $lte: toKey } },
    sort: { dateKey: -1, updatedAt: -1 },
    limit,
  });
  return res.result;
};

AttendanceModelDef.delete = async function (filter) {
  return await api.delete({
    dbName: this.dbName,
    collection: this.collections.active,
    filter,
  });
};

// latestOfStudent (the absence-streak check) reads one student's rows by
// dateKey, newest first.
// Codex efficiency review, 2026-12-03: a lesson's rows by day (every sheet,
// save, available-dates read and export) and a day's rows (the alert and
// monthly jobs) no longer scan the whole history.
const ATTENDANCE_INDEXES = [
  { key: { student: 1, dateKey: -1 } },
  { key: { lesson: 1, dateKey: -1 } },
  { key: { dateKey: 1 } },
];
// The retired Mongoose schema made { lesson, student, dateKey } unique. Since
// 2026-11-09 a lesson's user participants get rows with no student, so that
// index would refuse the second one per lesson and day: drop it if present.
const isOldUnique = (index) => index.unique === true
  && JSON.stringify(index.key) === JSON.stringify({ lesson: 1, student: 1, dateKey: 1 });
async function ensureAttendanceIndexes(collection) {
  const target = collection || collectionOf({ dbName: AttendanceModelDef.dbName, collection: AttendanceModelDef.collections.active });
  // A new database has no collection yet (NamespaceNotFound): nothing to drop.
  const listed = await target.indexes().catch((err) => { if (err && err.code === 26) return []; throw err; });
  const old = (listed || []).filter(isOldUnique);
  for (const index of old) await target.dropIndex(index.name);
  await ensureIndexes(target, ATTENDANCE_INDEXES);
}

module.exports = { AttendanceModelDef, ATTENDANCE_INDEXES, ensureAttendanceIndexes };

// OLD CODE - DO NOT SUGGEST CHANGES
// const mongoose = require("mongoose");
//
// const schema = new mongoose.Schema(
//   {
//     lesson: { type: mongoose.Schema.Types.ObjectId, ref: "Lessons", required: true },
//     student: { type: mongoose.Schema.Types.ObjectId, ref: "Students", required: true },
//
//     dateKey: { type: Number, index: true }, // YYYYMMDD
//     status: { type: String, enum: ["حاضر", "غائب", "متأخر"], default: "حاضر", required: true },
//
//     day: { type: Number, required: true, min: 1, max: 31 },
//     month: { type: Number, required: true, min: 1, max: 12 },
//     year: { type: Number, required: true },
//
//     notes: { type: String, trim: true, default: "" },
//   },
//   { timestamps: true }
// );
//
// schema.index({ lesson: 1, student: 1, dateKey: 1 }, { unique: true });
// schema.index({ student: 1, dateKey: -1 });
// schema.index({ lesson: 1, dateKey: -1 });
//
// module.exports = mongoose.model("Attendances", schema);
