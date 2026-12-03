// The periodic alert check (every 15 minutes, 07:00-21:00 Jerusalem): lessons
// that ended today without attendance, three absences in a row, and a teacher
// with a lesson today but no report by 20:00. A JobRuns lock keeps two server
// processes from running the same slot.
const assert = require("node:assert/strict");
const test = require("node:test");

const { runAlertJob, jerusalemClock } = require("../services/alertJob");
const { createAlertEngine } = require("../services/alertEngine");

const SYSTEM_TZ = "SYS-JOB";
const ADMIN = "ادارة";
const GUIDE = "مرشد";
const HELPER = "مساعد";
const ABSENT = "غائب";
const PRESENT = "حاضر";

const SYS = { _id: "s".repeat(24), tz: SYSTEM_TZ };
const ADMIN_U = { _id: "a".repeat(24), tz: "t-admin", firstname: "Ad", lastname: "Min", role: ADMIN, roles: [ADMIN] };
const TEACHER = { _id: "g".repeat(24), tz: "t-guide", firstname: "Gu", lastname: "Ide", role: GUIDE, roles: [GUIDE] };
const OTHER_GUIDE = { _id: "f".repeat(24), tz: "t-guide-2", firstname: "Ot", lastname: "Her", role: GUIDE, roles: [GUIDE] };
const HELPER_U = { _id: "h".repeat(24), tz: "t-helper", firstname: "He", lastname: "Lper", role: HELPER, roles: [HELPER] };
const USERS = [SYS, ADMIN_U, TEACHER, OTHER_GUIDE, HELPER_U];

// 2026-10-20 is a Tuesday (day 3, Sunday = 1). Jerusalem is UTC+3 that day.
const at = (hhmm) => new Date(`2026-10-20T${hhmm}:00+03:00`);
const TODAY = 20261020;

const STUDENT = { _id: "1".repeat(24), tz: "stu-1", firstname: "Kid", lastname: "One", main_teacher: TEACHER._id };
const lesson = (extra = {}) => ({
  _id: "2".repeat(24), name: "Math", date: { day: 3, startMin: 600, endMin: 660 },
  teacher: TEACHER._id, helper: HELPER_U._id, list_students: [STUDENT._id], ...extra,
});

function alertStore() {
  const docs = [];
  return {
    docs,
    async insertOnce(doc) {
      if (docs.some((d) => d.recipientTz === doc.recipientTz && d.dedupKey === doc.dedupKey)) return { created: false };
      docs.push({ _id: String(docs.length + 1), ...doc });
      return { created: true };
    },
  };
}

function fakeDeps({ push = null, lessons = [lesson()], attendance = [], sportLessons = [], sportAttendance = [], reports = [], users = USERS, store = alertStore(), locks = new Set() } = {}) {
  const engine = createAlertEngine({
    listActiveUsers: async () => users.map((u) => ({ ...u })),
    findStudentById: async (id) => (id === STUDENT._id ? { ...STUDENT } : null),
    lessonsWithStudent: async (id) => lessons.filter((l) => (l.list_students || []).includes(id)),
    store,
    push,
    log() {},
    systemTz: SYSTEM_TZ,
  });
  const deps = {
    store, locks, lockCalls: 0,
    engine,
    listActiveUsers: async () => users.map((u) => ({ ...u })),
    listLessons: async () => lessons.map((l) => ({ ...l })),
    attendanceForDay: async (dateKey) => attendance.filter((r) => r.dateKey === dateKey),
    recentAbsences: async (fromKey, toKey) => attendance.filter((r) => r.status === ABSENT && r.dateKey >= fromKey && r.dateKey <= toKey),
    // Like the real query: newest first, at most `limit` rows.
    attendanceOfStudent: async (studentId, toKey, limit) => attendance
      .filter((r) => r.student === studentId && r.dateKey <= toKey)
      .sort((a, b) => b.dateKey - a.dateKey)
      .slice(0, limit),
    findStudent: async (id) => (id === STUDENT._id ? { ...STUDENT } : null),
    listSportLessons: async () => sportLessons.map((l) => ({ ...l })),
    sportAttendanceForDate: async (date) => sportAttendance.filter((r) => r.date === date),
    reportsBetween: async (from, to) => reports.filter((r) => new Date(r.date) >= from && new Date(r.date) < to),
    async acquireLock(key) {
      deps.lockCalls += 1;
      if (locks.has(key)) return false;
      locks.add(key);
      return true;
    },
    log() {},
  };
  return deps;
}

