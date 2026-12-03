const { DB_NAME } = require("../../utils/dbName");
const api = require("../api");
const { ensureIndexes, collectionOf } = require("../../utils/ensureIndexes");

// ملاحظة عربية
const LessonModelDef = {
    dbName: DB_NAME,

    collections: {
        active: "Lessons",
    },

    fields: {
        name: { type: "string", required: true },

        date: {
        type: "object",
        required: true,
        default: {
            day: 1,
            startMin: 0,
            endMin: 60,
        },
        },

        // ملاحظة عربية
        teacher: { type: "string", required: false, default: null },
        helper: { type: "string", required: false, default: null },

        // ملاحظة عربية
        list_students: { type: "array", required: false, default: [] },

        // Users (staff) taking part, by user _id (owner, 2026-11-09; see
        // utils/lessonParticipants). Never the lesson's teacher or helper.
        list_users: { type: "array", required: false, default: [] },

        room: { type: "string", required: true },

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

// Build for getting lessons
/**
 *
 * ملاحظة عربية
 * @returns
 */
LessonModelDef.get = async function (filter = {}) {
  return await api.read({
    dbName: this.dbName,
    collection: this.collections.active,
    filter,
  });
};

// Build for creating a lesson
/**
 *
 * ملاحظة عربية
 * @returns
 */
LessonModelDef.create = async function (data) {
  return await api.create({
    dbName: this.dbName,
    collection: this.collections.active,
    data,
  });
};

// Build for updating a lesson
/**
 *
 * ملاحظة عربية
 * ملاحظة عربية
 * @returns
 */
LessonModelDef.update = async function (filter, newData) {
  return await api.update({
    dbName: this.dbName,
    collection: this.collections.active,
    filter,
    newData,
  });
};

// Like update() but never creates a lesson: result is null when nothing matches.
LessonModelDef.updateExisting = async function (filter, newData) {
  return await api.updateExisting({
    dbName: this.dbName,
    collection: this.collections.active,
    filter,
    newData,
  });
};

// Build for deleting a lesson
/**
 *
 * ملاحظة عربية
 * @returns
 */
LessonModelDef.delete = async function (filter) {
  return await api.delete({
    dbName: this.dbName,
    collection: this.collections.active,
    filter,
  });
};

// The programs a staff member teaches or helps in, read on every scoped
// request (Codex efficiency review, 2026-12-03).
const LESSON_INDEXES = [{ key: { teacher: 1 } }, { key: { helper: 1 } }];
const ensureLessonIndexes = (collection) => ensureIndexes(
    collection || collectionOf({ dbName: LessonModelDef.dbName, collection: LessonModelDef.collections.active }),
    LESSON_INDEXES,
);

module.exports = { LessonModelDef, LESSON_INDEXES, ensureLessonIndexes };
// OLD CODE - DO NOT SUGGEST THIS CODE
// const mongoose = require('mongoose');

// // Define the Meeting Schema
// const schema = new mongoose.Schema({
//     name: { type: String, required: true },
//     date: {
//         day: { type: Number, required: true, min: 1, max: 7 }, // 0=Sun..6=Sat
//         startMin: { type: Number, required: true, min: 0, max: 1439 }, // 0..1439
//         endMin: { type: Number, required: true, min: 1, max: 1440 }, // 0..1439
//     },
//     teacher: {
//         type: mongoose.Schema.Types.ObjectId, // teacher
//         ref: 'Users',
//     },
//     helper: {
//         type: mongoose.Schema.Types.ObjectId, // 
//         ref: 'Users', default: undefined,
//     },
//     list_students: [{
//         type: mongoose.Schema.Types.ObjectId, //students
//         ref: 'Students',
//     }],
//     room: {type: String, required: true},
// },{timeseries: true});

// // Create the Meeting model
// const Lesson = mongoose.model('Lessons', schema);

// module.exports = Lesson;
