const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

// Static check over every router file: role checks are gone, and every route
// is guarded by a permission (or a self-check) unless it is listed below as
// deliberately public / differently guarded.
const SERVER = path.join(__dirname, "..");
const ENTITIES = path.join(SERVER, "Entities");

const ROUTE_FILES = [
  ...fs.readdirSync(ENTITIES).flatMap((dir) => {
    const full = path.join(ENTITIES, dir);
    if (!fs.statSync(full).isDirectory()) return [];
    return fs.readdirSync(full).filter((f) => f.endsWith(".route.js")).map((f) => path.join(full, f));
  }),
  path.join(SERVER, "routes", "ai.routes.js"),
  path.join(SERVER, "routes", "tours.routes.js"),
];

// Whole files outside the permission system.
const EXCLUDED_FILES = new Set([
  // Loopback-only internal storage backend (its own trust boundary), and the
  // signed-JWT /file/:name link the browser follows.
  "Storage/CentralStorageBackend.route.js",
  // Google Drive connect: only the system account (kept as is); /callback is
  // Google's public OAuth redirect, guarded by a one-time state.
  "Storage/GoogleDrive.route.js",
]);

// Individual routes that stay public or keep their own guard. "METHOD path".
const PUBLIC_ROUTES = {
  "User/Auth.route.js": [
    "POST /register/",
    "POST /login",
    "POST /logout", // requireAuth only: signing out must always work
    "POST /me", // requireAuth only: getme answers USER_NOT_FOUND, which the client uses to reset to login
    "POST /refresh",
    "POST /forgot-password",
    "POST /reset-password",
    "POST /login-pass", // a one-time pass from the IT site stands in for the password (Entities/It/sitePass.js)
    "POST /login-code", // the email code after the password (Entities/User/SystemCode.auth.js)
    "POST /passkey/login-options", // System passkey sign-in
    "POST /passkey/login",
  ],
  "InviteToken/InviteToken.route.js": [
    "GET /validate/:token",
    "POST /submit/:token",
    // Scoped expiring parent capabilities, checked in the controller.
    "POST /consent-link/validate",
    "POST /consent-link/submit",
  ],
  // Wall display screens: the secret link is a capability checked in
  // services/displayScreens.js; the feed is rate-limited and read-only.
  "Display/Display.route.js": [
    "POST /feed",
  ],
  "Storage/Storage.route.js": [
    "GET /open-signed", // signed, time-limited link
    "GET /download-signed",
  ],
  // EventSource cannot send the Authorization header: the stream is opened
  // with a single-use 60 s ticket from POST /ticket, and the handler re-loads
  // the user (active, not locked) exactly as loadActor does before streaming.
  "Live/Live.route.js": ["GET /stream"],
  // Student sport site (sign-in, me, photo): its own cookie and requireSportStudent, never staff auth.
  "SportPortal/SportPortal.route.js": ["POST /request-code", "POST /verify", "POST /card", "POST /passkey/login-options", "POST /passkey/login", "POST /passkey/register-options", "POST /passkey/register", "POST /logout", "GET /me", "GET /photo", "GET /id", "GET /notices", "GET /live", "POST /push/subscribe", "DELETE /push/subscribe"],
  // IT site sign-in: IT_HOST only (router.use(requireItHost)), its own cookie, never staff auth.
  // login-pass: a one-time pass replaces the password step.
  "It/It.route.js": ["POST /login", "POST /verify", "POST /login-pass", "POST /logout", "POST /passkey/login-options", "POST /passkey/login"],
  // The nasheed site (owner, 2026-11-27): NASHEED_HOST only, guests read titles and lines; sign-in with its own cookie.
  // «قوائم المناسبات» (owner, 2026-12-06): every saved occasion list is public.
  "Nasheed/Nasheed.route.js": ["GET /public", "GET /public/:id", "GET /public/:id/audio", "POST /login", "POST /logout", "GET /occasions", "GET /occasions/:id"],
  // The VAPID public key the browser needs before it can subscribe; nothing private.
  "Push/Push.route.js": ["GET /key"],
  // An <img> cannot send the Authorization header; the passport version is as
  // public as the Drive photo link it is named after (Photo.route.js).
  "Photo/Photo.route.js": ["GET /passport/:fileId"],
};