const recipientsOf = (store, type) => store.docs.filter((d) => d.type === type).map((d) => d.recipientTz).sort();
const row = (dateKey, status, extra = {}) => ({ lesson: "2".repeat(24), student: STUDENT._id, dateKey, status, ...extra });

test("the Jerusalem clock gives date, weekday (Sunday = 1), minutes and the 15-minute slot", () => {
  const c = jerusalemClock(at("14:07"));
  assert.equal(c.date, "2026-10-20");
  assert.equal(c.dateKey, TODAY);
  assert.equal(c.dow, 3);
  assert.equal(c.minutes, 14 * 60 + 7);
  assert.equal(c.slot, "2026-10-20T14:00");
});

test("outside 07:00-22:00 Jerusalem the job does nothing, not even take the lock", async () => {
  for (const time of ["06:59", "22:01", "23:30", "02:00"]) {
    const deps = fakeDeps();
    const result = await runAlertJob({ now: at(time), deps });
    assert.equal(result.skipped, "outside_hours", time);
    assert.equal(deps.lockCalls, 0);
    assert.equal(deps.store.docs.length, 0);
  }
});

test("the JobRuns lock stops a second run of the same slot", async () => {
  const locks = new Set();
  const store = alertStore();
  const first = await runAlertJob({ now: at("14:00"), deps: fakeDeps({ locks, store }) });
  assert.equal(first.skipped, undefined);
  const second = await runAlertJob({ now: at("14:05"), deps: fakeDeps({ locks, store }) });
  assert.equal(second.skipped, "locked");
  const next = await runAlertJob({ now: at("14:15"), deps: fakeDeps({ locks, store }) });
  assert.equal(next.skipped, undefined, "the next slot runs");
});

test("lesson_no_attendance: an ended lesson without rows alerts its teacher, helper and lessons.viewAll holders", async () => {
  const deps = fakeDeps();
  await runAlertJob({ now: at("14:00"), deps });
  assert.deepEqual(recipientsOf(deps.store, "lesson_no_attendance"), [ADMIN_U.tz, TEACHER.tz, HELPER_U.tz].sort());
  const doc = deps.store.docs.find((d) => d.type === "lesson_no_attendance");
  assert.equal(doc.link, `/lessons/${"2".repeat(24)}`);
  assert.ok(!recipientsOf(deps.store, "lesson_no_attendance").includes(SYSTEM_TZ));
  assert.ok(!recipientsOf(deps.store, "lesson_no_attendance").includes(OTHER_GUIDE.tz));

  // A later slot the same day does not repeat it.
  const before = deps.store.docs.length;
  await runAlertJob({ now: at("14:30"), deps });
  assert.equal(deps.store.docs.filter((d) => d.type === "lesson_no_attendance").length, 3);
  assert.equal(deps.store.docs.length, before);
});

test("no lesson_no_attendance for a lesson with rows, not yet ended, on another day, or without students", async () => {
  const cases = [
    fakeDeps({ attendance: [row(TODAY, PRESENT)] }),
    fakeDeps({ lessons: [lesson({ date: { day: 3, startMin: 900, endMin: 960 } })] }),
    fakeDeps({ lessons: [lesson({ date: { day: 4, startMin: 600, endMin: 660 } })] }),
    fakeDeps({ lessons: [lesson({ list_students: [] })] }),
  ];
  for (const deps of cases) {
    await runAlertJob({ now: at("14:00"), deps });
    assert.deepEqual(recipientsOf(deps.store, "lesson_no_attendance"), []);
  }
});

