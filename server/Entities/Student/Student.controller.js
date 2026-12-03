const { StudentModelDef } = require("./Student.model");
const { logWithSource } = require("../../middleware/logger");
const { handleUpload, handleDeleteByUrl } = require("../UploadFile/file");
const { audit } = require("../../utils/audit");
const { LessonModelDef } = require("../Lesson/Lesson.model");
const { UserModelDef } = require("../User/User.model");
const { isSystemTz, can, isHiddenUser, resolveRole } = require("../../utils/permissions");
const { createStudentScope } = require("../../utils/studentScope");
const { contactById, contactsByIds } = require("../../utils/guideContact");
const { isResponsible, isOnLesson, ownLessons, seesAllLessons } = require("../../utils/lessonAccess");
const { AttendanceModelDef } = require("../Attendance/Attendance.model");
// The student page's attendance: every date (dateKey is yyyymmdd), newest 200 rows.
const LAST_DATE_KEY = 99991231;
const ATTENDANCE_ROWS = 200;
const { checkVersion, editorStamp, sameVersion, raceLost } = require("../../middleware/lockGuard");
const { isDuplicateKey } = require("../../utils/tzUnique");
const { graduationPatch } = require("../../utils/grades");
const { notifyChange, liveHub } = require("../../services/liveHub");
const { playerPhotoJob } = require("../../services/playerPhotoJob");
const { passportPhotoJob } = require("../../services/passportPhotoJob");

// Who the actor may see: null (students.viewAll) or a Set of student _ids.
const scope = createStudentScope({ lessonModel: LessonModelDef, studentModel: StudentModelDef });
const inScope = (visible, student) => !visible || visible.has(String(student?._id));
// A hidden student gets the same answer as a missing one (existence is not revealed).
const NOT_FOUND = { ok: false, message: "Student not found" };
// A student who became staff is archived (owner, 2026-11-19): read-only,
// shown only to students.viewAll in «طلاب سابقون»; one being converted
// cannot be changed until the conversion ends.
const { rosterable } = require("../../utils/rosterGuard");
const FROZEN = (student) => student?.archivedAt
  ? { ok: false, code: "ARCHIVED", message: "هذا الطالب في الأرشيف (أصبح من الطاقم) ولا يمكن تعديله" }
  : { ok: false, code: "CONVERSION_IN_PROGRESS", message: "هذا الطالب يُحوَّل إلى الطاقم الآن، لا يمكن تعديله" };
const archivedHidden = (actor, student) => Boolean(student?.archivedAt) && !can(actor, "students.viewAll");

// main_teacher (the responsible guide) names a user by _id: an active (approved) account that
// is not the system account, and a guide or a manager (owner, 2026-11-19). It
// is checked only when set or changed, so a student who already has an
// assistant keeps him until someone changes it. Only a 24-hex ObjectId is looked up.
const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const INSTRUCTOR_ROLES = new Set(["مرشد", "ادارة"]);
async function isValidInstructor(id) {
  if (typeof id !== "string" || !OBJECT_ID.test(id)) return false;
  const found = await UserModelDef.get({ _id: id }, "active");
  const user = found?.result?.[0];
  return Boolean(user) && !isHiddenUser(user) && INSTRUCTOR_ROLES.has(resolveRole(user));
}
// A creator or approver who is not a guide or a manager cannot become the
// responsible guide himself; a manager chooses one.
const GUIDE_BY_MANAGER = { ok: false, code: "GUIDE_REQUIRED", message: "المرشد المسؤول يكون مرشدًا أو من الإدارة. اطلب من المدير اختياره." };
const INVALID_INSTRUCTOR = { ok: false, code: "INVALID_INSTRUCTOR", message: "المرشد المسؤول غير موجود، أو ليس مرشدًا أو من الإدارة" };
const hasValue = (v) => v !== undefined && v !== null && v !== "";
// Only a students.viewAll holder sets or changes main_teacher; for
// anyone else the field is ignored (not validated, not written).
const mayAssignInstructor = (actor) => can(actor, "students.viewAll");
const WAITING_STATUS = "ينتظر";
const GUIDE_REQUIRED = { ok: false, code: "GUIDE_REQUIRED", message: "يجب اختيار المرشد المسؤول." };
// A guide's educational lesson follows his students (services/educationalLesson). Never fatal.
const moveInEducationalLesson = (studentId, from, to) => Promise.resolve()
  .then(() => require("../../services/educationalLesson").educationalLessons().moveStudent(String(studentId), from, to))
  .catch((err) => logWithSource("Student.moveInEducationalLesson", err));
// Parent-registration requests wait with this status until staff approve them.
const PENDING_STATUS = "ينتظر";

/* =============== Notifications (optional) =============== */
let notify = null;
try {
  ({ notify } = require("../Notification/Notification.controller"));
} catch (e) {
  notify = null;
}

const safeNotify = async (payload) => {
  try {
    if (typeof notify === "function") await notify(payload);
  } catch (e) {
    logWithSource("Student.safeNotify", e);
  }
};

/* =============== helpers =============== */
// Central audit-log entry for a student change (called after the write).
const recordStudent = (req, action, before, after) => {
  const doc = after || before || {};
  return audit.record(req, {
    module: "students", action, targetType: "student",
    targetId: doc._id || doc.tz,
    targetLabel: `${doc.firstname || ""} ${doc.lastname || ""}`.trim() || doc.tz,
    before, after,
  });
};