// Routes any active signed-in user may call (loadActor, no key): the
// controller scopes the answer to the caller.
const ANY_ACTOR_ROUTES = {
  "Vehicle/Vehicle.route.js": ["GET /me/permissions", "GET /alerts"], // own permissions / assigned vehicles
  "User/Auth.route.js": ["POST /change-password", "GET /sessions", "POST /sessions/sign-out-others", "DELETE /sessions/:sid", "POST /it-pass", "POST /passkey/register-options", "POST /passkey/register"], // one's own password (checks the current one), one's own devices, one's own pass to the IT site (the handler checks IT)
  "Live/Live.route.js": ["POST /ticket"], // a ticket for one's own live channel
  // One's own alert inbox: every query is filtered by the caller's tz.
  "Alert/Alert.route.js": ["GET /", "POST /read-all", "POST /:id/read"],
  // One's own push subscription: stored and removed under the caller's tz.
  "Push/Push.route.js": ["POST /subscribe", "DELETE /subscribe"],
  // Item locks: any signed-in user; the holder is their browser tab. The
  // force-release route is the only one with a permission (EXACT_GUARDS).
  "Lock/Lock.route.js": ["POST /acquire", "POST /heartbeat", "POST /release", "GET /:key"],
  // «الإبلاغ عن مشكلة»: anyone signed in may report; it is rate limited and reads nothing back.
  "BugReport/BugReport.route.js": ["POST /"],
  // One's own lesson participations: filtered by the caller's id (owner, 2026-11-09).
  "Lesson/Lesson.route.js": ["GET /participating"],
  // One's own tour state: every write targets the caller's own record.
  "routes/tours.routes.js": ["GET /", "POST /item/:id", "POST /known-keys", "POST /releases/seen"],
  // The IT actor (requireIt) about himself: who he is, his pass to the everyday app (the handler checks the role), his own passkey.
  // ...and the server's own checks (backup, Drive copy, restore test, disk; owner, 2026-11-16): any IT user, nothing secret.
  // The nasheed actor (requireNasheed) about himself.
  // «قوائم المناسبات» (owner, 2026-12-06): anyone signed in to the nasheed
  // site creates, edits and deletes the occasion lists, as anyone signed in
  // built the one-off «بناء قائمة» before; no key of its own.
  // Its lock (one tab edits a list at a time): held by the caller's own tab.
  "Nasheed/Nasheed.route.js": ["GET /me", "POST /occasions", "PUT /occasions/:id", "DELETE /occasions/:id", "POST /occasions/:id/lock", "POST /occasions/:id/lock/heartbeat", "POST /occasions/:id/lock/release"],
  "It/It.route.js": ["GET /me", "POST /system-pass", "POST /passkey/register-options", "POST /passkey/register", "POST /change-password", "GET /ops-status"],
};

// requireIt and requireNasheed load their site's actor (middleware/), as loadActor does the everyday one.
const LOADS_ACTOR = /loadActor|requireIt\b|requireNasheed\b/;

// Router files outside Entities/ are named "routes/<file>" by rel().
const fileOf = (name) => (name.startsWith("routes/") ? path.join(SERVER, name) : path.join(ENTITIES, name));