test("absence_streak: three absences in a row reach the student's scope, not an out-of-scope guide", async () => {
  const attendance = [row(20261006, PRESENT), row(20261013, ABSENT), row(20261015, ABSENT), row(TODAY, ABSENT)];
  const deps = fakeDeps({ attendance });
  await runAlertJob({ now: at("14:00"), deps });
  const tzs = recipientsOf(deps.store, "absence_streak");
  assert.deepEqual(tzs, [ADMIN_U.tz, TEACHER.tz, HELPER_U.tz].sort());
  assert.ok(!tzs.includes(OTHER_GUIDE.tz));
  assert.ok(!tzs.includes(SYSTEM_TZ));
  assert.equal(deps.store.docs.find((d) => d.type === "absence_streak").link, `/students/${STUDENT.tz}`);

  await runAlertJob({ now: at("16:00"), deps });
  assert.equal(deps.store.docs.filter((d) => d.type === "absence_streak").length, 3, "once per streak");
});

test("no absence_streak when one of the last three was present", async () => {
  const attendance = [row(20261013, ABSENT), row(20261015, PRESENT), row(TODAY, ABSENT), row(20261008, ABSENT)];
  const deps = fakeDeps({ attendance });
  await runAlertJob({ now: at("14:00"), deps });
  assert.deepEqual(recipientsOf(deps.store, "absence_streak"), []);
});

test("report_missing: from 20:00 a teacher with a lesson today and no report today is alerted once", async () => {
  const early = fakeDeps({ attendance: [row(TODAY, PRESENT)] });
  await runAlertJob({ now: at("19:45"), deps: early });
  assert.deepEqual(recipientsOf(early.store, "report_missing"), []);

  const deps = fakeDeps({ attendance: [row(TODAY, PRESENT)], reports: [{ date: new Date("2026-10-19T00:00:00Z"), createdBy: TEACHER._id }] });
  await runAlertJob({ now: at("20:00"), deps });
  assert.deepEqual(recipientsOf(deps.store, "report_missing"), [TEACHER.tz]);
  assert.equal(deps.store.docs.find((d) => d.type === "report_missing").link, "/reports");
  await runAlertJob({ now: at("20:30"), deps });
  assert.deepEqual(recipientsOf(deps.store, "report_missing"), [TEACHER.tz], "once per day");
});

test("no report_missing when the teacher wrote a report dated today (by _id or tz)", async () => {
  for (const createdBy of [TEACHER._id, TEACHER.tz]) {
    const deps = fakeDeps({ attendance: [row(TODAY, PRESENT)], reports: [{ date: new Date("2026-10-20T00:00:00Z"), createdBy }] });
    await runAlertJob({ now: at("20:15"), deps });
    assert.deepEqual(recipientsOf(deps.store, "report_missing"), []);
  }
});

test("one failing check does not stop the others", async () => {
  const deps = fakeDeps({ attendance: [row(20261013, ABSENT), row(20261015, ABSENT), row(TODAY, ABSENT)] });
  deps.attendanceForDay = async () => { throw new Error("db down"); };
  const result = await runAlertJob({ now: at("14:00"), deps });
  assert.ok(result.errors.length >= 1);
  assert.ok(recipientsOf(deps.store, "absence_streak").length > 0);
});

test("JobRuns has a unique lockKey index and a 7-day TTL, both only on lock rows", () => {
  const { JOB_RUN_INDEXES } = require("../Entities/Notice/Notice.model");
  const lockRows = { lockKey: { $type: "string" } };
  assert.deepEqual(JSON.parse(JSON.stringify(JOB_RUN_INDEXES)), [
    { key: { lockKey: 1 }, options: { unique: true, partialFilterExpression: lockRows } },
    { key: { lockedAt: 1 }, options: { expireAfterSeconds: 7 * 24 * 60 * 60, partialFilterExpression: lockRows } },
  ]);
});

/* ---------------- fix round 1: one alert per streak, auto absences ---------------- */

const { AUTO_ABSENCE_NOTE } = require("../utils/attendanceMarks");