function sanitize(u) {
  if (!u) return u;
  const o = { ...u };
  delete o.password;
  delete o.refreshHash;
  delete o.refreshHashes;
  // The sport sign-in card's hash (SportPortal.auth issueCard).
  delete o.sportCardHash;
  // Passkeys saved on the player's phones (SportPortal.passkey.js).
  delete o.sportPasskeys;
  // The conversion claim is internal (services/staffConversion).
  delete o.conversionClaim;
  return o;
}

function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === "number") return new Date(value);

  if (typeof value === "string") {
    const s = value.trim();

    let m = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
    if (m) {
      const [, dd, mm, yyyy] = m.map(Number);
      return new Date(Date.UTC(yyyy, mm - 1, dd));
    }

    m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      const [, yyyy, mm, dd] = m.map(Number);
      return new Date(Date.UTC(yyyy, mm - 1, dd));
    }

    const ts = Date.parse(s);
    if (!Number.isNaN(ts)) return new Date(ts);
  }

  return null;
}

const buildData = (body = {}) => ({
  tz: body.tz,
  firstname: body.firstname,
  lastname: body.lastname,
  birth_date: toDate(body.birth_date) || null,
  gender: body.gender,
  phone: body.phone,
  email: body.email || "",
  city: body.city || "",
  street: body.street || "",
  photo: body.photo || "",

  father_name: body.father_name,
  mother_name: body.mother_name,
  father_phone: body.father_phone,
  mother_phone: body.mother_phone,
  father_work: body.father_work,
  mother_work: body.mother_work,
  school: body.school,
  layer: body.layer,
  health_status: body.health_status || "",
  notes: body.notes || "",

  main_teacher: body.main_teacher || null,
  source: body.source || "جمعية",
  status: body.status || "عادي",
});

function removeEmpty(obj = {}) {
  const out = { ...obj };
  Object.keys(out).forEach((k) => {
    if (out[k] === undefined || out[k] === null || out[k] === "") {
      delete out[k];
    }
  });
  return out;
}

/* =============== CRUD =============== */

// GET /api/students
const getAllS = async (req, res) => {
  try {
    const [result, visible] = await Promise.all([StudentModelDef.get({}), scope.visibleStudentIds(req.actor)]);
    // ?archived=1: «طلاب سابقون» (students.viewAll only); otherwise the active list.
    const archived = req.query?.archived === "1";
    if (archived && !can(req.actor, "students.viewAll")) return res.status(200).json({ ok: true, students: [] });
    const students = (result?.result || []).filter((s) => inScope(visible, s) && Boolean(s.archivedAt) === archived);
    // One query for all the responsible guides (Codex efficiency review, 2026-12-03).
    const contacts = await contactsByIds(UserModelDef, students.map((s) => s.main_teacher), req.actor);
    const guideNames = new Map([...contacts].map(([id, c]) => [id, c.name || ""]));

    return res.status(200).json({
      ok: true,
      students: students.map((student) => ({ ...sanitize(student), responsibleGuideName: guideNames.get(String(student.main_teacher || "")) || "" })),
    });
  } catch (err) {
    logWithSource("Student.getAllS", err);
    return res.status(500).json({
      ok: false,
      students: [],
      message: err.message,
    });
  }
};

