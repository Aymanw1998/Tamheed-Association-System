const express = require("express");
const { requireAuth } = require("../../middleware/authMiddleware");
const { loadActor, requirePermission } = require("../../middleware/permissionMiddleware");
const { logWithSource } = require("../../middleware/logger");
const { can } = require("../../utils/permissions");

// GET /api/dashboard/summary: what the dashboard shows, in one request instead
// of four. It runs the existing list handlers with the caller's request, in
// parallel, so their scope rules stay theirs. Each part first needs the same
// permission as its own route (PARTS); without it the part is null and its
// handler never runs:
//   { ok, users: { ok, users, activeCount } | null,
//     students: { ok, students, count } | null,
//     lessons: { ok, lessons } | null, reports: { ok, count } | null }
// Only what the dashboard shows travels (Codex efficiency review,
// 2026-12-03): the staff waiting for approval and the count of active staff
// (the viewer not counted), the students waiting for approval and the count
// of all of them, the report count. Lessons stay whole: today's programs are
// worked out from them. A part that failed answers { ok: false }; the others
// still arrive.
const PARTS = {
  users: "users.view", // GET /api/user
  students: "students.view", // GET /api/student
  lessons: "lessons.view", // GET /api/lesson
  // GET /api/report: any reports key, then scoped in the controller.
  reports: ["reports.create", "reports.editOwn", "reports.viewAll", "reports.editAll", "reports.delete", "reports.exportPdf"],
};

// Runs one handler with this request and keeps its answer. The request keeps
// everything (actor, user, headers) but has no query or route params.
function invoke(handler, req) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ status: this.statusCode, body }); return this; },
      set() { return this; },
      setHeader() {},
    };
    const call = Object.assign(Object.create(req), { query: {}, params: {}, body: {} });
    Promise.resolve()
      .then(() => handler(call, res))
      .catch((error) => {
        logWithSource("Dashboard.summary", error);
        resolve({ status: 500, body: { ok: false } });
      });
  });
}

const answered = (part) => part.status >= 200 && part.status < 300 && part.body?.ok !== false;

function createDashboardRouter({ requireAuth, loadActor, handlers }) {
  const router = express.Router();

  router.get("/summary", requireAuth, loadActor, requirePermission("dashboard.view"), async (req, res) => {
    try {
      const h = handlers();
      const allowed = (part) => [].concat(PARTS[part]).some((key) => can(req.actor?.permissions, key));
      const run = (part) => (allowed(part) ? invoke(h[part], req) : Promise.resolve(null));
      const [users, students, lessons, reports] = await Promise.all([run("users"), run("students"), run("lessons"), run("reports")]);
      const part = (p, shape) => (p ? (answered(p) ? { ok: true, ...shape(p.body) } : { ok: false }) : null);
      const me = String(req.actor?.id ?? "");
      const rowsOf = (body, key) => (Array.isArray(body?.[key]) ? body[key] : []);
      return res.status(200).json({
        ok: true,
        users: part(users, (body) => {
          const all = rowsOf(body, "users");
          return {
            users: all.filter((u) => u?.room === "waiting"),
            activeCount: all.filter((u) => u?.room === "active" && String(u?._id ?? "") !== me).length,
          };
        }),
        students: part(students, (body) => {
          const all = rowsOf(body, "students");
          return { students: all.filter((s) => String(s?.status || "") === "ينتظر"), count: all.length };
        }),
        lessons: part(lessons, (body) => ({ lessons: rowsOf(body, "lessons") })),
        reports: reports ? (answered(reports) ? { ok: true, count: (reports.body.reports || []).length } : { ok: false }) : null,
      });
    } catch (error) {
      logWithSource("Dashboard.summary", error);
      return res.status(500).json({ ok: false, message: "حدث خطأ غير متوقع، حاول مرة أخرى" });
    }
  });

  return router;
}

// The controllers are read when the route is first used, so requiring this
// file does not pull in the database layer.
const router = createDashboardRouter({
  requireAuth,
  loadActor,
  handlers: () => ({
    users: require("../User/User.controller").getAllU,
    students: require("../Student/Student.controller").getAllS,
    lessons: require("../Lesson/Lesson.controller").getAll,
    reports: require("../Report/Report.controller").getAll,
  }),
});

module.exports = router;
module.exports.createDashboardRouter = createDashboardRouter;