test("four consecutive absences across days give exactly one absence_streak alert (keyed on the streak start)", async () => {
  const attendance = [row(20261006, PRESENT), row(20261008, ABSENT), row(20261013, ABSENT), row(20261015, ABSENT)];
  const store = alertStore();
  const locks = new Set();
  await runAlertJob({ now: new Date("2026-10-15T14:00:00+03:00"), deps: fakeDeps({ attendance, store, locks }) });
  assert.equal(store.docs.filter((d) => d.type === "absence_streak").length, 3, "one per recipient");
  attendance.push(row(TODAY, ABSENT)); // the 4th absence
  await runAlertJob({ now: at("14:00"), deps: fakeDeps({ attendance, store, locks }) });
  const streak = store.docs.filter((d) => d.type === "absence_streak");
  assert.equal(streak.length, 3, "the 4th absence does not alert again");
  assert.ok(streak.every((d) => d.dedupKey === `absence_streak:${STUDENT._id}:20261008`));
});

test("absences created by the nightly job do not count toward a streak", async () => {
  for (const marker of [{ auto: true }, { notes: AUTO_ABSENCE_NOTE }]) {
    const attendance = [row(20261013, ABSENT, marker), row(20261015, ABSENT, marker), row(TODAY, ABSENT, marker)];
    const deps = fakeDeps({ attendance: [...attendance, row(20261008, ABSENT), row(20261006, ABSENT)] });
    await runAlertJob({ now: at("14:00"), deps });
    // Without the auto rows only two real absences remain: no streak.
    assert.deepEqual(recipientsOf(deps.store, "absence_streak"), [], JSON.stringify(marker));
  }
  const saved = fakeDeps({ attendance: [row(20261013, ABSENT, { auto: false, notes: AUTO_ABSENCE_NOTE }), row(20261015, ABSENT), row(TODAY, ABSENT)] });
  await runAlertJob({ now: at("14:00"), deps: saved });
  assert.equal(recipientsOf(saved.store, "absence_streak").length, 3, "a teacher-saved absence (auto: false) counts");
});

test("the student's rows are read newest first with a limit", async () => {
  const deps = fakeDeps({ attendance: [row(20261013, ABSENT), row(20261015, ABSENT), row(TODAY, ABSENT)] });
  const seen = [];
  const real = deps.attendanceOfStudent;
  deps.attendanceOfStudent = async (id, toKey, limit) => { seen.push(limit); return real(id, toKey, limit); };
  await runAlertJob({ now: at("14:00"), deps });
  assert.ok(seen.length && seen.every((n) => Number.isInteger(n) && n > 0 && n <= 100));
});

// Codex efficiency review, 2026-12-03: also a lesson's rows by day (every
// sheet, save and export) and a day's rows (the alert and monthly jobs).
test("Attendances has indexes for the absence-streak reads, a lesson's days and a day's rows", async () => {
  const { ATTENDANCE_INDEXES, ensureAttendanceIndexes } = require("../Entities/Attendance/Attendance.model");
  assert.deepEqual(JSON.parse(JSON.stringify(ATTENDANCE_INDEXES)), [
    { key: { student: 1, dateKey: -1 } },
    { key: { lesson: 1, dateKey: -1 } },
    { key: { dateKey: 1 } },
  ]);
  const made = [];
  await ensureAttendanceIndexes({ indexes: async () => [], createIndex: async (key, options) => made.push([key, options]) });
  assert.deepEqual(made, [[{ student: 1, dateKey: -1 }, {}], [{ lesson: 1, dateKey: -1 }, {}], [{ dateKey: 1 }, {}]]);
  const server = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "server.js"), "utf8");
  assert.match(server, /ensureAttendanceIndexes\(\)/, "server.js does not create the Attendance index at startup");
});

// The retired Mongoose schema made { lesson, student, dateKey } unique. A user
// row has no student, so with that index a second user on the same lesson and
// day would collide: startup drops it (and only it) if it is still there.
test("startup drops the old unique { lesson, student, dateKey } index and nothing else", async () => {
  const { ensureAttendanceIndexes } = require("../Entities/Attendance/Attendance.model");
  const dropped = [];
  const existing = [
    { name: "_id_", key: { _id: 1 } },
    { name: "lesson_1_student_1_dateKey_1", key: { lesson: 1, student: 1, dateKey: 1 }, unique: true },
    { name: "lesson_1_dateKey_-1", key: { lesson: 1, dateKey: -1 } },
    { name: "student_1_dateKey_-1", key: { student: 1, dateKey: -1 } },
  ];
  await ensureAttendanceIndexes({ indexes: async () => existing, dropIndex: async (name) => dropped.push(name), createIndex: async () => {} });
  assert.deepEqual(dropped, ["lesson_1_student_1_dateKey_1"]);
});