const rel = (file) => path.relative(ENTITIES, file).split(path.sep).join("/").replace(/^\.\.\/routes\//, "routes/");

test("permission guards on all routers reference the canonical permission catalog", () => {
  const { ALL_KEYS, PERMISSION_TREE } = require("../utils/permissions");
  for (const file of ROUTE_FILES) {
    const source = stripComments(fs.readFileSync(file, "utf8"));
    for (const match of source.matchAll(/requirePermission\(([^)]*)\)/g)) {
      for (const quoted of match[1].matchAll(/["'`]([^"'`]+)["'`]/g)) {
        const key = quoted[1];
        assert.ok(ALL_KEYS.includes(key) || Object.hasOwn(PERMISSION_TREE, key), `${rel(file)}: unknown permission ${key}`);
      }
    }
  }
});

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trim().startsWith("//"))
    .join("\n");
}

function routesOf(source) {
  const routes = [];
  const pattern = /router\.(get|post|put|patch|delete)\(\s*(['"`])([^'"`]+)\2([\s\S]*?)\);/g;
  let match;
  while ((match = pattern.exec(source))) {
    routes.push({ method: match[1].toUpperCase(), path: match[3], chain: match[4] });
  }
  return routes;
}

// requireSystemIt / requireItManager: the system account (and the «مدير IT» users) on the IT site's members routes.
// requireAttendanceRecord: attendance.record, or «المسؤول» of the program (owner, 2026-11-19).
const GUARD = /requirePermission\(|requireSelfOr\(|requireVehiclePermission\(|requireSystemIt\b|requireItManager\b|requireAttendanceRecord\(/;

test("no role-based guard remains in any router", () => {
  for (const file of ROUTE_FILES) {
    const source = stripComments(fs.readFileSync(file, "utf8"));
    for (const banned of ["requireRole(", "protectRole(", "requireSelfOrRole(", "protectSelfOrRole(", "requireAdmin"]) {
      assert.ok(!source.includes(banned), `${rel(file)} still uses ${banned}`);
    }
  }
});

test("every non-public route loads the actor and checks a permission", () => {
  let checked = 0;
  for (const file of ROUTE_FILES) {
    const name = rel(file);
    if (EXCLUDED_FILES.has(name)) continue;
    const source = stripComments(fs.readFileSync(file, "utf8"));
    const usesLine = source.split("\n").filter((line) => /router\.use\(/.test(line)).join("\n");
    const fileLoadsActor = LOADS_ACTOR.test(usesLine);
    const publicRoutes = new Set(PUBLIC_ROUTES[name] || []);
    const anyActor = new Set(ANY_ACTOR_ROUTES[name] || []);

    for (const route of routesOf(source)) {
      const key = `${route.method} ${route.path}`;
      if (publicRoutes.has(key)) continue;
      checked += 1;
      assert.ok(fileLoadsActor || LOADS_ACTOR.test(route.chain), `${name} ${key} does not load the actor`);
      if (anyActor.has(key)) continue;
      assert.ok(GUARD.test(route.chain), `${name} ${key} has no permission guard`);
    }
  }
  assert.ok(checked > 60, `expected to check every route, checked ${checked}`);
});

test("every listed exception still exists (the exclusion lists are not stale)", () => {
  for (const [name, list] of [...Object.entries(PUBLIC_ROUTES), ...Object.entries(ANY_ACTOR_ROUTES)]) {
    const source = stripComments(fs.readFileSync(fileOf(name), "utf8"));
    const present = new Set(routesOf(source).map((r) => `${r.method} ${r.path}`));
    for (const key of list) assert.ok(present.has(key), `${name} ${key} is listed as public but not found`);
  }
});

// Sensitive routes are guarded by exactly this key (the first argument of
// requirePermission must be this string literal).
const EXACT_GUARDS = {
  "User/User.route.js": {
    "PATCH /:tz/storage-permissions": "files.manageAll",
    "PUT /:tz/role": "users.changeRole",
    "POST /changeStatus/:tz": "users.approve",
    "DELETE /:tz/:from": "users.delete",
    "POST /": "users.create",
  },
  "Vehicle/Vehicle.route.js": { "DELETE /:id": "vehicles.delete" },
  // Lock and push settings: their routers are mounted only on /api/it (It.route.js).
  "Lock/Lock.route.js": { "POST /force-release": "permissions.manage" },
  // The system-wide phone notifications switch.
  "Push/Push.route.js": { "GET /settings": "permissions.manage", "PUT /settings": "permissions.manage" },
  "Audit/Audit.route.js": { "GET /": "audit.view" },
  // The IT site (IT-site design, "Who may do what").
  "It/It.route.js": {
    "GET /users": "users.view",
    "GET /users/:tz": "users.view",
    "PUT /users/:tz/role": "users.changeRole",
    "GET /users/:tz/permissions": "permissions.manage",
    "PUT /users/:tz/permissions": "permissions.manage",
    "GET /users/:tz/password": "users.passwords",
    "PUT /users/:tz/password": "users.resetPassword",
    "POST /users/:tz/unlock": "users.unlock",
    "GET /users/:tz/sessions": "users.unlock",
    "DELETE /users/:tz/sessions/:sid": "users.unlock",
    "POST /system/recover": "systemRecovery.reset",
  },
  "Notice/Notice.route.js": { "POST /:id/purge": "notices.purge" },
  // A nasheed's recording (owner, 2026-12-03): whoever may edit it.
  // Any file or a link (2026-12-05); merging needs nasheeds.delete first, then nasheeds.edit.
  "Nasheed/Nasheed.route.js": { "PUT /:id/audio": "nasheeds.edit", "PUT /:id/audio/youtube": "nasheeds.edit", "PUT /:id/audio/link": "nasheeds.edit", "DELETE /:id/audio": "nasheeds.edit", "POST /merge": "nasheeds.delete" },
  "InviteToken/InviteToken.route.js": {
    "POST /rules": "rules.edit",
    "GET /consent/:studentId": "consents.view",
    "POST /consent/:studentId": "consents.edit",
    "POST /consent/:studentId/link": "consents.link",
  },
  "Lesson/Lesson.route.js": {
    "POST /copy-month": "lessons.copyMonth",
    "DELETE /delete-perMonth/:month/:year": "lessons.copyMonth",
    // Users as participants (owner, 2026-11-09).
    "POST /addUsers/:id": "lessons.staffRoster",
    "POST /removeUsers/:id": "lessons.staffRoster",
    "GET /:id/addable-users": "lessons.staffRoster",
  },
  "Student/Student.route.js": {
    "DELETE /:tz": "students.delete",
    "GET /lookup/:tz": "lessons.roster", // exact-tz lookup to add a student to a roster
  },
};

test("sensitive routes are guarded by exactly the expected permission key", () => {
  for (const [name, table] of Object.entries(EXACT_GUARDS)) {
    const source = stripComments(fs.readFileSync(path.join(ENTITIES, name), "utf8"));
    const routes = new Map(routesOf(source).map((r) => [`${r.method} ${r.path}`, r.chain]));
    for (const [key, permission] of Object.entries(table)) {
      assert.ok(routes.has(key), `${name} ${key} not found`);
      const match = routes.get(key).match(/requirePermission\(\s*(['"`])([^'"`]+)\1\s*\)/);
      assert.ok(match, `${name} ${key} is not guarded by a literal requirePermission key`);
      assert.equal(match[2], permission, `${name} ${key}`);
    }
  }
});

test("the legacy role helpers are gone", () => {
  const auth = require("../middleware/authMiddleware");
  assert.equal(auth.requireRole, undefined);
  assert.equal(auth.requireSelfOrRole, undefined);
  assert.equal(require("../utils/vehicleRules").isAdminUser, undefined);
  assert.equal(require("../utils/permissions").canByRole, undefined);
  for (const file of [
    "Entities/Report/Report.controller.js",
    "Entities/Storage/Storage.controller.js",
    "Entities/User/User.controller.js",
    "Entities/Notice/Notice.controller.js",
    "Entities/Notice/Notice.service.js",
    "Entities/Vehicle/Vehicle.controller.js",
    "middleware/authMiddleware.js",
    "utils/vehicleRules.js",
  ]) {
    const source = stripComments(fs.readFileSync(path.join(SERVER, file), "utf8"));
    assert.ok(!/isAdminUser|ADMIN_ROLES|ADMIN_ROLE_NAMES/.test(source), `${file} still has an admin-role check`);
  }
});