// GET /api/students/:tz
const getOneS = async (req, res) => {
  try {
    const tz = String(req.params.tz ?? "").trim();
    if (!tz) {
      return res.status(400).json({
        ok: false,
        message: "tz required",
      });
    }

    const result = await StudentModelDef.get({ tz });
    const visible = await scope.visibleStudentIds(req.actor);

    // A student whose conversion stopped half way stays reachable through the
    // programs it planned, so the actor who may finish it sees the page (Codex build review).
    const planned = result?.result?.[0]?.staffConversion?.phase !== "done" ? result?.result?.[0]?.staffConversion?.plannedLessons : null;
    const viaPlan = Array.isArray(planned) && planned.length && !inScope(visible, result.result[0])
      && ((await LessonModelDef.get({}))?.result || []).some((l) => planned.some((id) => String(id) === String(l._id)) && isOnLesson(req.actor, l));
    if (!result?.result?.length || !(inScope(visible, result.result[0]) || viaPlan) || archivedHidden(req.actor, result.result[0])) {
      return res.status(404).json({
        ok: false,
        message: "غير موجود",
      });
    }

    const student = sanitize(result.result[0]);
    // The responsible guide's name and phone (see utils/guideContact).
    student.guide = await contactById(UserModelDef, student.main_teacher, req.actor);
    // The lessons the student is in: all of them for an admin and for the
    // student's responsible guide (owner, 2026-11-01), otherwise only the
    // ones the actor teaches or assists in. Name, time and room only.
    const sid = String(student._id);
    const allLessons = (await LessonModelDef.get({}))?.result || [];
    const inLessons = allLessons.filter((l) => (l.list_students || []).some((x) => String(x) === sid));
    const responsible = isResponsible(student, req.actor);
    student.lessons = (responsible ? inLessons : ownLessons(req.actor, inLessons))
      .map((l) => ({ _id: String(l._id), name: l.name || "", date: l.date || {}, room: l.room ?? "" }));
    // The student's attendance, read-only (owner, 2026-11-01): every row for an
    // admin and for the responsible guide, otherwise the rows of the actor's
    // own lessons. Newest first, at most ATTENDANCE_ROWS.
    if (can(req.actor, "attendance.view")) {
      const names = new Map(allLessons.map((l) => [String(l._id), l.name || ""]));
      const own = new Set(ownLessons(req.actor, allLessons).map((l) => String(l._id)));
      const rows = (await AttendanceModelDef.latestOfStudent(sid, LAST_DATE_KEY, ATTENDANCE_ROWS)) || [];
      student.attendance = rows
        .filter((r) => responsible || seesAllLessons(req.actor) || own.has(String(r.lesson)))
        .map((r) => ({
          lesson: String(r.lesson), lessonName: names.get(String(r.lesson)) || "", dateKey: Number(r.dateKey),
          year: Number(r.year), month: Number(r.month), day: Number(r.day), status: r.status || "", notes: r.notes || "",
        }));
    }
    // A look at health or the parents' phones is written down (owner, 2026-11-16).
    await Promise.resolve().then(() => {
      const views = require("../../utils/sensitiveViews");
      return views.sensitiveViews.record(req, { studentId: sid, studentLabel: studentLabel(student), fields: views.sensitiveFieldsOf(student) });
    }).catch((e) => logWithSource("Student.getOneS.views", e));
    return res.status(200).json({
      ok: true,
      student,
    });
  } catch (err) {
    logWithSource("Student.getOneS", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  }
};

// POST /api/students
const postS = async (req, res) => {
  let releasePrograms = async () => {};
  try {
    const model = buildData(req.body);
    Object.assign(model, graduationPatch(model.layer));
    const assigns = mayAssignInstructor(req.actor);
    // A creator without students.viewAll becomes the responsible guide, so he
    // keeps seeing the student he just added. Only a guide or a manager can be
    // one (owner, 2026-11-19): anyone else is refused (Codex build review).
    if (!assigns) {
      if (!INSTRUCTOR_ROLES.has(req.actor?.role)) return res.status(400).json(GUIDE_BY_MANAGER);
      model.main_teacher = req.actor?.id != null ? String(req.actor.id) : null;
    }

    if (!model.tz) {
      return res.status(400).json({
        ok: false,
        message: "tz required",
      });
    }

    if (!model.firstname || !model.lastname) {
      return res.status(400).json({
        ok: false,
        message: "firstname/lastname required",
      });
    }

    if (assigns && hasValue(req.body?.main_teacher) && !(await isValidInstructor(req.body.main_teacher))) {
      return res.status(400).json(INVALID_INSTRUCTOR);
    }

    if (assigns && !hasValue(model.main_teacher) && model.status !== WAITING_STATUS) {
      return res.status(400).json(GUIDE_REQUIRED);
    }

    const exists = await StudentModelDef.get({ tz: model.tz });
    if (exists?.result?.length) {
      return res.status(409).json({
        ok: false,
        message: "الطالب مسجّل مسبقًا",
      });
    }

    if (model.main_teacher && model.status !== WAITING_STATUS) {
      releasePrograms = await require("../../services/educationalLesson").educationalLessons().holdForStudentChange(null, model.main_teacher, req);
    }
    const created = await StudentModelDef.create({
      ...model,
      createdAt: new Date(),
    });
    await recordStudent(req, "create", null, created?.result || model);
    notifyChange("student", created?.result?._id);
    if (model.main_teacher && model.status !== WAITING_STATUS) await moveInEducationalLesson(created?.result?._id, null, model.main_teacher);

    await safeNotify({
      toRoles: ["ادارة"],
      module: "STUDENTS",
      action: "CREATED",
      title: "تم إضافة طالب جديد",
      message: `تم إنشاء طالب: ${model.firstname} ${model.lastname} (${model.tz})`,
      meta: { tz: model.tz },
      createdBy: req.user?._id || null,
    });

    return res.status(201).json({
      ok: true,
      created,
    });
  } catch (err) {
    if (err.status === 423) return res.status(423).json({ ok: false, code: "LOCKED", holder: err.holder, message: err.message });
    // The unique tz index refused a save of the same moment (utils/tzUnique).
    if (isDuplicateKey(err)) return res.status(409).json({ ok: false, code: "TZ_EXISTS", message: "الطالب مسجّل مسبقًا" });
    logWithSource("Student.postS", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  } finally { await releasePrograms(); }
};

// PUT /api/students/:tz
const putS = async (req, res) => {
  let releasePrograms = async () => {};
  try {
    const tz = String(req.params.tz ?? "").trim();

    if (!tz) {
      return res.status(400).json({
        ok: false,
        message: "tz required",
      });
    }

    const existing = await StudentModelDef.get({ tz });
    const visible = await scope.visibleStudentIds(req.actor);
    if (!existing?.result?.length || !inScope(visible, existing.result[0])) {
      return res.status(404).json(NOT_FOUND);
    }
    if (!rosterable(existing.result[0])) return res.status(409).json(FROZEN(existing.result[0]));

    const assigns = mayAssignInstructor(req.actor);
    // Validated only when it changes: an unchanged stale value (inactive guide,
    // legacy id) must not block saving the other fields.
    const body = req.body || {};
    const changesInstructor = String(body.main_teacher ?? "") !== String(existing.result[0].main_teacher ?? "");
    if (assigns && changesInstructor && hasValue(body.main_teacher) && !(await isValidInstructor(body.main_teacher))) {
      return res.status(400).json(INVALID_INSTRUCTOR);
    }

    const newData = removeEmpty(buildData(req.body));
    // خريج gets the year it was chosen; another class drops it (owner, 2026-11-16).
    Object.assign(newData, graduationPatch(newData.layer, existing.result[0]));
    // buildData's default is for a new student: a parent's request stays a parent's after approval.
    if (!hasValue(req.body?.source)) delete newData.source;
    if (!assigns) delete newData.main_teacher;
    // An explicit empty value from a viewAll holder clears the responsible guide.
    else if (req.body && Object.hasOwn(req.body, "main_teacher") && !hasValue(req.body.main_teacher)) newData.main_teacher = null;

    // A tz change may not take another student's ID number.
    if (newData.tz !== undefined && String(newData.tz).trim() !== tz) {
      const taken = await StudentModelDef.get({ tz: String(newData.tz).trim() });
      const own = String(existing.result[0]._id);
      if ((taken?.result || []).some((s) => String(s._id) !== own)) {
        return res.status(409).json({ ok: false, code: "TZ_EXISTS", message: "الطالب مسجّل مسبقًا" });
      }
    }

    // Approving a request names its responsible guide; one who may not name a guide takes it himself.
    const before = existing.result[0];
    const approving = before.status === WAITING_STATUS && hasValue(body.status) && body.status !== WAITING_STATUS;
    if (approving && !hasValue(newData.main_teacher ?? before.main_teacher)) {
      if (assigns || req.actor?.id == null) return res.status(400).json(GUIDE_REQUIRED);
      if (!INSTRUCTOR_ROLES.has(req.actor?.role)) return res.status(400).json(GUIDE_BY_MANAGER);
      newData.main_teacher = String(req.actor.id);
    }

    const stale = checkVersion(existing.result[0], req);
    if (stale) return res.status(409).json(stale);
    newData.updatedAt = new Date();
    Object.assign(newData, editorStamp(req));
    const guideNow = "main_teacher" in newData ? newData.main_teacher : before.main_teacher;
    const statusNow = newData.status ?? before.status;
    const movesProgram = statusNow !== WAITING_STATUS && (approving || String(guideNow ?? "") !== String(before.main_teacher ?? ""));
    if (movesProgram) releasePrograms = await require("../../services/educationalLesson").educationalLessons().holdForStudentChange(before.main_teacher, guideNow, req);
    // Written only if nobody saved since the student was read.
    const studentId = String(existing.result[0]._id);
    const updated = await StudentModelDef.updateExisting(
      sameVersion({ _id: studentId }, existing.result[0]),
      newData
    );
    if (!updated?.result) return res.status(409).json(await raceLost(() => StudentModelDef.get({ _id: studentId })));
    await recordStudent(req, "update", existing.result[0], { ...existing.result[0], ...newData });
    notifyChange("student", existing.result[0]._id);
    if (movesProgram) {
      await moveInEducationalLesson(before._id, before.main_teacher, guideNow);
    }
    // A football player's name or photo shows on his own sport screen (a no-op when nobody listens).
    liveHub.toStudents([existing.result[0]._id], "me");
    if ("photo" in newData) {
      playerPhotoJob.schedule(studentId);
      passportPhotoJob.schedule(newData.photo);
    }

    await safeNotify({
      toRoles: ["ادارة"],
      module: "STUDENTS",
      action: "UPDATED",
      title: "تم تعديل طالب",
      message: `تم تعديل بيانات الطالب (${tz})`,
      meta: { tz },
      createdBy: req.user?._id || null,
    });

    return res.status(200).json({
      ok: true,
      updated,
    });
  } catch (err) {
    if (err.status === 423) return res.status(423).json({ ok: false, code: "LOCKED", holder: err.holder, message: err.message });
    if (isDuplicateKey(err)) return res.status(409).json({ ok: false, code: "TZ_EXISTS", message: "الطالب مسجّل مسبقًا" });
    logWithSource("Student.putS", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  } finally { await releasePrograms(); }
};

// DELETE /api/students/:tz
// A deleted record's alerts go with it (owner, 2026-11-02). Never fatal.
const forgetAlerts = (kind, id) => Promise.resolve()
  .then(() => require("../../services/recordAlerts").forget(kind, id))
  .catch((err) => logWithSource("Student.forgetAlerts", err));

const deleteS = async (req, res) => {
  try {
    const tz = String(req.params.tz ?? "").trim();

    if (!tz) {
      return res.status(400).json({
        ok: false,
        message: "tz is required",
      });
    }

    const existing = await StudentModelDef.get({ tz });
    const visible = await scope.visibleStudentIds(req.actor);
    if (!existing?.result?.length || !inScope(visible, existing.result[0])) {
      return res.status(404).json(NOT_FOUND);
    }
    if (!rosterable(existing.result[0])) return res.status(409).json(FROZEN(existing.result[0]));

    // Only the record found above, never every record sharing the tz.
    const stale = checkVersion(existing.result[0], req);
    if (stale) return res.status(409).json(stale);
    const student = existing.result[0];
    const studentId = String(student._id);
    // The recycle bin (owner, 2026-11-16): the record and the parent's
    // signature are kept 30 days; the photo stays on Drive until then.
    // No copy of the signature, no delete: it would be lost for good
    // (Codex review, 2026-11-18).
    let consents;
    try {
      const found = await require("../InviteToken/Rules.model").ConsentModelDef.get({ studentId });
      if (found?.success === false) throw new Error("consent read failed");
      consents = found?.result || [];
    } catch (e) {
      logWithSource("Student.delete.consentCopy", e);
      return res.status(503).json({ ok: false, code: "CONSENT_COPY_FAILED", message: "تعذر حفظ نسخة من توقيع ولي الأمر، لذلك لم يُحذف الطالب. حاول مرة أخرى" });
    }
    const trashId = await recycleBin().put("student", {
      refId: studentId, label: studentLabel(student), data: student, extras: { consents }, actor: req.actor,
    });
    const deleted = await StudentModelDef.delete(sameVersion({ _id: studentId }, student));
    if (!deleted?.result?.deletedCount) {
      await recycleBin().drop(trashId);
      return res.status(409).json(await raceLost(() => StudentModelDef.get({ _id: studentId })));
    }
    await recordStudent(req, "delete", student, null);
    notifyChange("student", student._id);
    await forgetAlerts("student", student._id);
    // A parent's signature goes with the request it belongs to (a copy is in the bin).
    await Promise.resolve().then(() => require("../InviteToken/Rules.model").ConsentModelDef.delete({ studentId }))
      .catch((e) => logWithSource("Student.delete.consent", e));
    await Promise.resolve().then(() => require("../InviteToken/InviteToken.model").InviteTokenModelDef.delete({ purpose: "student-consent", studentId }))
      .catch((e) => logWithSource("Student.delete.consentLinks", e));
    // Its player photo goes with it, at once (it is made again on restore).
    await playerPhotoJob.remove(student._id).catch((e) => logWithSource("Student.delete.playerPhoto", e));

    await safeNotify({
      toRoles: ["ادارة"],
      module: "STUDENTS",
      action: "DELETED",
      title: "تم حذف طالب",
      message: `تم حذف الطالب (${tz})`,
      meta: { tz },
      createdBy: req.user?._id || null,
    });

    return res.status(200).json({
      ok: true,
      deleted,
      trashId,
    });
  } catch (err) {
    logWithSource("Student.deleteS", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  }
};

// POST /api/students/:tz/photo
const uploadPhoto = async (req, res) => {
  try {
    const tz = String(req.params.tz ?? "").trim();

    if (!tz) {
      return res.status(400).json({
        ok: false,
        message: "tz is required",
      });
    }

    const existing = await StudentModelDef.get({ tz });
    const visible = await scope.visibleStudentIds(req.actor);
    if (!existing?.result?.length || !inScope(visible, existing.result[0])) {
      return res.status(404).json(NOT_FOUND);
    }
    if (!rosterable(existing.result[0])) return res.status(409).json(FROZEN(existing.result[0]));

    const student = existing.result[0];

    if (!req.file) {
      return res.status(400).json({
        ok: false,
        message: "file is required",
      });
    }

    const uploaded = await handleUpload(
      req.file,
      StudentModelDef.dbName,
      StudentModelDef.collections.active,
      student.tz
    );
    if (!uploaded?.secure_url) {
      return res.status(502).json({
        ok: false,
        message: "تعذّر رفع الصورة إلى Google Drive، ولم تتغير الصورة الحالية",
      });
    }

    await StudentModelDef.update(
      { tz },
      { photo: uploaded.secure_url, updatedAt: new Date() }
    );
    await recordStudent(req, "update", student, { ...student, photo: uploaded.secure_url });
    notifyChange("student", student._id);
    liveHub.toStudents([student._id], "me");
    playerPhotoJob.schedule(student._id);
    passportPhotoJob.schedule(uploaded.secure_url);

    // The previous Drive file is removed only after the new link is stored,
    // so a failed upload never leaves the record pointing at a deleted file.
    if (student.photo) {
      await handleDeleteByUrl(student.photo);
    }

    return res.status(200).json({
      ok: true,
      photo: uploaded.secure_url,
    });
  } catch (err) {
    logWithSource("Student.uploadPhoto", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  }
};

async function getStudentInRoomByTz(tz, room) {
  try{
    const result = await StudentModelDef.get({ tz }, room).catch(() => null);
    const result2 = await StudentModelDef.get({ _id: tz }, room).catch(() => null);
    console.log(`getStudentInRoomByTz - tz: ${tz}, room: ${room}, result:`, result);
    console.log(`getStudentInRoomByTz - tz: ${tz}, room: ${room}, result2:`, result2);
    if (result?.success && Array.isArray(result.result) && result.result.length > 0) {
      return result.result[0];
    }
    if (result2?.success && Array.isArray(result2.result) && result2.result.length > 0) {
      return result2.result[0];
    }
    return null;
  } catch (error) {
    logWithSource("Student.getStudentInRoomByTz", error);
    return null;
  }
}

const deletePhoto = async (req, res) => {
  try {
    const tz = String(req.params.tz ?? "").trim();
    if (!tz) {
      return res.status(400).json({ ok: false, message: "tz is required" });
    }

    const user = await getStudentInRoomByTz(tz, "active");
    const visible = await scope.visibleStudentIds(req.actor);
    if (!user || !inScope(visible, user)) {
      return res.status(404).json({ ok: false, message: "Student not found" });
    }
    if (!rosterable(user)) return res.status(409).json(FROZEN(user));

    console.log("Deleting photo for user:", user.tz, "Photo URL:", user.photo);
    if (user.photo) {
      try {
        await handleDeleteByUrl(user.photo);
      } catch (e) {
        logWithSource("Student.deletePhoto delete file", e);
      }
    }
    console.warn("Updating student record to remove photo URL");
    await StudentModelDef.update(
      { tz },
      { photo: null, updatedAt: new Date() },
      "active"
    );
    await recordStudent(req, "update", user, { ...user, photo: null });
    notifyChange("student", user._id);
    liveHub.toStudents([user._id], "me");
    // No photo, no player photo: removed at once; the job then clears the mark.
    await playerPhotoJob.remove(user._id).catch((e) => logWithSource("Student.deletePhoto.playerPhoto", e));
    playerPhotoJob.schedule(user._id);
    console.warn("Student record updated, sending notification");
    await safeNotify({
      toRoles: ["ادارة"],
      module: "STUDENTS",
      action: "PHOTO_DELETED",
      title: "تم حذف صورة طالب",
      message: `تم حذف صورة الطالب: ${user.firstname || ""} ${user.lastname || ""} (${user.tz})`,
      meta: { tz: user.tz, photo: false },
      createdBy: req.user?._id || null,
    });

    return res.status(200).json({
      ok: true,
      photo: null,
      deleted: true,
    });
  } catch (err) {
    logWithSource("Student.deletePhoto", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  }
};

// GET /api/student/lookup/:tz  (lessons.roster)
// Lets a guide find a student he cannot see, to add to a roster: exact, full
// tz match only (no partial or pattern search), and only the identifying
// fields plus the _id the roster needs.
const lookupS = async (req, res) => {
  try {
    const tz = String(req.params.tz ?? "").trim();
    const result = tz ? await StudentModelDef.get({ tz }) : null;
    const student = (result?.result || []).find((s) => String(s.tz) === tz);
    // A scoped actor never finds a student still on the waiting list.
    const waiting = student && student.status === PENDING_STATUS && !can(req.actor, "students.viewAll");
    if (!student || waiting || !rosterable(student)) return res.status(404).json({ ok: false, message: "غير موجود" });
    return res.status(200).json({
      ok: true,
      student: {
        tz: String(student.tz),
        firstname: student.firstname || "",
        lastname: student.lastname || "",
        _id: String(student._id),
      },
    });
  } catch (err) {
    logWithSource("Student.lookupS", err);
    return res.status(500).json({ ok: false, message: err.message });
  }
};

// The recycle bin's steps for a student (owner, 2026-11-16; services/recycleBin.js).
const recycleBin = () => require("../../services/recycleBin").recycleBin;
const studentLabel = (s) => `${s.firstname || ""} ${s.lastname || ""}`.trim() || String(s.tz || "");
const trashHooks = {
  // Same scope as deleting: managers see all; a guide only students of their
  // lessons or for whom they are the responsible guide (read from the copy,
  // since the student is no longer in the students collection).
  async visible(entry, req) {
    if (can(req.actor, "students.viewAll")) return true;
    const id = req.actor?.id;
    if (id != null && String(id).trim() && String(entry.data?.main_teacher || "") === String(id)) return true;
    if (!req.trashStudentScope) req.trashStudentScope = scope.visibleStudentIds(req.actor);
    return inScope(await req.trashStudentScope, { _id: entry.refId });
  },
  // Back with the same _id, so lessons and attendance that name it still do.
  async restore(entry, req) {
    const data = entry.data || {};
    const taken = await StudentModelDef.get({ tz: data.tz });
    if (taken?.result?.length) {
      return { ok: false, status: 409, code: "TZ_EXISTS", message: "يوجد طالب آخر برقم الهوية نفسه. احذفه أو غيّر رقمه قبل الاستعادة" };
    }
    // The signatures come back first and the student last, so a student is
    // never live without its signature: while the student is missing, a
    // signature is shown nowhere. One already there from an earlier attempt
    // that could not be undone counts as back (one signature per student), so
    // trying again always works (Codex re-review, 2026-11-18).
    // A failed restore never takes a written signature back out: another
    // restore at the same moment may have adopted it for a live student. A
    // leftover is harmless (shown nowhere while the student is missing); the
    // next restore adopts it and the purge removes it (Codex third re-review,
    // owner, 2026-11-18).
    const { ConsentModelDef } = require("../InviteToken/Rules.model");
    try {
      for (const consent of entry.extras?.consents || []) {
        try {
          const made = await ConsentModelDef.create(consent);
          if (made?.success === false) throw new Error("consent create failed");
        } catch (err) {
          if (!isDuplicateKey(err)) throw err;
        }
      }
    } catch (err) {
      logWithSource("Student.restore.consent", err);
      return { ok: false, status: 503, code: "CONSENT_RESTORE_FAILED", message: "تعذرت استعادة توقيع ولي الأمر، لذلك لم يُستعد الطالب. حاول مرة أخرى" };
    }
    try {
      await StudentModelDef.create(data);
    } catch (err) {
      if (isDuplicateKey(err)) return { ok: false, status: 409, code: "TZ_EXISTS", message: "يوجد طالب آخر برقم الهوية نفسه" };
      throw err;
    }
    notifyChange("student", data._id);
    playerPhotoJob.schedule(String(data._id));
    return { ok: true };
  },
  // For good: the photo on Drive, unless the student is back meanwhile, and
  // any signature a failed restore could not take back out. When the student
  // cannot be read, nothing is removed and the bin row stays for another try
  // (Codex re-review, 2026-11-18).
  async purge(entry) {
    const back = await Promise.resolve().then(() => StudentModelDef.get({ _id: String(entry.refId) })).catch((err) => {
      logWithSource("Student.purge.lookup", err);
      return null;
    });
    if (!back || back.success === false) return { failed: 1 };
    if (back.result?.length) return { failed: 0 };
    let failed = 0;
    if (entry.extras?.consents?.length) {
      await Promise.resolve()
        .then(() => require("../InviteToken/Rules.model").ConsentModelDef.delete({ studentId: String(entry.refId) }))
        .catch((err) => { failed += 1; logWithSource("Student.purge.consent", err); });
    }
    const photo = entry.data?.photo;
    if (!photo) return { failed };
    try {
      await handleDeleteByUrl(photo);
    } catch (err) {
      logWithSource("Student.purge.photo", err);
      failed += 1;
    }
    return { failed };
  },
};

module.exports = {
  lookupS,
  getAllS,
  getOneS,
  postS,
  putS,
  deleteS,
  uploadPhoto,
  deletePhoto,
  trashHooks,
};
// OLD CODE - DO NOT SUGGEST
// // Entities/User/user.controller.js
// const PdfPrinter = require("pdfmake");
// const fs = require("fs");
// const path = require("path");
// const axios = require("axios");

// const Student = require("./Student.model");
// const InviteToken = require("../InviteToken/InviteToken.model"); // إذا بتحتاجه لاحقاً
// const { logWithSource } = require("../../middleware/logger");
// const { handleUpload, handleDeleteByUrl } = require("../UploadFile/file");

// /* =============== Notifications (optional) =============== */
// let notify = null;
// try {
//   ({ notify } = require("../Notification/Notification.controller")); // عدّل المسار إذا لازم
// } catch (e) {
//   notify = null;
// }
// const safeNotify = async (payload) => {
//   try {
//     if (typeof notify === "function") await notify(payload);
//   } catch (e) {
//     logWithSource("Student.safeNotify", e);
//   }
// };

// /* =============== helpers =============== */
// // remove sensitive fields
// function sanitize(u) {
//   if (!u) return u;
//   const o = u.toObject ? u.toObject() : u;
//   delete o.password;
//   delete o.refreshHash;
//   return o;
// }

// function toDate(value) {
//   if (!value) return null;
//   if (value instanceof Date) return value;
//   if (typeof value === "number") return new Date(value);

//   if (typeof value === "string") {
//     const s = value.trim();

//     // dd-mm-yyyy or dd/mm/yyyy
//     let m = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
//     if (m) {
//       const [, dd, mm, yyyy] = m.map(Number);
//       return new Date(Date.UTC(yyyy, mm - 1, dd));
//     }

//     // yyyy-mm-dd
//     m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
//     if (m) {
//       const [, yyyy, mm, dd] = m.map(Number);
//       return new Date(Date.UTC(yyyy, mm - 1, dd));
//     }

//     const ts = Date.parse(s);
//     if (!Number.isNaN(ts)) return new Date(ts);
//   }
//   return null;
// }

// const infoKeys = [
//   "tz","firstname","lastname","birth_date","gender","phone","email","city","street",
//   "father_name","mother_name","father_phone","mother_phone","father_work","mother_work",
//   "school","layer","health_status","notes","main_teacher","photo"
// ];

// const buildData = (body = {}) => ({
//   tz: body.tz,
//   firstname: body.firstname,
//   lastname: body.lastname,
//   birth_date: toDate(body.birth_date) || null,
//   gender: body.gender,
//   phone: body.phone,
//   email: body.email || "test@test.com",
//   city: body.city || "الرملة",
//   street: body.street || "الرملة القديمة",
//   father_name: body.father_name,
//   mother_name: body.mother_name,
//   father_phone: body.father_phone,
//   mother_phone: body.mother_phone,
//   father_work: body.father_work,
//   mother_work: body.mother_work,
//   school: body.school,
//   layer: body.layer,
//   health_status: body.health_status || "",
//   notes: body.notes || "",
//   main_teacher: body.main_teacher || null,
// });

// /* =============== CRUD =============== */

// // GET /api/students
// const getAllS = async (req, res) => {
//   try {
//     const students = await Student.find({}).lean();
//     return res.status(200).json({ ok: true, students: students.map(sanitize) });
//   } catch (err) {
//     logWithSource("Student.getAllS", err);
//     return res.status(500).json({ ok: false, students: [], message: err.message });
//   }
// };

// // GET /api/students/:tz
// const getOneS = async (req, res) => {
//   try {
//     logWithSource("Student.getOneS params", req.params);
//     const tzParam = String(req.params.tz ?? "").trim();
//     if (!tzParam) return res.status(400).json({ ok: false, message: "tz required" });

//     // ✅ FIX: let (مش const)
//     let student = await Student.findOne({ tz: tzParam }).lean();
//     if (!student) return res.status(404).json({ ok: false, message: "غير موجود" });

//     return res.status(200).json({ ok: true, student: sanitize(student) });
//   } catch (err) {
//     logWithSource("Student.getOneS", err);
//     return res.status(500).json({ ok: false, message: err.message });
//   }
// };

// // POST /api/students
// const postS = async (req, res) => {
//   try {
//     const model = buildData(req.body);

//     if (!model.tz) return res.status(400).json({ ok: false, message: "tz required" });
//     if (!model.firstname || !model.lastname) {
//       return res.status(400).json({ ok: false, message: "firstname/lastname required" });
//     }

//     const exists = await Student.findOne({ tz: String(model.tz).trim() }).lean();
//     if (exists) return res.status(409).json({ ok: false, message: "المستخدم موجود" });

//     const created = await Student.create({ ...model, createdAt: new Date() });

//     // ✅ notify admins
//     await safeNotify({
//       toRoles: ["ادارة"],
//       module: "STUDENTS",
//       action: "CREATED",
//       title: "تم إضافة طالب جديد",
//       message: `تم إنشاء طالب: ${created.firstname || ""} ${created.lastname || ""} (${created.tz})`,
//       entity: { kind: "student", id: created._id },
//       meta: { tz: created.tz },
//       createdBy: req.user?._id || null,
//     });

//     return res.status(201).json({ ok: true, student: sanitize(created) });
//   } catch (err) {
//     logWithSource("Student.postS", err);
//     return res.status(500).json({ ok: false, message: err.message });
//   }
// };

// // PUT /api/students/:tz
// const putS = async (req, res) => {
//   try {
//     const tz = String(req.params.tz ?? "").trim();
//     if (!tz) return res.status(400).json({ ok: false, message: "tz required" });

//     const studentDoc = await Student.findOne({ tz });
//     if (!studentDoc) return res.status(404).json({ ok: false, message: "Student not found" });

//     const allowed =
//       Student.schema ? new Set(Object.keys(Student.schema.paths)) : new Set(infoKeys);

//     const body = req.body ?? {};

//     let changed = false;

//     for (const [k, v] of Object.entries(body)) {
//       if (!allowed.has(k)) continue;

//       // ✅ FIX null/undefined/"" handling
//       if (v === undefined || v === null || v === "") continue;

//       // ✅ parse birth_date if sent
//       if (k === "birth_date") {
//         const d = toDate(v);
//         if (!d) continue;
//         studentDoc.set(k, d);
//         changed = true;
//         continue;
//       }

//       studentDoc.set(k, v);
//       changed = true;
//     }

//     if (!changed) {
//       return res.status(200).json({ ok: true, student: sanitize(studentDoc), message: "no changes" });
//     }

//     await studentDoc.save();

//     // ✅ notify admins
//     await safeNotify({
//       toRoles: ["ادارة"],
//       module: "STUDENTS",
//       action: "UPDATED",
//       title: "تم تعديل طالب",
//       message: `تم تعديل بيانات الطالب: ${studentDoc.firstname || ""} ${studentDoc.lastname || ""} (${studentDoc.tz})`,
//       entity: { kind: "student", id: studentDoc._id },
//       meta: { tz: studentDoc.tz },
//       createdBy: req.user?._id || null,
//     });

//     return res.status(200).json({ ok: true, student: sanitize(studentDoc) });
//   } catch (err) {
//     logWithSource("Student.putS", err);
//     return res.status(500).json({ ok: false, message: err.message });
//   }
// };

// // POST /api/students/:tz/photo
// const uploadPhoto = async (req, res) => {
//   try {
//     const tz = String(req.params.tz ?? "").trim();
//     if (!tz) return res.status(400).json({ ok: false, message: "tz is required" });

//     const student = await Student.findOne({ tz });
//     if (!student) return res.status(404).json({ ok: false, message: "Student not found" });

//     if (!req.file) return res.status(400).json({ ok: false, message: "file is required" });

//     // delete previous
//     if (student.photo) {
//       try {
//         await handleDeleteByUrl(student.photo);
//       } catch (e) {
//         logWithSource("Student.uploadPhoto delete prev", e);
//       }
//     }

//     const uploaded = await handleUpload(req.file, process.env.DB_NAME, "students");
//     student.photo = uploaded.secure_url;
//     await student.save();

//     // ✅ notify admins
//     await safeNotify({
//       toRoles: ["ادارة"],
//       module: "STUDENTS",
//       action: "PHOTO_UPDATED",
//       title: "تم تحديث صورة طالب",
//       message: `تم تحديث صورة الطالب: ${student.firstname || ""} ${student.lastname || ""} (${student.tz})`,
//       entity: { kind: "student", id: student._id },
//       meta: { tz: student.tz, photo: true },
//       createdBy: req.user?._id || null,
//     });

//     return res.status(200).json({ ok: true, photo: student.photo });
//   } catch (err) {
//     logWithSource("Student.uploadPhoto", err);
//     return res.status(500).json({ ok: false, message: err.message });
//   }
// };

// // DELETE /api/students/:tz
// const deleteS = async (req, res) => {
//   try {
//     const tz = String(req.params.tz ?? "").trim();
//     if (!tz) return res.status(400).json({ ok: false, message: "tz is required" });

//     const deleted = await Student.findOneAndDelete({ tz });
//     if (!deleted) return res.status(404).json({ ok: false, message: "Student not found" });

//     // ✅ notify admins
//     await safeNotify({
//       toRoles: ["ادارة"],
//       module: "STUDENTS",
//       action: "DELETED",
//       title: "تم حذف طالب",
//       message: `تم حذف الطالب: ${deleted.firstname || ""} ${deleted.lastname || ""} (${deleted.tz})`,
//       entity: { kind: "student", id: deleted._id },
//       meta: { tz: deleted.tz },
//       createdBy: req.user?._id || null,
//     });

//     return res.status(200).json({ ok: true, removed: true });
//   } catch (err) {
//     logWithSource("Student.deleteS", err);
//     return res.status(500).json({ ok: false, message: err.message });
//   }
// };

// module.exports = {
//   getAllS,
//   getOneS,
//   postS,
//   putS,
//   deleteS,
//   uploadPhoto,
// };