test("startup leaves a non-unique { lesson, student, dateKey } index alone", async () => {
  const { ensureAttendanceIndexes } = require("../Entities/Attendance/Attendance.model");
  const dropped = [];
  const existing = [{ name: "lesson_1_student_1_dateKey_1", key: { lesson: 1, student: 1, dateKey: 1 } }];
  await ensureAttendanceIndexes({ indexes: async () => existing, dropIndex: async (name) => dropped.push(name), createIndex: async () => {} });
  assert.deepEqual(dropped, []);
});

test("on a new database (no Attendances collection yet) startup still creates the indexes", async () => {
  const { ensureAttendanceIndexes } = require("../Entities/Attendance/Attendance.model");
  const made = [];
  const missing = Object.assign(new Error("ns does not exist"), { code: 26, codeName: "NamespaceNotFound" });
  await ensureAttendanceIndexes({ indexes: async () => { throw missing; }, createIndex: async (key) => made.push(key) });
  assert.deepEqual(made, [{ student: 1, dateKey: -1 }, { lesson: 1, dateKey: -1 }, { dateKey: 1 }]);
});

/* ---------------------- assistant conversations unused for 90 days */

test("once a day the job deletes assistant conversations unused for 90 days", async () => {
  const locks = new Set();
  const cutoffs = [];
  const make = () => {
    const deps = fakeDeps({ locks });
    deps.deleteStaleConversations = async (cutoff) => { cutoffs.push(cutoff); return 2; };
    return deps;
  };
  const first = await runAlertJob({ now: at("07:00"), deps: make() });
  assert.equal(first.conversationsDeleted, 2);
  assert.equal(cutoffs.length, 1);
  assert.equal(at("07:00").getTime() - cutoffs[0].getTime(), 90 * 24 * 60 * 60 * 1000);
  await runAlertJob({ now: at("07:15"), deps: make() });
  await runAlertJob({ now: at("14:00"), deps: make() });
  assert.equal(cutoffs.length, 1, "not again the same day");
  await runAlertJob({ now: new Date("2026-10-21T07:00:00+03:00"), deps: make() });
  assert.equal(cutoffs.length, 2, "the next day runs again");
});

test("a failed conversation cleanup is reported and does not stop the alert checks", async () => {
  const deps = fakeDeps();
  deps.deleteStaleConversations = async () => { throw new Error("db down"); };
  const result = await runAlertJob({ now: at("14:00"), deps });
  assert.ok(result.errors.some((e) => e.startsWith("conversation_cleanup")));
  assert.ok(recipientsOf(deps.store, "lesson_no_attendance").length > 0);
});

// The guide gets 30 minutes after the end to record (owner, 2026-11-10).
test("lesson_no_attendance waits ATTENDANCE_GRACE_MIN (30) minutes after the lesson ends", async () => {
  const { ATTENDANCE_GRACE_MIN } = require("../services/alertJob");
  assert.equal(ATTENDANCE_GRACE_MIN, 30);
  const early = fakeDeps();
  await runAlertJob({ now: at("11:15"), deps: early });
  assert.deepEqual(recipientsOf(early.store, "lesson_no_attendance"), []);
  const due = fakeDeps();
  await runAlertJob({ now: at("11:30"), deps: due });
  assert.ok(recipientsOf(due.store, "lesson_no_attendance").includes(TEACHER.tz));
});

test("a lesson with staff participants only also gets lesson_no_attendance", async () => {
  const deps = fakeDeps({ lessons: [lesson({ list_students: [], list_users: ["7".repeat(24)] })] });
  await runAlertJob({ now: at("14:00"), deps });
  assert.ok(recipientsOf(deps.store, "lesson_no_attendance").includes(TEACHER.tz));
});

/* ---------------------- sport lessons without attendance */

const COACH = { _id: "c".repeat(24), tz: "t-coach", firstname: "Co", lastname: "Ach", role: HELPER, roles: [HELPER], permissionGrants: ["sports.coach"] };
const SPORT_BOSS = { _id: "m".repeat(24), tz: "t-sport-mgr", firstname: "Ma", lastname: "Nager", role: HELPER, roles: [HELPER], permissionGrants: ["sports.manage"] };
// 2026-10-18 is a Sunday (day 1). 17:00-18:30.
const sun = (hhmm) => new Date(`2026-10-18T${hhmm}:00+03:00`);
const sportLesson = (extra = {}) => ({ _id: "9".repeat(24), name: "Boxing", date: { day: 1, startMin: 1020, endMin: 1110 }, players: [{ studentId: "s1", joinedAt: "2026-09-01T10:00:00Z" }], ...extra });

test("a sport lesson that ended with no attendance alerts sport staff once, then dedups", async () => {
  const users = [...USERS, COACH, SPORT_BOSS];
  const deps = fakeDeps({ users, lessons: [], sportLessons: [sportLesson()] });
  const first = await runAlertJob({ now: sun("19:00"), deps });
  assert.deepEqual(recipientsOf(deps.store, "sport_lesson_no_attendance"), ["t-coach", "t-sport-mgr"]);
  assert.equal(first.raised, 2);
  const doc = deps.store.docs.find((d) => d.type === "sport_lesson_no_attendance");
  assert.equal(doc.dedupKey, `sport_no_att:${"9".repeat(24)}:2026-10-18`);
  assert.equal(doc.text.ar, "درس Boxing انتهى دون تسجيل حضور");
  const second = await runAlertJob({ now: sun("19:15"), deps });
  assert.equal(second.raised, 0);
});

test("a sport lesson with attendance saved today, not yet ended, or on another day raises nothing", async () => {
  const users = [...USERS, COACH];
  const saved = fakeDeps({ users, lessons: [], sportLessons: [sportLesson()], sportAttendance: [{ sportLessonId: "9".repeat(24), studentId: "s1", date: "2026-10-18", status: PRESENT }] });
  await runAlertJob({ now: sun("19:00"), deps: saved });
  assert.equal(recipientsOf(saved.store, "sport_lesson_no_attendance").length, 0);
  const early = fakeDeps({ users, lessons: [], sportLessons: [sportLesson()] });
  await runAlertJob({ now: sun("18:00"), deps: early });
  assert.equal(recipientsOf(early.store, "sport_lesson_no_attendance").length, 0);
  const other = fakeDeps({ users, lessons: [], sportLessons: [sportLesson({ date: { day: 2, startMin: 1020, endMin: 1110 } })] });
  await runAlertJob({ now: sun("19:00"), deps: other });
  assert.equal(recipientsOf(other.store, "sport_lesson_no_attendance").length, 0);
});

test("a sport lesson with no players, or whose only player joins later, never alerts", async () => {
  const users = [...USERS, COACH];
  const empty = fakeDeps({ users, lessons: [], sportLessons: [sportLesson({ players: [] })] });
  await runAlertJob({ now: sun("19:00"), deps: empty });
  assert.equal(recipientsOf(empty.store, "sport_lesson_no_attendance").length, 0);
  const later = fakeDeps({ users, lessons: [], sportLessons: [sportLesson({ players: [{ studentId: "s1", joinedAt: "2026-10-19T08:00:00Z" }] })] });
  await runAlertJob({ now: sun("19:00"), deps: later });
  assert.equal(recipientsOf(later.store, "sport_lesson_no_attendance").length, 0);
  const today = fakeDeps({ users, lessons: [], sportLessons: [sportLesson({ players: [{ studentId: "s1", joinedAt: "2026-10-18T05:00:00Z" }] })] });
  await runAlertJob({ now: sun("19:00"), deps: today });
  assert.equal(recipientsOf(today.store, "sport_lesson_no_attendance").length, 1);
});

test("the sport alert pushes once to the sport recipients; the next run pushes nothing", async () => {
  const sent = [];
  const push = { sendToStaff: async (tzs, payload) => { sent.push([tzs, payload]); return { sent: 1, removed: 0 }; } };
  const deps = fakeDeps({ push, users: [...USERS, COACH, SPORT_BOSS], lessons: [], sportLessons: [sportLesson()] });
  await runAlertJob({ now: sun("19:00"), deps });
  assert.equal(sent.length, 1);
  assert.deepEqual([...sent[0][0]].sort(), ["t-coach", "t-sport-mgr"]);
  assert.equal(sent[0][1].body, "درس Boxing انتهى دون تسجيل حضور");
  await runAlertJob({ now: sun("19:15"), deps });
  assert.equal(sent.length, 1);
});

// Users taking part in a lesson (owner, 2026-11-09): their rows carry `user`,
// not `student`, and never count toward a student's absence streak.
test("absence rows of a participating user never look up a student", async () => {
  const userRow = (dateKey) => ({ lesson: "2".repeat(24), user: "7".repeat(24), dateKey, status: ABSENT });
  const deps = fakeDeps({ attendance: [userRow(20261013), userRow(20261015), userRow(TODAY)] });
  const looked = [];
  deps.attendanceOfStudent = async (studentId) => { looked.push(studentId); return []; };
  deps.findStudent = async (studentId) => { looked.push(studentId); return null; };
  await runAlertJob({ now: at("14:00"), deps });
  assert.deepEqual(looked, []);
  assert.deepEqual(recipientsOf(deps.store, "absence_streak"), []);
});

// During the lesson (owner, 2026-11-17): one reminder to the teacher and helper.
test("lesson_attendance_reminder: the first slot after a lesson starts reminds its teacher and helper", async () => {
  const store = alertStore();
  await runAlertJob({ now: at("10:00"), deps: fakeDeps({ store }) });
  assert.deepEqual(recipientsOf(store, "lesson_attendance_reminder"), [TEACHER.tz, HELPER_U.tz].sort());
  await runAlertJob({ now: at("10:10"), deps: fakeDeps({ store, locks: new Set() }) });
  assert.equal(store.docs.filter((d) => d.type === "lesson_attendance_reminder").length, 2, "once a day");
  const late = fakeDeps();
  await runAlertJob({ now: at("10:15"), deps: late });
  assert.deepEqual(recipientsOf(late.store, "lesson_attendance_reminder"), [], "not after the first 15 minutes");
  const early = fakeDeps();
  await runAlertJob({ now: at("09:50"), deps: early });
  assert.deepEqual(recipientsOf(early.store, "lesson_attendance_reminder"), [], "not before it starts");
  const taken = fakeDeps({ attendance: [row(TODAY, PRESENT)] });
  await runAlertJob({ now: at("10:05"), deps: taken });
  assert.deepEqual(recipientsOf(taken.store, "lesson_attendance_reminder"), [], "not once attendance exists");
});

// Codex review, 2026-11-18: programs run until 22:00, so a lesson starting
// after 21:00 still gets its reminder; nothing else runs after 21:00.
test("after 21:00 only the in-lesson reminder runs", async () => {
  const deps = fakeDeps({ lessons: [lesson({ date: { day: 3, startMin: 21 * 60 + 15, endMin: 22 * 60 } }), lesson({ _id: "3".repeat(24), name: "Ended", date: { day: 3, startMin: 19 * 60, endMin: 20 * 60 } })] });
  const result = await runAlertJob({ now: at("21:15"), deps });
  assert.equal(result.skipped, undefined);
  assert.deepEqual(recipientsOf(deps.store, "lesson_attendance_reminder"), [TEACHER.tz, HELPER_U.tz].sort());
  assert.deepEqual(recipientsOf(deps.store, "lesson_no_attendance"), [], "the 21:00 checks do not run again");
  assert.deepEqual(recipientsOf(deps.store, "report_missing"), []);
});

// Testing review, 2026-11-20: a student who became staff gets no streak alert.
test("no absence_streak for an archived student (became staff)", async () => {
  const attendance = [row(20261013, ABSENT), row(20261015, ABSENT), row(TODAY, ABSENT)];
  const deps = fakeDeps({ attendance });
  deps.findStudent = async (id) => (id === STUDENT._id ? { ...STUDENT, archivedAt: new Date("2026-10-01") } : null);
  await runAlertJob({ now: at("14:00"), deps });
  assert.deepEqual(recipientsOf(deps.store, "absence_streak"), []);
});
