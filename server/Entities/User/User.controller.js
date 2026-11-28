const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const path = require("path");

const { UserModelDef } = require("./User.model");
const { checkVersion, editorStamp, sameVersion, raceLost, nextStamp } = require("../../middleware/lockGuard");
const { isDuplicateKey } = require("../../utils/tzUnique");
const { notifyChange } = require("../../services/liveHub");

const { generateOtp6 } = require("../../utils/otp");
const sendEmail = require("../../utils/sendEmail");
const { sendResetPasswordEmail } = sendEmail;
const {
  signAccessToken,
  signRefreshToken,
  setRefreshCookie,
  clearRefreshCookie,
  sha256,
  computeAccessExpMsFromNow,
} = require("../../utils/jwt");

const {
  LOCK_THRESHOLD,
  LOCKED_MESSAGE,
  attemptsLeftMessage,
  isLocked,
  afterFailureCount,
  afterSuccess,
} = require("../../utils/loginLockout");

const {
  roleDefaults,
  ROLE_RANK,
  isSystemTz,
  actorRef,
  can,
  effectivePermissions,
  expandKeys,
  normalizeRole,
  resolveRole,
  hasRealEmail,
  isHiddenIt,
  isHiddenUser,
} = require("../../utils/permissions");
const {
  canManageTarget,
  canEditDetails,
  grantableBy,
  validatePermissionChange,
  canAssignRole,
  isAdminWithPowers,
  canResetPassword,
  applyRoleChange,
} = require("../../utils/permissionRules");
const {
  PASSWORD_CHANGE_SCOPE,
  PASSWORD_CHANGE_TOKEN_TTL_SEC,
  RECOVERY_MIN_FAILURES,
  mustChangePassword,
  tokenIsStale,
  credentialStamp,
  recoveryCoolingDown,
  newPasswordProblem,
  passwordProblemMessage,
  isUsableSystemEmail,
  lockoutAlertEmail,
  resetSystemPassword,
  generateTempPassword,
  generateTempDigits,
} = require("../../utils/systemPassword");
const {
  sessionMatches, startSession, rotateSession, endSession, endOtherSessions, endAllSessions,
  newSessionId, deviceLabel, deviceList, findDevice, sessionEnded,
} = require("../../utils/refreshSessions");
const { logWithSource } = require("../../middleware/logger");
const { isValidIsraeliId } = require("../../utils/israeliId");
const { tourSummary } = require("../../utils/tourState");

const {
  encryptPassword,
  decryptPassword,
  isEncrypted,
  safeEqual,
} = require("./passwordCrypto");
const { handleUpload, handleDeleteByUrl } = require("../UploadFile/file");
const { passportPhotoJob } = require("../../services/passportPhotoJob");
const { audit } = require("../../utils/audit");
const {
  buildUserStorageFolder,
  ensureUserStorageFolder,
  syncStorageViewPermissionsForUser,
} = require("../Storage/Storage.controller");

/* ================= Notifications (optional) ================= */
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
    logWithSource("User.safeNotify", e);
  }
};

/* ================= Smart-assistant alerts ================= */
// Fire-and-forget: never awaited, errors only logged, so an alert can neither
// slow down nor break the action. Loaded on use (a load failure is logged).
const raiseAlert = (event, ...args) => {
  Promise.resolve()
    .then(() => require("../../services/alertEvents")[event](...args))
    .catch((error) => logWithSource(`User.alert.${event}`, error));
};
// Only what an alert text needs; never a password or a token.
const alertPerson = (user = {}) => ({ tz: user.tz, firstname: user.firstname || "", lastname: user.lastname || "" });

const safeEnsureStorageFolder = async (user) => {
  try {
    await ensureUserStorageFolder(user);
  } catch (error) {
    logWithSource("User.ensureStorageFolder", error);
  }
};

const safeSyncStoragePermissions = async (user) => {
  try {
    await syncStorageViewPermissionsForUser(user);
  } catch (error) {
    logWithSource("User.syncStoragePermissions", error);
  }
};

/* ================= Audit log ================= */
// Users are tracked by ID number (tz): their _id changes when they move rooms.
const recordUser = (req, action, before, after) => {
  const doc = after || before || {};
  return audit.record(req, {
    module: "users", action, targetType: "user",
    targetId: doc.tz,
    targetLabel: `${doc.firstname || ""} ${doc.lastname || ""}`.trim() || String(doc.tz || ""),
    before, after,
  });
};

const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// One row per save. Roles and grants have their own endpoints; folder
// permissions can still arrive through putU.
function userEditAction(before = {}, patch = {}) {
  const changed = (field) => Object.prototype.hasOwnProperty.call(patch, field) && !sameValue(before?.[field], patch[field]);
  return changed("storagePermissions") ? "permission_change" : "update";
}

const FORBIDDEN_BODY = { code: "FORBIDDEN", message: "لا توجد صلاحية" };
const forbidden = (res) => res.status(403).json(FORBIDDEN_BODY);
const notFound = (res) => res.status(404).json({ ok: false, message: "غير موجود" });
const invalid = (res, code) => res.status(400).json({ ok: false, code });

// The system account is invisible to these endpoints: it answers as missing.
const isSystemUser = (user) => Boolean(user) && isSystemTz(user.tz);
// Who answers as missing here: the system account always; an IT user with no
// role except on the IT site, and except to himself.
const hiddenFrom = (req, user) => isSystemUser(user)
  || (req.actor?.it !== true && isHiddenUser(user) && !isSelfTz(req, user.tz));

// Who changed permissions last; the system account's tz is never stored.
const permissionEditor = (actor) => actorRef(actor, String(actor?.tz || ""));

// Roles, grants, lockout and session state are server-owned: putU never takes
// them from a request body (roles: PUT /:tz/role, grants: PUT /:tz/permissions).
const SERVER_OWNED_FIELDS = [
  "role", "roles", "permissionGrants", "permissionRevokes", "vehiclePermissions",
  "permissionsUpdatedAt", "permissionsUpdatedBy",
  // IT membership is managed only on the IT site, never by an everyday edit.
  "isIT", "itBlockedAt", "itSince", "itSignedOutAt", "receivesRequestAlerts", "systemPasskeys",
  // A user is never renamed, and the folder and Drive link are server-derived.
  "tz", "storageFolder", "googleDrive",
  "failedLoginCount", "lockedAt", "passwordChangedAt", "recoveredAt", "signedOutAt",
  "refreshHash", "refreshHashes", "deviceTokens", "resetOtpHash", "resetOtpExpires", "resetOtpAttempts", "resetOtpLockedUntil",
  "tours", "knownKeys", "seenReleases",
];
const stripServerOwned = (data) => {
  for (const field of SERVER_OWNED_FIELDS) delete data[field];
  return data;
};

const uniqueStrings = (list) => [...new Set(list)];

// A new account's ID number (already trimmed by buildData) must be a valid
// Israeli ID and never the system account's.
function newTzProblem(tz) {
  if (!isValidIsraeliId(tz)) return "INVALID_TZ";
  if (isSystemTz(tz)) return "SYSTEM_TZ";
  return null;
}

// The storage folder and Drive link of a new account are never taken from a
// request body: the folder is always derived from the tz.
function deriveServerFields(model) {
  delete model.storageFolder;
  delete model.googleDrive;
  model.storageFolder = buildUserStorageFolder(model);
  return model;
}
const symmetricDifference = (a, b) => {
  const left = new Set(a);
  const right = new Set(b);
  return [...a.filter((x) => !right.has(x)), ...b.filter((x) => !left.has(x))];
};

// req.actor comes from permissionMiddleware.loadActor. Self means the same tz
// (the update filters below are by tz).
const isSelfTz = (req, tz) => {
  const own = String(req.actor?.tz ?? "").trim();
  return Boolean(own) && own === String(tz ?? "").trim();
};

// Oneself, or (with users.edit) a user the actor may manage.
const canManageUserMedia = (req, user) =>
  isSelfTz(req, user?.tz)
  || (can(req.actor?.permissions, "users.edit") && canEditDetails(req.actor, user));

const buildUserPhotoName = (user = {}, file = {}) => {
  const parts = [
    user.firstname,
    user.lastname,
    user.tz,
  ]
    .map((value) => String(value || "").trim())
    .filter(Boolean);

  const baseName = parts.join("-") || String(user.tz || "user");
  const ext = path.extname(file.originalname || "") || "";

  return `${baseName}${ext}`;
};

/* ================= System account mailbox ================= */
// SYSTEM_ADMIN_EMAIL lives only in the server env. Null when it cannot be used.
function systemMailbox() {
  const email = String(process.env.SYSTEM_ADMIN_EMAIL || "").trim();
  if (!isUsableSystemEmail(email)) return null;
  if (typeof sendEmail.smtpConfigured === "function" && !sendEmail.smtpConfigured()) return null;
  return email;
}

// Every 5th consecutive failure on the system account (spec الجزء 6). Never
// throws: a failed alert must not change the sign-in answer.
async function sendLockoutAlert(failedLoginCount) {
  try {
    const to = systemMailbox();
    if (!to) {
      logWithSource("User.lockoutAlert", new Error("SYSTEM_ADMIN_EMAIL or SMTP not configured; alert not sent"));
      return;
    }
    await sendEmail.sendSystemAdminEmail(to, lockoutAlertEmail(failedLoginCount));
  } catch (error) {
    logWithSource("User.lockoutAlert", error);
  }
}

// A wrong password (sign-in or change-password): atomic +1, lock at 5 for
// everyone but the system account, alert email every 5th for the system
// account. Never throws.
async function countFailedSignIn(req, user, room, isSystem) {
  try {
    const counted = await UserModelDef.incrementFailedLogin(user.tz, room);
    const failedCount = Number(counted?.result?.failedLoginCount) || 0;
    const { lockedAt, alertSystem } = afterFailureCount(counted?.result?.failedLoginCount, {
      isSystem,
      lockedAt: counted?.result?.lockedAt,
      now: new Date(),
    });
    // The count comes from an atomic increment, so exactly one request sees
    // each multiple of 5. Not awaited: SMTP must not delay the answer.
    if (alertSystem) {
      void sendLockoutAlert(counted?.result?.failedLoginCount);
      raiseAlert("systemLoginFailures", Number(counted?.result?.failedLoginCount) || 0);
    }
    if (lockedAt && !isSystem) {
      const locked = await UserModelDef.lockIfThresholdReached(user.tz, lockedAt, LOCK_THRESHOLD, room);
      // Only the request that actually set the lock records it.
      if (locked?.result) {
        await recordUser({ actor: { isSystem: true }, ip: req.ip }, "lock",
          { tz: user.tz, firstname: user.firstname, lastname: user.lastname, lockedAt: null },
          { tz: user.tz, firstname: user.firstname, lastname: user.lastname, lockedAt: locked.result.lockedAt ?? lockedAt });
        raiseAlert("accountLocked", alertPerson(user));
      }
    }
    // The system account is never locked, so it has no tries to count.
    return !isSystem && failedCount > 0 ? Math.max(0, LOCK_THRESHOLD - failedCount) : null;
  } catch (countError) {
    logWithSource("User.countFailedSignIn", countError);
    return null;
  }
}

const staleResponse = (res) =>
  res.status(401).json({ code: "TOKEN_STALE", message: "انتهت الجلسة، سجّل الدخول من جديد" });

// A full session (access token + refresh cookie) for a user in the active room.
// cv: the credentials this session stands on (Codex, 2026-11-28); after a
// password change, that change's own stamp, so a later reset ends it.
async function issueSession(res, user, req, cv = credentialStamp(user)) {
  const sid = newSessionId();
  const claims = { id: user._id?.toString?.() || String(user._id || ""), tz: user.tz, roles: user.roles || [], room: "active", sid, cv, ...(isHiddenUser(user) && { strong: true }) };
  const accessToken = signAccessToken(claims);
  const refreshToken = signRefreshToken(claims);
  await startSession(UserModelDef, user.tz, sha256(refreshToken), { sid, label: deviceLabel(req?.headers?.["user-agent"]) });
  setRefreshCookie(res, refreshToken);
  return { accessToken, expirationTime: computeAccessExpMsFromNow() };
}

/* ================= Constants ================= */
const ROOMS = ["active", "waiting", "noActive"];
// No "password": one's own password changes only through
// POST /api/auth/change-password (current password required).
const SELF_EDIT_FIELDS = new Set([
  "firstname", "lastname", "birth_date", "gender", "phone", "email",
  "city", "street", "photo",
]);
// What an administrator may change on an IT user below him (canEditDetails):
// the profile fields without the email (where his codes and resets go).
const DETAIL_FIELDS = new Set([...SELF_EDIT_FIELDS].filter((field) => field !== "email"));
const MAX_ATTEMPTS = 5;
const LOCK_MIN = 10;

/* ================= Helpers ================= */
const lockedResponse = (res) =>
  res.status(423).json({ code: "ACCOUNT_LOCKED", message: LOCKED_MESSAGE });

function sanitize(u) {
  if (!u) return u;
  const o = { ...u };
  delete o.password;
  delete o.refreshHash;
  delete o.refreshHashes;
  delete o.deviceTokens;
  delete o.resetOtpHash;
  delete o.tours;
  delete o.knownKeys;
  delete o.seenReleases;
  // IT-site passkeys (Entities/It/It.passkey.js) never leave the server.
  delete o.itPasskeys;
  delete o.systemPasskeys;
  // A staff user who plays football (owner, 2026-11-09): his Sport-app card
  // hash and passkeys (SportPortal.auth / SportPortal.passkey).
  delete o.sportCardHash;
  delete o.sportPasskeys;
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

function buildData(body = {}) {
  return {
    // Trimmed, so " 123" can never be stored next to (or as) "123".
    tz: body.tz == null ? undefined : String(body.tz).trim(),
    firstname: body.firstname,
    lastname: body.lastname,
    birth_date: toDate(body.birth_date) || null,
    gender: body.gender,
    phone: body.phone,
    email: body.email,
    city: body.city,
    street: body.street,
    password: body.password,
    main_lesson: body.main_lesson ?? null,
    storageFolder: body.storageFolder,
    // Kept only for actors holding files.manageAll (dropStorageUnlessAllowed).
    storagePermissions: body.storagePermissions,

    photo: body.photo,
    googleDrive: body.googleDrive,
  };
}

// Folder permissions follow the PATCH /storage-permissions rule.
function dropStorageUnlessAllowed(req, data) {
  if (!can(req.actor?.permissions, "files.manageAll")) delete data.storagePermissions;
  return data;
}

function removeEmpty(obj = {}) {
  const out = { ...obj };
  Object.keys(out).forEach((k) => {
    if (out[k] === undefined || out[k] === null || out[k] === "") {
      delete out[k];
    }
  });
  return out;
}

const isBcryptHash = (val) =>
  typeof val === "string" && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(val);

async function getUserInRoomByTz(tz, room) {
  try{
    const result = await UserModelDef.get({ tz }, room).catch(() => null);
    const result2 = await UserModelDef.get({ _id: tz }, room).catch(() => null);
    if (result?.success && Array.isArray(result.result) && result.result.length > 0) {
      return result.result[0];
    }
    if (result2?.success && Array.isArray(result2.result) && result2.result.length > 0) {
      return result2.result[0];
    }
    return null;
  } catch (error) {
    logWithSource("User.getUserInRoomByTz", error);
    return null;
  }
}

async function findUserAcrossRooms(tz) {
  for (const room of ROOMS) {
    const user = await getUserInRoomByTz(tz, room);
    if (user) return { user, room };
  }
  return { user: null, room: null };
}

// One person, one record: "012345674" and "12345674" are the same ID number,
// so existence checks ignore leading zeros on both sides (storage is unchanged).
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function sameTzFilter(tz) {
  const digits = String(tz ?? "").trim().replace(/^0+/, "");
  return { tz: { $regex: `^0*${escapeRegex(digits)}$` } };
}

// A failed read throws: treating it as "absent" would let a duplicate through.
async function tzExistsInRoom(tz, room) {
  const found = await UserModelDef.get(sameTzFilter(tz), room);
  return Boolean(found?.success && Array.isArray(found.result) && found.result.length > 0);
}

// The first room holding this ID number (any spelling), or null.
async function roomHoldingTz(tz) {
  for (const room of ROOMS) if (await tzExistsInRoom(tz, room)) return room;
  return null;
}

async function findUsersByEmail(email) {
  // Addresses are stored as typed, so a lowercase spelling has to be tried too.
  const spellings = [...new Set([email, email.toLowerCase()])];
  const matches = [];

  for (const spelling of spellings) {
    for (const room of ROOMS) {
      try {
        const result = await UserModelDef.get({ email: spelling }, room).catch(() => null);
        if (result?.success && Array.isArray(result.result)) {
          for (const user of result.result) matches.push({ user, room });
        }
      } catch (error) {
        logWithSource("User.findUsersByEmail", error);
      }
    }
    if (matches.length) break;
  }

  return matches;
}

async function verifyPasswordAndMaybeUpgrade(userDoc, room, inputPassword) {
  try {
    const stored = userDoc?.password;
    if (!stored || typeof stored !== "string") return { ok: false };

    // old bcrypt
    if (isBcryptHash(stored)) {
      const ok = await bcrypt.compare(inputPassword, stored);
      if (!ok) return { ok: false };

      try {
        const encPassword = encryptPassword(inputPassword);
        await UserModelDef.update(
          { tz: userDoc.tz },
          { password: encPassword },
          room
        );
        return { ok: true, upgraded: true };
      } catch (upgradeError) {
        // The password was correct; a failed re-save must not count as a failure.
        logWithSource("User.verifyPasswordAndMaybeUpgrade.upgrade", upgradeError);
        return { ok: true, upgraded: false };
      }
    }

    // new enc
    if (isEncrypted(stored)) {
      try {
        const plain = decryptPassword(stored);
        const ok = safeEqual(inputPassword, plain);
        return { ok };
      } catch {
        return { ok: false };
      }
    }

    return { ok: false };
  } catch (error) {
    logWithSource("User.verifyPasswordAndMaybeUpgrade", error);
    return { ok: false };
  }
}

/* ================= CRUD ================= */
const getAllU = async (req, res) => {
  try {
    const rooms =
      Array.isArray(req.body?.rooms) && req.body.rooms.length
        ? req.body.rooms
        : ROOMS;

    let users = [];

    // The rooms are read together (one round trip, not one per room).
    const wanted = rooms.filter((room) => ROOMS.includes(room));
    const results = await Promise.all(wanted.map((room) => UserModelDef.get({}, room)));

    wanted.forEach((room, i) => {
      const result = results[i];
      if (result?.success && Array.isArray(result.result)) {
        users = users.concat(
          // The system account is never listed.
          result.result.filter((u) => !hiddenFrom(req, u)).map((u) => ({
            ...sanitize(u),
            room,
          }))
        );
      }
    });

    return res.status(200).json({
      ok: true,
      users,
    });
  } catch (err) {
    logWithSource("User.getAllU", err);
    return res.status(500).json({
      ok: false,
      users: [],
      message: err.message,
    });
  }
};

const getOneU = async (req, res) => {
  try {
    const tzOrId = String(req.params.tz ?? "").trim();
    if (!tzOrId) {
      return res.status(400).json({ ok: false, message: "tz required" });
    }

    for (const room of ROOMS) {
      const result = await UserModelDef.get({ tz: tzOrId }, room).catch(() => null);
      const result2 = await UserModelDef.get({ _id: tzOrId }, room).catch(() => null);
      const found = [result, result2]
        .map((r) => (r?.success && Array.isArray(r.result) ? r.result[0] : null))
        .find(Boolean);
      if (found) {
        // The system account answers as missing to everyone but itself.
        if (hiddenFrom(req, found) && !isSelfTz(req, found.tz)) break;
        const user = sanitize(found);
        // Tours can only be reset on an active account, so only it gets the summary.
        if (
          room === "active"
          && can(req.actor?.permissions, "users.edit")
          && canManageTarget(req.actor, found)
          && !isSystemUser(found)
        ) {
          user.tourSummary = tourSummary(found.tours || {});
        }
        return res.status(200).json({ ok: true, user, room });
      }
    }

    return res.status(404).json({
      ok: false,
      message: "غير موجود",
    });
  } catch (err) {
    logWithSource("User.getOneU", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  }
};

// A first role for a user who has none (approval, or a new account). A role
// manager (or the system) follows the PUT /:tz/role rule; otherwise the actor
// needs `gateKey` and may give only a role ranked strictly below his own whose
// every default leaf he holds.
function canGiveFirstRole(actor, target, role, gateKey) {
  if (canAssignRole(actor, target, role)) return true;
  if (resolveRole(target)) return false;
  const held = actor?.permissions;
  if (!can(held, gateKey) || !canManageTarget(actor, target)) return false;
  const actorRank = ROLE_RANK[resolveRole(actor)] || 0;
  if (!(ROLE_RANK[role] < actorRank)) return false;
  for (const leaf of roleDefaults(role)) if (!held.has(leaf)) return false;
  return true;
}

const postU = async (req, res) => {
  try {
    const model = dropStorageUnlessAllowed(req, buildData(req.body));
    const tzProblem = newTzProblem(model.tz);
    if (tzProblem === "INVALID_TZ") {
      return res.status(400).json({ ok: false, code: "INVALID_TZ", message: "رقم الهوية غير صالح" });
    }
    if (tzProblem) return res.status(409).json({ ok: false, message: "المستخدم مسجّل مسبقًا" });

    // A role on creation follows the approval rule (canGiveFirstRole), with
    // the new user as a rank-0, non-system target. Grants are set later,
    // through PUT /:tz/permissions.
    const body = req.body || {};
    const submitted = [body.role, ...(Array.isArray(body.roles) ? body.roles : [])]
      .filter((r) => !(r == null || (typeof r === "string" && r.trim() === "")));
    if (submitted.some((r) => !normalizeRole(r))) return invalid(res, "UNKNOWN_ROLE");
    const role = resolveRole({ roles: submitted });
    if (role && !canGiveFirstRole(req.actor, {}, role, "users.create")) return forbidden(res);
    Object.assign(model, { role: role || null, roles: role ? [role] : [], permissionGrants: [], permissionRevokes: [], mustChangePassword: true });

    const room = req.body?.room && ROOMS.includes(req.body.room)
      ? req.body.room
      : "active";
    deriveServerFields(model);

    if (!model.tz || !model.password) {
      return res.status(400).json({
        ok: false,
        message: "tz and password are required",
      });
    }

    const existingRoom = await roomHoldingTz(model.tz);
    if (existingRoom) {
      return res.status(409).json({
        ok: false,
        message: existingRoom === "waiting" ? "المستخدم بانتظار موافقة الإدارة." : "المستخدم موجود",
      });
    }

    // What the form asks for. Email stays optional: without one, "forgot
    // password" cannot reach the person and an administrator resets it.
    if (!role || !String(model.firstname || "").trim() || !String(model.lastname || "").trim() || !String(model.phone || "").trim()) {
      return invalid(res, "MISSING_FIELDS");
    }

    const created = await UserModelDef.create(model, room);
    await recordUser(req, "create", null, { ...(created?.result || model), room });
    if (role === "ادارة") raiseAlert("adminAdded", alertPerson(model));
    notifyChange("user", created?.result?._id);
    if (room === "active") {
      await safeEnsureStorageFolder(model);
    }

    return res.status(201).json({
      ok: true,
      created,
    });
  } catch (err) {
    // The unique tz index refused a save of the same moment (utils/tzUnique).
    if (isDuplicateKey(err)) return res.status(409).json({ ok: false, code: "TZ_EXISTS", message: "المستخدم مسجّل مسبقًا" });
    logWithSource("User.postU", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  }
};

// A student becomes staff (services/staffConversion, owner 2026-11-19): the
// account is made from the student's own details, with the _id chosen in the
// "prepared" phase, so a retry finds the same account instead of making a
// second one. Answers {} when the account exists, or { status, body, clear }.
async function createUserFromStudent({ student, conv, body = {}, req }) {
  const userId = String(conv.userId);
  for (const room of ROOMS) {
    const found = await UserModelDef.get({ _id: userId }, room);
    if (found?.success === false) throw new Error("user lookup failed");
    const same = (found?.result || [])[0];
    if (same && String(same.fromStudentId || "") === String(student._id)) return {};
  }
  const tz = String(student.tz ?? "").trim();
  const tzProblem = newTzProblem(tz);
  if (tzProblem) return { status: 400, clear: true, body: { ok: false, code: "INVALID_TZ", message: "رقم هوية الطالب غير صالح لحساب طاقم" } };
  if (await roomHoldingTz(tz)) return { status: 409, clear: true, body: { ok: false, code: "TZ_EXISTS", message: "رقم الهوية مسجّل مسبقًا في الطاقم" } };
  const role = conv.role;
  const model = {
    _id: userId,
    tz,
    firstname: student.firstname || "",
    lastname: student.lastname || "",
    birth_date: student.birth_date || null,
    gender: student.gender || "",
    phone: String(body.phone || student.phone || "").trim(),
    email: String(body.email || student.email || "").trim() || undefined,
    city: student.city || "",
    street: student.street || "",
    password: String(body.password || ""),
    role, roles: [role], permissionGrants: [], permissionRevokes: [], mustChangePassword: true,
    fromStudentId: String(student._id),
  };
  if (!model.email) delete model.email;
  deriveServerFields(model);
  try {
    const created = await UserModelDef.create(model, "active");
    await recordUser(req, "create", null, { ...(created?.result || model), room: "active" });
    notifyChange("user", userId);
    await safeEnsureStorageFolder(model);
    return {};
  } catch (err) {
    if (isDuplicateKey(err)) {
      const again = await UserModelDef.get({ _id: userId }, "active");
      if ((again?.result || []).some((u) => String(u.fromStudentId || "") === String(student._id))) return {};
      return { status: 409, clear: true, body: { ok: false, code: "TZ_EXISTS", message: "رقم الهوية مسجّل مسبقًا في الطاقم" } };
    }
    throw err;
  }
}

// The staff account holding this ID number (any spelling), with its room, or
// null (owner, 2026-11-26: a student with the ID number of existing staff is
// linked to that account). A failed read throws.
async function findStaffByTz(tz) {
  for (const room of ROOMS) {
    const found = await UserModelDef.get(sameTzFilter(tz), room);
    if (!found || found.success === false) throw new Error("user lookup failed");
    const user = (found.result || [])[0];
    if (user) return { user, room };
  }
  return null;
}

// Links the student to the existing staff account chosen when the conversion
// started (conv.userId): checked again here (still active, same ID number, not
// linked to another student), then marked with fromStudentId. Its role and
// details are not touched. Answers {} or { status, body, clear }.
async function linkUserToStudent({ student, conv, req }) {
  const userId = String(conv.userId);
  const digits = (v) => String(v ?? "").trim().replace(/^0+/, "");
  const refuse = (code, message) => ({ status: 409, clear: true, body: { ok: false, code, message } });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const found = await UserModelDef.get({ _id: userId }, "active");
    if (!found || found.success === false) throw new Error("user lookup failed");
    const user = (found.result || [])[0];
    if (!user) return refuse("STAFF_NOT_ACTIVE", "حساب الطاقم بنفس رقم الهوية لم يعد فعّالًا، لم يتغير شيء");
    if (digits(user.tz) !== digits(student.tz)) return refuse("TZ_CHANGED", "رقم الهوية في حساب الطاقم تغيّر، لم يتغير شيء");
    if (String(user.fromStudentId || "") === String(student._id)) return {};
    if (user.fromStudentId) return refuse("LINKED_ELSEWHERE", "حساب الطاقم بنفس رقم الهوية مرتبط بطالب آخر");
    const patch = { fromStudentId: String(student._id), updatedAt: nextStamp(user) };
    const written = await UserModelDef.updateExisting(sameVersion({ _id: userId }, user), patch, "active");
    if (written?.result) {
      await recordUser(req, "update", user, { ...user, ...patch, room: "active" });
      notifyChange("user", userId);
      return {};
    }
  }
  throw new Error("user kept changing");
}

// The student's photo copied to a new file for the staff account, never the
// same file: replacing either one later never removes the other.
// keepExisting (a student linked to an account that was already there): the
// account's own photo stays; the student's is copied only when it has none.
async function copyStudentPhotoToUser({ student, userId, keepExisting = false }) {
  if (!student?.photo) return;
  if (keepExisting) {
    const found = await UserModelDef.get({ _id: String(userId) }, "active");
    if (found?.success === false) throw new Error("user lookup failed");
    if ((found?.result || [])[0]?.photo) return;
  }
  const drive = require("../../services/googleDrive.service");
  const fileId = drive.extractFileId(student.photo);
  if (!fileId) return;
  const stream = await drive.downloadStream(fileId);
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const info = await drive.getFileInfo(fileId).catch(() => ({}));
  const file = { buffer: Buffer.concat(chunks), originalname: info?.name || "photo.jpg", mimetype: info?.mimeType || "image/jpeg" };
  const uploaded = await handleUpload(file, UserModelDef.dbName, UserModelDef.collections.active, student.tz);
  if (!uploaded?.secure_url) throw new Error("photo upload failed");
  await UserModelDef.updateExisting({ _id: String(userId) }, { photo: uploaded.secure_url, updatedAt: new Date() }, "active");
  passportPhotoJob.schedule(uploaded.secure_url);
}

// The first sign-in details of an IT user made on the IT site. No ID number in it.
function newItUserEmail({ name, password, itHost }) {
  const subject = "حسابك في قسم IT - جمعية تمهيد";
  const text = [
    `مرحبًا ${name}،`,
    "",
    "أُنشئ لك حساب في موقع قسم IT في جمعية تمهيد.",
    `كلمة المرور المؤقتة: ${password}`,
    "",
    `الدخول: ${itHost ? `https://${itHost}` : "موقع قسم IT"} برقم هويتك وكلمة المرور هذه، ثم الرمز الذي يصل إلى هذا البريد.`,
    "بعد الدخول الأول يُطلب منك اختيار كلمة مرور جديدة.",
    "",
    "إن لم تطلب هذا الحساب، تجاهل هذه الرسالة.",
  ].join("\n");
  return { subject, text, html: `<pre style="font-family:Arial" dir="rtl">${text}</pre>` };
}

// POST /api/it/members (any IT user, owner 2026-11-03): a brand-new user who
// is IT from the start, in the active room, with an everyday role or none.
// The password is a temporary one sent only to the user's own (real) email;
// it is never shown on any screen. Once made, he is an IT user like any
// other: only the system account manages him (canManageTarget).
const createItUser = async (req, res) => {
  try {
    const body = req.body || {};
    const tz = body.tz == null ? "" : String(body.tz).trim();
    const firstname = typeof body.firstname === "string" ? body.firstname.trim() : "";
    const lastname = typeof body.lastname === "string" ? body.lastname.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    if (newTzProblem(tz)) return invalid(res, "INVALID_TZ");
    if (!firstname || !lastname) return invalid(res, "NAME_REQUIRED");
    if (!hasRealEmail({ email })) return invalid(res, "NO_REAL_EMAIL");
    const wanted = body.role == null || (typeof body.role === "string" && body.role.trim() === "") ? null : body.role;
    const role = wanted == null ? null : normalizeRole(wanted);
    if (wanted != null && !role) return invalid(res, "UNKNOWN_ROLE");
    if (await roomHoldingTz(tz)) return res.status(409).json({ ok: false, code: "TZ_EXISTS", message: "المستخدم مسجّل مسبقًا" });

    // Digits only, for the first sign-in; changed right after it (mustChangePassword).
    const password = generateTempDigits();
    const model = deriveServerFields({
      tz, firstname, lastname, email,
      phone: typeof body.phone === "string" ? body.phone.trim() : "",
      password,
      role, roles: role ? [role] : [],
      permissionGrants: [], permissionRevokes: [],
      isIT: true, itSince: new Date(), itBlockedAt: null,
      mustChangePassword: true,
      updatedAt: new Date(),
      ...editorStamp(req),
    });
    const created = await UserModelDef.create(model, "active");
    const { password: _secret, ...shown } = model;
    await recordUser(req, "create", null, { ...(created?.result || shown), password: undefined, room: "active" });
    notifyChange("user", created?.result?._id);
    // No folder for one with no role: its name is his ID number.
    if (resolveRole(model)) await safeEnsureStorageFolder(model);

    // Not awaited: SMTP must not delay or change the answer.
    Promise.resolve()
      .then(() => sendEmail.sendAccountEmail(email, newItUserEmail({
        name: `${firstname} ${lastname}`, password, itHost: process.env.IT_HOST,
      })))
      .catch((e) => logWithSource("User.createItUser.email", e));

    return res.status(201).json({ ok: true, member: { tz, firstname, lastname, role } });
  } catch (err) {
    if (isDuplicateKey(err)) return res.status(409).json({ ok: false, code: "TZ_EXISTS", message: "المستخدم مسجّل مسبقًا" });
    logWithSource("User.createItUser", err);
    return res.status(500).json({ ok: false, message: "حدث خطأ غير متوقع، حاول مرة أخرى" });
  }
};

const putU = async (req, res) => {
  try {
    const tz = String(req.params.tz ?? "").trim();
    if (!tz) {
      return res.status(400).json({ ok: false, message: "tz required" });
    }

    // Editing oneself is limited to profile fields, whatever one's permissions:
    // nobody manages their own account's authority.
    const isSelf = isSelfTz(req, tz);
    const isAdmin = !isSelf && can(req.actor?.permissions, "users.edit");
    if (!isAdmin && !isSelf) return forbidden(res);

    const room = isAdmin && req.body?.room && ROOMS.includes(req.body.room)
      ? req.body.room
      : "active";

    const newData = stripServerOwned(removeEmpty(buildData(req.body)));
    // Email is optional: an empty one is a request to remove it. The checks below still apply.
    if (typeof req.body?.email === "string" && !req.body.email.trim()) newData.email = "";
    let existing = null;
    if (!isAdmin) {
      // The profile form sends back account metadata from getMe. Only editable
      // profile fields may reach storage; authority and session state are server-owned.
      for (const field of Object.keys(newData)) {
        if (!SELF_EDIT_FIELDS.has(field)) delete newData[field];
      }
      // The system account's mail goes to SYSTEM_ADMIN_EMAIL only; its stored
      // email is not editable.
      if ((req.actor?.isSystem && req.actor.hidden !== true) || isSystemTz(tz)) delete newData.email;
      existing = await getUserInRoomByTz(tz, room);
    } else {
      dropStorageUnlessAllowed(req, newData);
      existing = await getUserInRoomByTz(tz, room);
      if (!existing || hiddenFrom(req, existing)) return notFound(res);
      if (!canEditDetails(req.actor, existing)) return forbidden(res);
      // An IT user below the actor: his personal details only.
      if (!canManageTarget(req.actor, existing)) {
        for (const field of Object.keys(newData)) {
          if (!DETAIL_FIELDS.has(field)) delete newData[field];
        }
      }
      // Another user's password, or the email a password reset is sent to:
      // only where the actor may reset that user's password (lower rank, not IT).
      if (!canResetPassword(req.actor, existing)) {
        delete newData.password;
        delete newData.email;
      }
    }
    // The URL may name the user by _id; the update (which upserts) goes by the
    // stored tz, so it never creates a stray record.
    if (!existing) return notFound(res);
    // A password set for another user (users.resetPassword) ends their sessions.
    if (isAdmin && newData.password) newData.passwordChangedAt = new Date();

    const stale = checkVersion(existing, req, sanitize);
    if (stale) return res.status(409).json(stale);
    newData.updatedAt = new Date();
    Object.assign(newData, editorStamp(req));
    // Written only if nobody saved since `existing` was read.
    const updated = await UserModelDef.updateExisting(sameVersion({ tz: existing.tz }, existing), newData, room);
    if (!updated?.result) return res.status(409).json(await raceLost(() => UserModelDef.get({ tz: existing.tz }, room), sanitize));
    await recordUser(req, userEditAction(existing, newData), existing, { ...(existing || { tz }), ...newData });
    notifyChange("user", existing._id);

    return res.status(200).json({
      ok: true,
      updated,
    });
  } catch (err) {
    logWithSource("User.putU", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  }
};

const updateStoragePermissions = async (req, res) => {
  try {
    const tz = String(req.params.tz ?? "").trim();
    if (!tz) {
      return res.status(400).json({ ok: false, message: "tz required" });
    }

    const permissions = req.body?.storagePermissions || req.body || {};
    const cleanPermissions = {
      view: Array.isArray(permissions.view) ? permissions.view : [],
      create: Array.isArray(permissions.create) ? permissions.create : [],
      update: Array.isArray(permissions.update) ? permissions.update : [],
      delete: Array.isArray(permissions.delete) ? permissions.delete : [],
    };

    const existing = await getUserInRoomByTz(tz, "active");
    if (!existing || hiddenFrom(req, existing) || isSystemTz(tz)) return notFound(res);
    if (!canManageTarget(req.actor, existing)) return forbidden(res);

    const stale = checkVersion(existing, req, sanitize);
    if (stale) return res.status(409).json(stale);
    const updated = await UserModelDef.updateExisting(
      sameVersion({ tz: existing.tz }, existing),
      { storagePermissions: cleanPermissions, updatedAt: new Date(), ...editorStamp(req) },
      "active"
    );
    if (!updated?.result) return res.status(409).json(await raceLost(() => UserModelDef.get({ tz: existing.tz }, "active"), sanitize));
    await recordUser(req, "permission_change", existing, { ...existing, storagePermissions: cleanPermissions });
    notifyChange("user", existing._id);

    return res.status(200).json({
      ok: true,
      storagePermissions: cleanPermissions,
      updated,
    });
  } catch (err) {
    logWithSource("User.updateStoragePermissions", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  }
};

// A deleted record's alerts go with it (owner, 2026-11-02). Never fatal.
const forgetAlerts = (kind, id) => Promise.resolve()
  .then(() => require("../../services/recordAlerts").forget(kind, id))
  .catch((err) => logWithSource("User.forgetAlerts", err));

const deleteU = async (req, res) => {
  try {
    const tz = String(req.params.tz ?? "").trim();
    if (!tz) {
      return res.status(400).json({ ok: false, message: "tz is required" });
    }

    // The route is DELETE /user/:tz/:from, so the room arrives as a path
    // parameter. An unknown room is refused rather than defaulting to "active",
    // which silently left waiting/disabled users in place.
    const room = String(req.params.from ?? req.query?.from ?? req.body?.from ?? "active").trim();
    if (!ROOMS.includes(room)) {
      return res.status(400).json({ ok: false, message: "room must be active, waiting or noActive" });
    }

    const existing = await getUserInRoomByTz(tz, room);
    if (!existing || hiddenFrom(req, existing)) return notFound(res);
    if (!canManageTarget(req.actor, existing)) return forbidden(res);

    const stale = checkVersion(existing, req, sanitize);
    if (stale) return res.status(409).json(stale);
    // The recycle bin (owner, 2026-11-16): kept 30 days, then deleted for good.
    const trashId = await recycleBin().put("user", {
      refId: existing._id, label: userLabel(existing), data: existing, extras: { room }, actor: req.actor,
    });
    const deleted = await UserModelDef.delete(sameVersion({ tz: existing.tz }, existing), room);
    if (!deleted?.result?.deletedCount) {
      await recycleBin().drop(trashId);
      return res.status(409).json(await raceLost(() => UserModelDef.get({ tz: existing.tz }, room), sanitize));
    }
    await recordUser(req, "delete", { ...existing, room }, null);
    notifyChange("user", existing._id);
    await forgetAlerts("user", existing.tz);

    return res.status(200).json({
      ok: true,
      deleted,
      trashId,
    });
  } catch (err) {
    logWithSource("User.deleteU", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  }
};

/* ================= register ================= */
const register = async (req, res) => {
  try {
    // Self-registration grants nothing: the role is chosen on approval.
    const model = buildData(req.body);
    delete model.storagePermissions;
    model.roles = [];
    model.role = null;
    const room = "waiting";
    deriveServerFields(model);

    const tzProblem = newTzProblem(model.tz);
    if (tzProblem === "INVALID_TZ") {
      return res.status(400).json({ code: "INVALID_TZ", message: "رقم الهوية غير صالح" });
    }
    if (tzProblem) return res.status(400).json({ message: "المستخدم مسجّل مسبقًا" });

    if (!model.password) {
      return res.status(400).json({ message: "tz/password required" });
    }

    let existingRoom;
    try {
      existingRoom = await roomHoldingTz(model.tz);
    } catch (error) {
      // Unknown is not "absent": never register on a failed check.
      logWithSource("User.register.roomHoldingTz", error);
      return res.status(500).json({ message: "حدث خطأ في الخادم." });
    }
    if (existingRoom) {
      return res.status(400).json({
        message: existingRoom === "waiting" ? "المستخدم بانتظار موافقة الإدارة." : "المستخدم موجود",
      });
    }

    const created = await UserModelDef.create(model, room);
    notifyChange("user", created?.result?._id);
    if (room === "active") {
      await safeEnsureStorageFolder(model);
    } else {
      raiseAlert("userWaiting", alertPerson(model));
    }

    await safeNotify({
      toRoles: ["ادارة"],
      module: "USERS",
      action: room === "active" ? "REGISTER_ACTIVE" : "REGISTER_WAITING",
      title: room === "active" ? "تسجيل مستخدم (فعّال)" : "طلب تسجيل جديد",
      message:
        room === "active"
          ? `تم تسجيل مستخدم جديد بشكل فعّال: ${model.firstname || ""} ${model.lastname || ""} (${model.tz})`
          : `مستخدم جديد دخل غرفة الانتظار: ${model.firstname || ""} ${model.lastname || ""} (${model.tz})`,
      meta: { tz: model.tz, room },
      createdBy: null,
    });

    return res.status(200).json({
      message:
        room === "active"
          ? "تم تسجيل المستخدم بنجاح"
          : "تم استلام طلب التسجيل، وهو بانتظار موافقة الإدارة.",
      created,
    });
  } catch (error) {
    if (isDuplicateKey(error)) return res.status(400).json({ message: "المستخدم موجود" });
    logWithSource("User.register", error);
    return res.status(400).json({ message: error.message });
  }
};

/* ================= finishSignIn ================= */
// The everyday sign-in answer once the password step is done: by the password
// (login) or by a one-time pass from the IT site (signInWithoutPassword).
//
// cv (Codex, 2026-11-28): the credentials the password step checked
// (utils/systemPassword credentialStamp, read before the check). Every token
// carries it, so a password changed during the check ends the session at its
// first use. Without one (a code or passkey step) the account as read now.
// The failure count is reset only while the account is still unlocked: a lock
// set by another request meanwhile stands and the sign-in is refused.
const finishSignIn = async (req, res, user, room, isSystem, { cv } = {}) => {
  const checked = typeof cv === "number" && Number.isFinite(cv) ? cv : credentialStamp(user);
  const cleared = await UserModelDef.clearFailuresIfUnlocked(user.tz, "active");
  if (!cleared?.result) return lockedResponse(res);

  // Expired system password: a short token that only change-password
  // accepts, no refresh cookie, and any older refresh token is revoked.
  if (mustChangePassword(user, { isSystem, now: new Date() })) {
    const scopedToken = signAccessToken({
      id: user._id?.toString?.() || String(user._id || ""),
      tz: user.tz,
      roles: user.roles || [],
      room,
      scope: PASSWORD_CHANGE_SCOPE,
      cv: checked,
    }, { expiresInSec: PASSWORD_CHANGE_TOKEN_TTL_SEC });
    await UserModelDef.update({ tz: user.tz }, endAllSessions(), "active");
    return res.status(200).json({ ok: true, mustChangePassword: true, accessToken: scopedToken });
  }

  // This device's session id, kept across its refreshes ("my devices").
  const sid = newSessionId();
  const accessToken = signAccessToken({
    id: user._id?.toString?.() || String(user._id || ""),
    tz: user.tz,
    roles: user.roles || [],
    room,
    sid,
    cv: checked,
    ...(isHiddenUser(user) && { strong: true }),
  });

  const refreshToken = signRefreshToken({
    id: user._id?.toString?.() || String(user._id || ""),
    tz: user.tz,
    roles: user.roles || [],
    room,
    sid,
    cv: checked,
    ...(isHiddenUser(user) && { strong: true }),
  });
  
  const normalizedStorageFolder = user.storageFolder || buildUserStorageFolder(user);

  if (!user.storageFolder) {
    await UserModelDef.update({ tz: user.tz }, { storageFolder: normalizedStorageFolder }, "active");
  }
  // One more signed-in device; the account's other sessions keep working.
  await startSession(UserModelDef, user.tz, sha256(refreshToken), { sid, label: deviceLabel(req.headers?.["user-agent"]) });

  setRefreshCookie(res, refreshToken);
  // The file storage service is a separate server: signing in does not wait
  // for it (owner, 2026-11-02: a slow storage service made every sign-in
  // slow). The folder and the shared-file permissions follow right after.
  const stored = { ...user, storageFolder: normalizedStorageFolder };
  // No folder for a hidden IT user: it would show his name.
  if (!isHiddenIt(user)) safeEnsureStorageFolder(stored).then(() => safeSyncStoragePermissions(stored));

  return res.status(200).json({
    ok: true,
    accessToken,
    expirationTime: computeAccessExpMsFromNow(),
    user: isHiddenUser(user) ? { ...sanitize(user), isSystem: true } : sanitize(user),
  });
};

// A one-time pass from the IT site (Entities/It/sitePass.js) stands in for the
// password; the lockout still applies. user is from the active room.
// opts.cv: the credentials the pass was bound to (sitePass.js).
const signInWithoutPassword = async (req, res, user, room = "active", opts = {}) => {
  try {
    const isSystem = isSystemTz(user.tz, process.env.SYSTEM_ADMIN_TZ);
    if (isLocked(user, { isSystem })) return lockedResponse(res);
    return await finishSignIn(req, res, user, room, isSystem, opts);
  } catch (error) {
    logWithSource("User.signInWithoutPassword", error);
    return res.status(500).json({ code: "SERVER_ERROR", message: error.message });
  }
};

/* ================= the email code (hidden IT users, the system account) ================= */
const IT_BLOCKED_BODY = { code: "IT_BLOCKED", message: "حساب IT هذا محظور. للتفاصيل، تواصل مع مسؤول النظام." };
const USE_PASSKEY_BODY = { code: "USE_PASSKEY", message: "لا يوجد بريد إلكتروني صالح لهذا الحساب. سجّل الدخول بالبصمة أو الوجه." };
const TOO_MANY_CODES_BODY = { code: "TOO_MANY_CODES", message: "محاولات كثيرة. حاول مرة أخرى بعد قليل." };
const BAD_CODE_BODY = { code: "BAD_CODE", message: "الرمز غير صحيح أو انتهت صلاحيته" };
// Loaded on use: a sign-in without a code step never needs it.
const signInCode = () => require("./SystemCode.auth").systemCode();
const isBlockedHidden = (user) => !isSystemUser(user) && !isHiddenIt(user);

// cv: the credentials the password step checked, kept in the ticket.
const askSignInCode = async (res, user, isSystem, cv) => {
  if (!isSystem && isBlockedHidden(user)) return res.status(403).json(IT_BLOCKED_BODY);
  const outcome = await signInCode().send(user);
  if (outcome === "NO_EMAIL") return res.status(403).json(USE_PASSKEY_BODY);
  if (outcome !== "sent") return res.status(429).json(TOO_MANY_CODES_BODY);
  // The ticket proves the password step: without it nobody can use up the tries.
  return res.status(200).json({ ok: true, codeRequired: true, tz: user.tz, ticket: signInCode().ticketFor(user.tz, cv) });
};

// POST /api/auth/login-code { tz, code }: the second step, then the sign-in answer.
const loginWithCode = async (req, res) => {
  try {
    const tz = String(req.body?.tz ?? "").trim();
    if (!tz || !signInCode().ticketOk(tz, req.body?.ticket)) return res.status(400).json(BAD_CODE_BODY);
    const user = await getUserInRoomByTz(tz, "active");
    if (!user || !isHiddenUser(user)) return res.status(400).json(BAD_CODE_BODY);
    const isSystem = isSystemTz(user.tz, process.env.SYSTEM_ADMIN_TZ);
    // The same answer as for anyone else: this route reveals nothing.
    if (isLocked(user, { isSystem }) || (!isSystem && isBlockedHidden(user))) return res.status(400).json(BAD_CODE_BODY);

    const outcome = await signInCode().check(tz, req.body?.code);
    if (outcome === "wrong") await countFailedSignIn(req, user, "active", isSystem);
    if (outcome !== "ok") return res.status(400).json(BAD_CODE_BODY);
    // The password changed after the password step (Codex, 2026-11-28).
    const cv = signInCode().ticketCv(tz, req.body?.ticket);
    if (cv !== null && credentialStamp(user) > cv) return res.status(400).json(BAD_CODE_BODY);
    return await finishSignIn(req, res, user, "active", isSystem, cv === null ? {} : { cv });
  } catch (error) {
    logWithSource("User.loginWithCode", error);
    return res.status(500).json({ code: "SERVER_ERROR", message: "حدث خطأ في الخادم." });
  }
};

/* ================= login ================= */
const login = async (req, res) => {
  const { tz, password } = req.body || {};
  try {
    if (!tz || !password) {
      return res.status(400).json({
        code: "BAD_INPUT",
        message: "يُرجى إدخال رقم الهوية وكلمة المرور.",
      });
    }

    const identifier = String(tz).trim();
    let { user, room } = await findUserAcrossRooms(identifier);

    if (!user && identifier.includes("@")) {
      // Email is a secondary way in. The user model defaults email to a shared
      // placeholder and enforces no uniqueness, so only an unambiguous match
      // may stand in for the ID number.
      const matches = await findUsersByEmail(identifier);
      if (matches.length === 1) ({ user, room } = matches[0]);
    }

    if (!user) {
      return res.status(401).json({
        code: "INVALID_CREDENTIALS",
        message: "رقم الهوية أو كلمة المرور غير صحيحة.",
      });
    }

    if (room === "waiting") {
      return res.status(403).json({
        code: "IN_WAITING_ROOM",
        message: "حسابك بانتظار موافقة إدارة الجمعية.",
      });
    }

    if (room === "noActive") {
      return res.status(403).json({
        code: "NO_ACTIVE",
        message: "تم إيقاف حسابك. للتفاصيل، تواصل مع الجمعية.",
      });
    }

    const isSystem = isSystemTz(user.tz, process.env.SYSTEM_ADMIN_TZ);

    // A locked account is refused before the password is even checked.
    if (isLocked(user, { isSystem })) {
      return lockedResponse(res);
    }

    // The credentials this sign-in checks (cv, finishSignIn).
    const cv = credentialStamp(user);
    const { ok } = await verifyPasswordAndMaybeUpgrade(user, room, password);

    if (!ok) {
      const left = await countFailedSignIn(req, user, room, isSystem);
      // The attempt that reaches the threshold is told at once that the account is locked.
      if (left === 0) return lockedResponse(res);
      return res.status(401).json({
        code: "INVALID_CREDENTIALS",
        message: left === null ? "رقم الهوية أو كلمة المرور غير صحيحة." : attemptsLeftMessage(left),
        ...(left === null ? {} : { attemptsLeft: left }),
      });
    }

    // A password alone does not open System for those who work there unseen.
    if ((isSystem || isHiddenUser(user)) && !mustChangePassword(user, { isSystem, now: new Date() })) {
      return await askSignInCode(res, user, isSystem, cv);
    }

    return await finishSignIn(req, res, user, room, isSystem, { cv });
  } catch (error) {
    logWithSource("User.login", error);
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: error.message,
    });
  }
};

/* ================= refreshAccessToken ================= */
const refreshAccessToken = async (req, res) => {
  try {
    const token = req.cookies?.refresh;
    if (!token) {
      return res.status(401).json({
        code: "NO_REFRESH",
        message: "Missing refresh cookie",
      });
    }

    const payload = jwt.verify(token, process.env.JWT_REFRESH_SECRET, {
      algorithms: ["HS256"],
      clockTolerance: 5,
    });

    const user = await getUserInRoomByTz(payload.tz, "active");
    if (!user) {
      return res.status(401).json({
        code: "USER_NOT_FOUND",
        message: "لا يوجد حساب بهذا الرقم.",
      });
    }

    const oldHash = sha256(token);
    if (!sessionMatches(user, oldHash)) {
      return res.status(401).json({
        code: "REFRESH_MISMATCH",
        message: "Refresh not valid",
      });
    }

    // A refresh token signed before the last password change or recovery.
    if (tokenIsStale(payload.iat, user, payload.cv)) {
      clearRefreshCookie(res);
      return staleResponse(res);
    }

    // A session older than the system password's 30 days cannot be extended.
    if (mustChangePassword(user, { isSystem: isSystemTz(user.tz, process.env.SYSTEM_ADMIN_TZ), now: new Date() })) {
      clearRefreshCookie(res);
      return res.status(403).json({ code: "PASSWORD_CHANGE_REQUIRED", message: "يجب تغيير كلمة المرور أولًا" });
    }

    // The device keeps its session id; a token from before ids gets one now.
    const sid = (user.deviceTokens || []).find((d) => d.hash === oldHash)?.sid || newSessionId();
    const newRefresh = signRefreshToken({
      id: user._id?.toString?.() || String(user._id || ""),
      tz: user.tz,
      roles: user.roles || [],
      room: "active",
      sid,
      ...(typeof payload.cv === "number" && { cv: payload.cv }),
      ...(payload.strong === true && { strong: true }),
    });

    // Only this device's token is replaced.
    await rotateSession(UserModelDef, user, oldHash, sha256(newRefresh), { sid, label: deviceLabel(req.headers?.["user-agent"]) });

    setRefreshCookie(res, newRefresh);

    const accessToken = signAccessToken({
      id: user._id?.toString?.() || String(user._id || ""),
      tz: user.tz,
      roles: user.roles || [],
      room: "active",
      sid,
      ...(typeof payload.cv === "number" && { cv: payload.cv }),
      ...(payload.strong === true && { strong: true }),
    });

    return res.status(200).json({
      ok: true,
      accessToken,
      expirationTime: computeAccessExpMsFromNow(),
    });
  } catch (err) {
    logWithSource("User.refreshAccessToken", err);

    if (err.name === "TokenExpiredError") {
      return res.status(401).json({
        code: "REFRESH_EXPIRED",
        message: "Refresh expired",
      });
    }

    return res.status(401).json({
      code: "REFRESH_FAILED",
      message: "Refresh failed",
    });
  }
};

/* ================= logout ================= */
const logout = async (req, res) => {
  try {
    const token = req.cookies?.refresh;
    if (token) {
      try {
        const payload = jwt.verify(token, process.env.JWT_REFRESH_SECRET);
        // Signs out this device only.
        await endSession(UserModelDef, payload.tz, sha256(token));
      } catch {}
    }

    clearRefreshCookie(res);
    return res.status(200).json({ ok: true });
  } catch (err) {
    logWithSource("User.logout", err);
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: err.message,
    });
  }
};

/* ================= getme ================= */
const getme = async (req, res) => {
  try {
    const tz = req.user?.tz;
    if (!tz) {
      return res.status(401).json({ code: "USER_NOT_FOUND" });
    }

    const user = await getUserInRoomByTz(tz, "active");
    if (!user) {
      return res.status(401).json({ code: "USER_NOT_FOUND" });
    }
    if (tokenIsStale(req.user?.iat, user, req.user?.cv) || sessionEnded(req.user?.sid, user)) return staleResponse(res);

    // A session from a password alone does not count for those who work unseen.
    if (isHiddenUser(user) && !req.user?.scope && req.user?.strong !== true) return staleResponse(res);

    // The app shows and hides features from these; the server still checks
    // every request.
    const hidden = isHiddenIt(user);
    const isSystem = isSystemTz(user.tz) || hidden;
    const permissions = effectivePermissions(user, { isSystem });
    return res.status(200).json({
      ok: true,
      user: sanitize(user),
      role: resolveRole(user),
      permissions: [...permissions],
      // Present only for the system account, so the app can offer every role.
      ...(isSystem && { isSystem: true }),
      adminPowers: hidden || isAdminWithPowers(user),
      // Whether the account already has a System passkey, so the app stops
      // offering one after a sign-out cleared the device's memory of it.
      hasPasskey: Array.isArray(user.systemPasskeys) && user.systemPasskeys.length > 0,
    });
  } catch (err) {
    logWithSource("User.getme", err);
    return res.status(500).json({
      code: "SERVER_ERROR",
      message: err.message,
    });
  }
};


/* ================= forgotPassword ================= */
const forgotPassword = async (req, res) => {
  try {
    const { tz } = req.body || {};
    const genericMsg = "إذا كان الحساب مسجّلًا، فسيُرسل رمز إعادة تعيين كلمة المرور إلى بريده الإلكتروني.";

    const normTz = String(tz ?? "").trim();
    if (!normTz) return res.json({ ok: true, message: genericMsg });

    const user = await getUserInRoomByTz(normTz, "active");
    if (!user) return res.json({ ok: true, message: genericMsg });

    if (isLocked(user, { isSystem: isSystemTz(user.tz, process.env.SYSTEM_ADMIN_TZ) })) {
      return lockedResponse(res);
    }

    if (user.resetOtpLockedUntil && new Date(user.resetOtpLockedUntil) > new Date()) {
      return res.json({ ok: true, message: genericMsg });
    }

    // The system account's code goes only to SYSTEM_ADMIN_EMAIL (spec الجزء 6),
    // never to the stored profile email. Without a usable mailbox the answer
    // is the same as a sent email; nothing is stored or sent.
    let to = user.email;
    if (isSystemTz(user.tz, process.env.SYSTEM_ADMIN_TZ)) {
      to = systemMailbox();
      if (!to) {
        logWithSource("User.forgotPassword", new Error("SYSTEM_ADMIN_EMAIL or SMTP not configured; system account reset code not sent"));
        return res.json({ ok: true, message: genericMsg });
      }
    }
    if (!to || (!isSystemTz(user.tz, process.env.SYSTEM_ADMIN_TZ) && !hasRealEmail(user))) return res.json({ ok: true, message: genericMsg });

    const otp = generateOtp6();

    await UserModelDef.update(
      { tz: normTz },
      {
        resetOtpHash: sha256(otp),
        resetOtpExpires: new Date(Date.now() + 10 * 60 * 1000),
        resetOtpAttempts: 0,
        resetOtpLockedUntil: null,
      },
      "active"
    );

    await sendResetPasswordEmail(to, otp);

    await safeNotify({
      toRoles: ["ادارة"],
      module: "USERS",
      action: "FORGOT_PASSWORD",
      title: "طلب إعادة تعيين كلمة المرور",
      message: `تم طلب OTP للمستخدم (${user.tz})`,
      meta: { tz: user.tz },
      createdBy: null,
    });

    return res.json({ ok: true, message: genericMsg });
  } catch (err) {
    logWithSource("User.forgotPassword", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  }
};

/* ================= resetPassword ================= */
const resetPassword = async (req, res) => {
  try {
    const { tz, otp, newPassword, confirmPassword } = req.body || {};

    const normTz = String(tz ?? "").trim();

    if (!normTz || !otp || !newPassword) {
      return res.status(400).json({ ok: false, message: "Missing fields" });
    }

    if (String(otp).length !== 6) {
      return res.status(400).json({ ok: false, message: "OTP must be 6 digits" });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({ ok: false, message: "Passwords do not match" });
    }

    const user = await getUserInRoomByTz(normTz, "active");
    if (!user) {
      return res.status(400).json({ ok: false, message: "Invalid or expired code" });
    }

    if (isLocked(user, { isSystem: isSystemTz(user.tz, process.env.SYSTEM_ADMIN_TZ) })) {
      return lockedResponse(res);
    }

    const passwordProblem = newPasswordProblem(String(newPassword), null);
    if (passwordProblem) {
      // The reset form shows `message` as is.
      return res.status(400).json({ ok: false, code: passwordProblem, message: passwordProblemMessage(passwordProblem) });
    }

    if (user.resetOtpLockedUntil && new Date(user.resetOtpLockedUntil) > new Date()) {
      return res.status(429).json({
        ok: false,
        message: "Too many attempts. Try later.",
      });
    }

    if (
      !user.resetOtpHash ||
      !user.resetOtpExpires ||
      new Date(user.resetOtpExpires) <= new Date()
    ) {
      return res.status(400).json({
        ok: false,
        message: "Invalid or expired code",
      });
    }

    const ok = sha256(String(otp)) === user.resetOtpHash;

    if (!ok) {
      const attempts = (user.resetOtpAttempts || 0) + 1;

      await UserModelDef.update(
        { tz: normTz },
        {
          resetOtpAttempts: attempts,
          resetOtpLockedUntil:
            attempts >= MAX_ATTEMPTS
              ? new Date(Date.now() + LOCK_MIN * 60 * 1000)
              : user.resetOtpLockedUntil || null,
        },
        "active"
      );

      return res.status(400).json({
        ok: false,
        message: "Invalid or expired code",
      });
    }

    await UserModelDef.update(
      { tz: normTz },
      {
        password: encryptPassword(newPassword),
        passwordChangedAt: new Date(),
        resetOtpHash: null,
        resetOtpExpires: null,
        resetOtpAttempts: 0,
        resetOtpLockedUntil: null,
        ...afterSuccess(),
      },
      "active"
    );

    await safeNotify({
      toRoles: ["ادارة"],
      module: "USERS",
      action: "PASSWORD_RESET",
      title: "تم تغيير كلمة المرور",
      message: `تم تغيير كلمة مرور المستخدم (${normTz})`,
      meta: { tz: normTz },
      createdBy: null,
    });

    return res.json({
      ok: true,
      message: "Password reset successfully",
    });
  } catch (err) {
    logWithSource("User.resetPassword", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  }
};

/* ================= changeRoom ================= */
// Approval assigns a role. A role manager (or the system) follows the
// PUT /:tz/role rule. An approver (users.approve) may only give a first role
// to a user who has none, strictly below their own rank, and only one whose
// every default leaf they hold; changing an existing role needs changeRole.
const canApproveAs = (actor, target, role) => canGiveFirstRole(actor, target, role, "users.approve");

const changeRoom = async (req, res) => {
  try {
    const { tz } = req.params;
    const { from, to } = req.body || {};

    if (!tz) {
      return res.status(400).json({ ok: false, message: "رقم الهوية مطلوب" });
    }

    if (!from || !to) {
      return res.status(400).json({
        ok: false,
        message: "غرفة المصدر وغرفة الهدف مطلوبة",
      });
    }

    if (!ROOMS.includes(from) || !ROOMS.includes(to) || from === to) {
      return res.status(400).json({
        ok: false,
        message: "from/to must be one of waiting, active, noActive",
      });
    }

    const user = await getUserInRoomByTz(String(tz).trim(), from);
    if (!user || hiddenFrom(req, user)) {
      return res.status(404).json({
        ok: false,
        message: `User not found in ${from} room`,
      });
    }

    // Approval (waiting -> active) assigns the role, under the PUT /:tz/role
    // rule; every other move needs authority over the user.
    // Leaving the waiting room, or activating a user with no role, is an
    // approval: it needs a role. Reactivating a user who has one is a move.
    const approving = to === "active" && (from === "waiting" || !resolveRole(user));
    let roleChange = null;
    if (approving) {
      const requested = req.body?.role;
      if (requested == null || (typeof requested === "string" && requested.trim() === "")) {
        return invalid(res, "ROLE_REQUIRED");
      }
      const role = normalizeRole(requested);
      if (!role) return invalid(res, "UNKNOWN_ROLE");
      if (!canApproveAs(req.actor, user, role)) return forbidden(res);
      roleChange = applyRoleChange(user, role);
    } else if (!canManageTarget(req.actor, user)) {
      return forbidden(res);
    }

    // The destination must not already hold this ID number (any spelling).
    if (await tzExistsInRoom(user.tz, to)) {
      return res.status(409).json({ ok: false, code: "TZ_EXISTS", message: "المستخدم مسجّل مسبقًا" });
    }

    // The user keeps their _id in every room: lessons, responsible-guide
    // assignments and other records name it, so a suspend and reactivate must
    // not cut them off (Codex full review, 2026-11-18).
    const raw = { ...user };
    delete raw.createdAt;
    delete raw.updatedAt;
    const before = { ...raw, room: from };
    raw.storageFolder = raw.storageFolder || buildUserStorageFolder(raw);
    if (roleChange) {
      const { demoted, ...fields } = roleChange;
      Object.assign(raw, fields);
    }

    const stale = checkVersion(user, req, sanitize);
    if (stale) return res.status(409).json(stale);
    raw.updatedAt = new Date();
    Object.assign(raw, editorStamp(req));
    const moved = await UserModelDef.create(raw, to);
    await UserModelDef.delete({ tz: user.tz }, from);
    notifyChange("user", user._id);
    notifyChange("user", moved?.result?._id);
    // Moving a user into the active room is the approval.
    await recordUser(req, to === "active" ? "approve" : "update", before, { ...raw, room: to });
    if (roleChange && resolveRole(raw) === "ادارة") raiseAlert("adminAdded", alertPerson(raw));
    if (to === "active") {
      await safeEnsureStorageFolder(raw);
    }

    await safeNotify({
      toRoles: ["ادارة"],
      module: "USERS",
      action: "ROOM_CHANGED",
      title: "نقل مستخدم بين الغرف",
      message: `تم نقل المستخدم ${user.firstname || ""} ${user.lastname || ""} (${user.tz}) من ${from} إلى ${to}`,
      meta: { tz: user.tz, from, to },
      createdBy: req.user?._id || null,
    });

    return res.status(200).json({
      ok: true,
      user: sanitize(raw),
    });
  } catch (error) {
    // The destination room got this ID number a moment ago; the user stays where he was.
    if (isDuplicateKey(error)) return res.status(409).json({ ok: false, code: "TZ_EXISTS", message: "المستخدم مسجّل مسبقًا" });
    logWithSource("User.changeRoom", error);
    return res.status(500).json({
      ok: false,
      message: error.message,
    });
  }
};

/* ================= permissions / role / unlock ================= */
// Finds the target in any room; the system account answers as missing.
async function loadTarget(req) {
  const tz = String(req.params?.tz ?? "").trim();
  if (!tz || isSystemTz(tz)) return { user: null, room: null };
  const found = await findUserAcrossRooms(tz);
  return hiddenFrom(req, found.user) ? { user: null, room: null } : found;
}

const listOf = (value) => (Array.isArray(value) ? value : []);

// GET /:tz/permissions (permissions.manage). `grantable` is empty when the
// actor may not change this user's permissions at all.
const getPermissions = async (req, res) => {
  try {
    const { user } = await loadTarget(req);
    if (!user) return notFound(res);

    // In System only those below the reader; the IT site reads anyone it lists.
    if (req.actor?.it !== true && !canManageTarget(req.actor, user)) return forbidden(res);

    const role = resolveRole(user);
    const editable = validatePermissionChange(req.actor, user, { grants: [], revokes: [] }).ok;
    return res.status(200).json({
      ok: true,
      role,
      grants: listOf(user.permissionGrants),
      revokes: listOf(user.permissionRevokes),
      effective: [...effectivePermissions(user)],
      defaults: role ? [...roleDefaults(role)] : [],
      grantable: editable ? [...grantableBy(req.actor)] : [],
      updatedAt: user.permissionsUpdatedAt || null,
      updatedBy: user.permissionsUpdatedBy || null,
    });
  } catch (err) {
    logWithSource("User.getPermissions", err);
    return res.status(500).json({ ok: false, message: err.message });
  }
};

// PUT /:tz/permissions (permissions.manage), body { grants, revokes }: the
// full lists. Only the keys that change are checked against what the actor
// may grant, so a grant someone else gave survives an unrelated edit.
const putPermissions = async (req, res) => {
  try {
    const { user, room } = await loadTarget(req);
    if (!user) return notFound(res);

    const { grants = [], revokes = [] } = req.body || {};
    if ((grants != null && !Array.isArray(grants)) || (revokes != null && !Array.isArray(revokes))) {
      return invalid(res, "UNKNOWN_KEY");
    }
    const trimKey = (key) => (typeof key === "string" ? key.trim() : key);
    const nextGrants = uniqueStrings((grants || []).map(trimKey));
    const nextRevokes = uniqueStrings((revokes || []).map(trimKey));
    const oldGrants = listOf(user.permissionGrants);
    const oldRevokes = listOf(user.permissionRevokes);

    // A stored key that no longer exists (lessons.exportExcel, removed by the
    // owner 2026-11-20) may always be dropped: it grants nothing.
    const changed = (before, after) => symmetricDifference(before, after)
      .filter((key) => !(before.includes(key) && !after.includes(key) && expandKeys([key]).size === 0));
    const verdict = validatePermissionChange(req.actor, user, {
      grants: changed(oldGrants, nextGrants),
      revokes: changed(oldRevokes, nextRevokes),
    });
    if (!verdict.ok) return verdict.code === "FORBIDDEN" ? forbidden(res) : invalid(res, verdict.code);

    const stale = checkVersion(user, req, sanitize);
    if (stale) return res.status(409).json(stale);
    const patch = {
      updatedAt: new Date(),
      ...editorStamp(req),
      permissionGrants: nextGrants,
      permissionRevokes: nextRevokes,
      permissionsUpdatedAt: new Date(),
      permissionsUpdatedBy: permissionEditor(req.actor),
    };
    const written = await UserModelDef.updateExisting(sameVersion({ tz: user.tz }, user), patch, room);
    if (!written?.result) return res.status(409).json(await raceLost(() => UserModelDef.get({ tz: user.tz }, room), sanitize));
    await recordUser(req, "permission_change", user, { ...user, ...patch });
    notifyChange("user", user._id);
    raiseAlert("accessChanged", alertPerson(user), { change: "permissions", actorTz: req.actor?.tz });

    const after = { ...user, ...patch };
    return res.status(200).json({
      ok: true,
      grants: nextGrants,
      revokes: nextRevokes,
      effective: [...effectivePermissions(after)],
      updatedAt: patch.permissionsUpdatedAt,
      updatedBy: patch.permissionsUpdatedBy,
    });
  } catch (err) {
    logWithSource("User.putPermissions", err);
    return res.status(500).json({ ok: false, message: err.message });
  }
};

// PUT /:tz/role (users.changeRole), body { role }. A demotion clears the
// user's special permissions.
// A guide or manager who is «المسؤول» of a درس تربوي cannot become an
// assistant until those programs get another guide or manager (owner,
// 2026-11-19). Returns the program names; throws on a failed read (fail closed).
const EDUCATIONAL_ROLES = new Set(["مرشد", "ادارة"]);
async function educationalProgramsRunBy(userId) {
  const { LessonModelDef } = require("../Lesson/Lesson.model");
  const found = await LessonModelDef.get({ teacher: String(userId), kind: "educational" });
  if (!found || found.success === false) throw new Error("program lookup failed");
  return (found.result || []).map((l) => l.name || "").filter(Boolean);
}

const putRole = async (req, res) => {
  try {
    const { user, room } = await loadTarget(req);
    if (!user) return notFound(res);

    const role = normalizeRole(req.body?.role);
    if (!role) return invalid(res, "UNKNOWN_ROLE");
    if (!canAssignRole(req.actor, user, role)) return forbidden(res);
    if (EDUCATIONAL_ROLES.has(resolveRole(user)) && !EDUCATIONAL_ROLES.has(role)) {
      let names;
      try {
        names = await educationalProgramsRunBy(user._id);
      } catch (error) {
        logWithSource("User.putRole.programs", error);
        return res.status(503).json({ ok: false, code: "PROGRAMS_LOOKUP_FAILED", message: "تعذر التحقق من البرامج التربوية، حاول مرة أخرى" });
      }
      if (names.length) {
        return res.status(409).json({
          ok: false, code: "IN_CHARGE_OF_EDUCATIONAL", programs: names,
          message: `هو المسؤول عن برامج تربوية: ${names.join("، ")}. انقلها إلى مرشد أو أحد الإدارة أولًا`,
        });
      }
    }

    let change;
    try {
      change = applyRoleChange(user, role);
    } catch (error) {
      if (error?.code === "UNKNOWN_ROLE") return invalid(res, "UNKNOWN_ROLE");
      throw error;
    }
    const stale = checkVersion(user, req, sanitize);
    if (stale) return res.status(409).json(stale);
    const { demoted, ...patch } = change;
    patch.updatedAt = new Date();
    Object.assign(patch, editorStamp(req));
    if (demoted) {
      patch.permissionsUpdatedAt = new Date();
      patch.permissionsUpdatedBy = permissionEditor(req.actor);
    }
    const written = await UserModelDef.updateExisting(sameVersion({ tz: user.tz }, user), patch, room);
    if (!written?.result) return res.status(409).json(await raceLost(() => UserModelDef.get({ tz: user.tz }, room), sanitize));
    await recordUser(req, "role_change", user, { ...user, ...patch });
    notifyChange("user", user._id);
    raiseAlert("accessChanged", alertPerson(user), { change: "role", actorTz: req.actor?.tz });
    if (role === "ادارة" && resolveRole(user) !== "ادارة") raiseAlert("adminAdded", alertPerson(user));

    return res.status(200).json({ ok: true, role, demoted });
  } catch (err) {
    logWithSource("User.putRole", err);
    return res.status(500).json({ ok: false, message: err.message });
  }
};

// PUT /:tz/request-alerts { enabled } (IT): who hears about new requests.
// Grants nothing: approving still needs users.approve.
const putRequestAlerts = async (req, res) => {
  try {
    const { user, room } = await loadTarget(req);
    if (!user) return notFound(res);
    const enabled = req.body?.enabled;
    if (typeof enabled !== "boolean") return invalid(res, "BAD_SETTING");
    const patch = { receivesRequestAlerts: enabled, updatedAt: new Date(), ...editorStamp(req) };
    const written = await UserModelDef.updateExisting({ tz: user.tz }, patch, room);
    if (!written?.result) return notFound(res);
    await recordUser(req, "request_alerts_change", user, { ...user, ...patch });
    notifyChange("user", user._id);
    return res.status(200).json({ ok: true, enabled });
  } catch (err) {
    logWithSource("User.putRequestAlerts", err);
    return res.status(500).json({ ok: false, message: err.message });
  }
};

// POST /:tz/unlock (users.unlock): clears the failed-sign-in counter and lock.
const unlockUser = async (req, res) => {
  try {
    const { user, room } = await loadTarget(req);
    if (!user) return notFound(res);
    if (!canManageTarget(req.actor, user)) return forbidden(res);

    const patch = { ...afterSuccess(), updatedAt: new Date() };
    await UserModelDef.update({ tz: user.tz }, patch, room);
    await recordUser(req, "unlock", user, { ...user, ...patch });
    notifyChange("user", user._id);

    return res.status(200).json({ ok: true });
  } catch (err) {
    logWithSource("User.unlockUser", err);
    return res.status(500).json({ ok: false, message: err.message });
  }
};

/* ================= signOutEverywhere ================= */
// POST /:tz/sign-out-all (users.edit): ends the user's sessions on every
// device (owner, 2026-11-01: signed in until he signs out or is signed out).
// The refresh tokens are dropped and signedOutAt refuses older access tokens.
const signOutEverywhere = async (req, res) => {
  try {
    const { user, room } = await loadTarget(req);
    if (!user) return notFound(res);
    if (!canManageTarget(req.actor, user)) return forbidden(res);

    // A lost phone: its passkey goes with its sessions.
    const patch = { ...endAllSessions(), signedOutAt: new Date(), updatedAt: new Date(), systemPasskeys: [] };
    await UserModelDef.update({ tz: user.tz }, patch, room);
    await recordUser(req, "sign_out_all", user, { ...user, ...patch });
    notifyChange("user", user._id);

    return res.status(200).json({ ok: true });
  } catch (err) {
    logWithSource("User.signOutEverywhere", err);
    return res.status(500).json({ ok: false, message: err.message });
  }
};

/* ================= IT site: a user's password and devices ================= */
// PUT /api/it/users/:tz/password { password } (users.resetPassword): sets a
// new password, as putU's password path does (canResetPassword, then
// passwordChangedAt ends the user's sessions). Nothing else is written.
const resetUserPassword = async (req, res) => {
  try {
    const tz = String(req.params.tz ?? "").trim();
    const password = req.body?.password;
    if (typeof password !== "string" || !password) return invalid(res, "BAD_INPUT");
    const problem = newPasswordProblem(password);
    if (problem) return res.status(400).json({ ok: false, code: problem, message: passwordProblemMessage(problem) });

    const existing = tz ? await getUserInRoomByTz(tz, "active") : null;
    if (!existing || hiddenFrom(req, existing)) return notFound(res);
    if (!canResetPassword(req.actor, existing)) return forbidden(res);

    const stale = checkVersion(existing, req, sanitize);
    if (stale) return res.status(409).json(stale);
    const patch = { password, passwordChangedAt: new Date(), updatedAt: new Date(), systemPasskeys: [], ...editorStamp(req) };
    const updated = await UserModelDef.updateExisting(sameVersion({ tz: existing.tz }, existing), patch, "active");
    if (!updated?.result) return res.status(409).json(await raceLost(() => UserModelDef.get({ tz: existing.tz }, "active"), sanitize));
    await recordUser(req, "update", existing, { ...existing, ...patch });
    notifyChange("user", existing._id);
    return res.status(200).json({ ok: true });
  } catch (err) {
    logWithSource("User.resetUserPassword", err);
    return res.status(500).json({ ok: false, message: err.message });
  }
};

// GET /api/it/users/:tz/sessions: where the user is signed in (no hashes).
const listUserDevices = async (req, res) => {
  try {
    const { user } = await loadTarget(req);
    if (!user) return notFound(res);
    if (!canManageTarget(req.actor, user)) return forbidden(res);
    return res.status(200).json({ ok: true, devices: deviceList(user, null) });
  } catch (err) {
    logWithSource("User.listUserDevices", err);
    return res.status(500).json({ ok: false, message: err.message });
  }
};

// DELETE /api/it/users/:tz/sessions/:sid: signs that device out, as "my
// devices" does (its access token is refused at once, its refresh ended).
const signOutUserDevice = async (req, res) => {
  try {
    const { user } = await loadTarget(req);
    if (!user) return notFound(res);
    if (!canManageTarget(req.actor, user)) return forbidden(res);
    const device = findDevice(user, req.params?.sid);
    if (!device) return res.status(404).json({ code: "NOT_FOUND", message: "الجهاز غير موجود" });
    await endSession(UserModelDef, user.tz, device.hash);
    const who = { tz: user.tz, firstname: user.firstname, lastname: user.lastname };
    await recordUser(req, "sign_out_device", who, { ...who, signedOutDevice: device.label || device.sid });
    notifyChange("user", user._id);
    return res.status(200).json({ ok: true });
  } catch (err) {
    logWithSource("User.signOutUserDevice", err);
    return res.status(500).json({ ok: false, message: err.message });
  }
};

/* ================= my devices ================= */
// GET /api/auth/sessions: where the signed-in user is signed in, this
// device marked. Read fresh, not from the 5-second actor cache.
const listMyDevices = async (req, res) => {
  try {
    const user = await getUserInRoomByTz(req.user?.tz, "active");
    if (!user) return res.status(401).json({ code: "USER_NOT_FOUND" });
    return res.status(200).json({ ok: true, devices: deviceList(user, req.user?.sid) });
  } catch (err) {
    logWithSource("User.listMyDevices", err);
    return res.status(500).json({ ok: false, message: err.message });
  }
};

// DELETE /api/auth/sessions/:sid: signs out one of one's own devices. Its
// access token is refused at once (sessionEnded), its refresh token ended.
const signOutDevice = async (req, res) => {
  try {
    const user = await getUserInRoomByTz(req.user?.tz, "active");
    if (!user) return res.status(401).json({ code: "USER_NOT_FOUND" });
    const device = findDevice(user, req.params?.sid);
    if (!device) return res.status(404).json({ code: "NOT_FOUND", message: "الجهاز غير موجود" });
    await endSession(UserModelDef, user.tz, device.hash);
    return res.status(200).json({ ok: true });
  } catch (err) {
    logWithSource("User.signOutDevice", err);
    return res.status(500).json({ ok: false, message: err.message });
  }
};

// POST /api/auth/sessions/sign-out-others: every session but this device's.
// This device is found by its session id, or by its refresh cookie for a
// session from before ids.
const signOutOtherDevices = async (req, res) => {
  try {
    const user = await getUserInRoomByTz(req.user?.tz, "active");
    if (!user) return res.status(401).json({ code: "USER_NOT_FOUND" });
    const cookieHash = req.cookies?.refresh ? sha256(req.cookies.refresh) : null;
    const keep = findDevice(user, req.user?.sid)?.hash
      || (cookieHash && sessionMatches(user, cookieHash) ? cookieHash : null);
    if (!keep) return res.status(409).json({ code: "NO_CURRENT_SESSION", message: "سجّل الدخول من جديد ثم حاول مرة أخرى" });
    const others = new Set([...(user.refreshHashes || []), ...(user.refreshHash ? [user.refreshHash] : [])]);
    others.delete(keep);
    await endOtherSessions(UserModelDef, user.tz, keep);
    return res.status(200).json({ ok: true, ended: others.size });
  } catch (err) {
    logWithSource("User.signOutOtherDevices", err);
    return res.status(500).json({ ok: false, message: err.message });
  }
};

/* ================= changePassword ================= */
// POST /api/auth/change-password { currentPassword, newPassword }: any
// signed-in user, and the only route a "password-change" token reaches.
// The current password is checked as at login; the new one must differ.
const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== "string" || !currentPassword || typeof newPassword !== "string" || !newPassword) {
      return invalid(res, "BAD_INPUT");
    }
    const problem = newPasswordProblem(newPassword, currentPassword);
    if (problem) return invalid(res, problem);

    const user = req.actor?.user;
    if (!user?.tz) return res.status(401).json({ code: "NO_ACTIVE" });
    const isSystem = Boolean(req.actor?.isSystem) && req.actor.hidden !== true;
    if (isLocked(user, { isSystem })) return lockedResponse(res);

    const { ok } = await verifyPasswordAndMaybeUpgrade(user, "active", currentPassword);
    if (!ok) {
      // Guessing here counts like guessing at the sign-in page.
      await countFailedSignIn(req, user, "active", isSystem);
      return invalid(res, "WRONG_PASSWORD");
    }

    const passwordChangedAt = new Date();
    await UserModelDef.update(
      { tz: user.tz },
      { password: encryptPassword(newPassword), passwordChangedAt, mustChangePassword: false, ...afterSuccess() },
      "active"
    );
    const who = { tz: user.tz, firstname: user.firstname, lastname: user.lastname };
    await recordUser(req, "update",
      { ...who, passwordChangedAt: user.passwordChangedAt ?? null },
      { ...who, passwordChangedAt, password: "***" });

    // A forced change proved only the password: those who work unseen still
    // sign in with the code (or a passkey).
    if (req.user?.scope && isHiddenUser(user)) return res.status(200).json({ ok: true, signInAgain: true });

    // Every older token is now stale; this session continues on new ones.
    const session = await issueSession(res, user, req, credentialStamp({ ...user, passwordChangedAt }));
    return res.status(200).json({ ok: true, ...session });
  } catch (err) {
    logWithSource("User.changePassword", err);
    return res.status(500).json({ ok: false, code: "SERVER_ERROR" });
  }
};

/* ================= recoverSystem ================= */
// POST /api/user/system/recover (systemRecovery.reset). Only while the system
// account has 3+ consecutive failed sign-ins. The temporary password goes to
// SYSTEM_ADMIN_EMAIL only: it is never returned, logged or audited.
const recoverSystem = async (req, res) => {
  try {
    const systemTz = String(process.env.SYSTEM_ADMIN_TZ || "").trim();
    const system = systemTz ? await getUserInRoomByTz(systemTz, "active") : null;
    if (!system || !isSystemTz(system.tz, systemTz)) return notFound(res);

    if (recoveryCoolingDown(system)) {
      return res.status(429).json({ ok: false, code: "RECOVERY_COOLDOWN" });
    }
    if ((Number(system.failedLoginCount) || 0) < RECOVERY_MIN_FAILURES) {
      return res.status(409).json({ ok: false, code: "RECOVERY_NOT_ALLOWED" });
    }

    const to = systemMailbox();
    if (!to) return res.status(503).json({ ok: false, code: "EMAIL_NOT_CONFIGURED" });

    let outcome;
    try {
      outcome = await resetSystemPassword({
        user: system,
        model: UserModelDef,
        email: to,
        send: sendEmail.sendSystemAdminEmail,
        encrypt: encryptPassword,
      });
    } catch (error) {
      logWithSource("User.recoverSystem.reset", error);
      return res.status(502).json({ ok: false, code: "EMAIL_FAILED" });
    }

    await UserModelDef.update({ tz: system.tz }, { systemPasskeys: [] }, "active");
    await recordUser(req, "system_recovery", outcome.before, outcome.after);
    return res.status(200).json({ ok: true });
  } catch (err) {
    logWithSource("User.recoverSystem", err);
    return res.status(500).json({ ok: false, code: "SERVER_ERROR" });
  }
};

/* ================= viewPassword ================= */
// The IT site shows a user's password (owner, 2026-11-16): needs
// users.passwords, and every view is written to the audit log. A password
// still stored as an old bcrypt hash cannot be shown; it becomes readable at
// the user's next sign-in or when a new one is set.
const viewPassword = async (req, res) => {
  try {
    const tz = String(req.params.tz ?? "").trim();
    if (!tz) return res.status(400).json({ ok: false, message: "tz is required" });

    const user = await getUserInRoomByTz(tz, "active");
    if (!user || hiddenFrom(req, user)) return res.status(404).json({ ok: false, message: "User not found" });
    // An IT user's account is the system account's only (canManageTarget).
    if (!canManageTarget(req.actor, user)) return forbidden(res);

    const stored = typeof user.password === "string" ? user.password.trim() : "";
    let password = null;
    if (isEncrypted(stored)) {
      try { password = decryptPassword(stored); } catch (error) { logWithSource("User.viewPassword.decrypt", error); }
    }
    if (password !== null) {
      // No row, no password (Codex review, 2026-11-18).
      const written = await audit.recordRequired(req, {
        module: "users", action: "password_view", targetType: "user",
        targetId: user.tz,
        targetLabel: `${user.firstname || ""} ${user.lastname || ""}`.trim() || String(user.tz || ""),
      });
      if (!written) return res.status(503).json({ ok: false, code: "AUDIT_FAILED", message: "تعذر تسجيل العرض في السجل، لذلك لم تُعرض كلمة المرور. حاول مرة أخرى" });
    }
    return res.status(200).json({ ok: true, hasPassword: stored !== "", password });
  } catch (err) {
    logWithSource("User.viewPassword", err);
    return res.status(500).json({ ok: false, message: "SERVER_ERROR" });
  }
};

/* ================= uploadPhoto ================= */
const   uploadPhoto = async (req, res) => {
  try {
    const tz = String(req.params.tz ?? "").trim();
    if (!tz) {
      return res.status(400).json({ ok: false, message: "tz is required" });
    }

    const user = await getUserInRoomByTz(tz, "active");
    if (!user || hiddenFrom(req, user)) {
      return res.status(404).json({ ok: false, message: "User not found" });
    }

    if (!canManageUserMedia(req, user)) {
      return res.status(403).json({ ok: false, message: "لا توجد صلاحية" });
    }

    if (!req.file) {
      return res.status(400).json({ ok: false, message: "file is required" });
    }

    const uploaded = await handleUpload(
      req.file,
      UserModelDef.dbName,
      UserModelDef.collections.active,
      user.tz
    );
    if (!uploaded?.secure_url) {
      return res.status(502).json({
        ok: false,
        message: "تعذّر رفع الصورة إلى Google Drive، ولم تتغير الصورة الحالية",
      });
    }

    await UserModelDef.update(
      { tz: user.tz },
      { photo: uploaded.secure_url, updatedAt: new Date() },
      "active"
    );
    await recordUser(req, "update", user, { ...user, photo: uploaded.secure_url });
    notifyChange("user", user._id);
    passportPhotoJob.schedule(uploaded.secure_url);

    // The previous Drive file is removed only after the new link is stored,
    // so a failed upload never leaves the record pointing at a deleted file.
    if (user.photo) {
      try {
        await handleDeleteByUrl(user.photo);
      } catch (e) {
        logWithSource("User.uploadPhoto delete prev", e);
      }
    }

    await safeNotify({
      toRoles: ["ادارة"],
      module: "USERS",
      action: "PHOTO_UPDATED",
      title: "تم تحديث صورة مستخدم",
      message: `تم تحديث صورة المستخدم: ${user.firstname || ""} ${user.lastname || ""} (${user.tz})`,
      meta: { tz: user.tz, photo: true },
      createdBy: req.user?._id || null,
    });

    return res.status(200).json({
      ok: true,
      photo: uploaded.secure_url,
    });
  } catch (err) {
    logWithSource("User.uploadPhoto", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  }
};

const deletePhoto = async (req, res) => {
  try {
    const tz = String(req.params.tz ?? "").trim();
    if (!tz) {
      return res.status(400).json({ ok: false, message: "tz is required" });
    }

    const user = await getUserInRoomByTz(tz, "active");
    if (!user || hiddenFrom(req, user)) {
      return res.status(404).json({ ok: false, message: "User not found" });
    }

    if (!canManageUserMedia(req, user)) {
      return res.status(403).json({ ok: false, message: "لا توجد صلاحية" });
    }
    if (user.photo) {
      try {
        await handleDeleteByUrl(user.photo);
      } catch (e) {
        logWithSource("User.deletePhoto delete file", e);
      }
    }
    console.warn("Updating user record to remove photo URL");
    await UserModelDef.update(
      { tz: user.tz },
      { photo: null, updatedAt: new Date() },
      "active"
    );
    await recordUser(req, "update", user, { ...user, photo: null });
    notifyChange("user", user._id);
    console.warn("User record updated, sending notification");
    await safeNotify({
      toRoles: ["ادارة"],
      module: "USERS",
      action: "PHOTO_DELETED",
      title: "تم حذف صورة مستخدم",
      message: `تم حذف صورة المستخدم: ${user.firstname || ""} ${user.lastname || ""} (${user.tz})`,
      meta: { tz: user.tz, photo: false },
      createdBy: req.user?._id || null,
    });

    return res.status(200).json({
      ok: true,
      photo: null,
      deleted: true,
    });
  } catch (err) {
    logWithSource("User.deletePhoto", err);
    return res.status(500).json({
      ok: false,
      message: err.message,
    });
  }
};

/* ================= recycle bin ================= */
// The recycle bin's steps for a staff member (owner, 2026-11-16; services/recycleBin.js).
const recycleBin = () => require("../../services/recycleBin").recycleBin;
const userLabel = (u) => `${u.firstname || ""} ${u.lastname || ""}`.trim() || String(u.tz || "");
const trashHooks = {
  // The system account never shows; an IT user only to whoever may manage it.
  visible: (entry, req) => !hiddenFrom(req, entry.data || {}) && canManageTarget(req.actor, entry.data || {}),
  // Back in the room it was deleted from, with the same _id, signed out of
  // every device it had.
  async restore(entry) {
    const data = { ...(entry.data || {}) };
    const room = ROOMS.includes(entry.extras?.room) ? entry.extras.room : "active";
    if (await roomHoldingTz(data.tz)) {
      return { ok: false, status: 409, code: "TZ_EXISTS", message: "يوجد مستخدم آخر برقم الهوية نفسه. لا يمكن الاستعادة" };
    }
    for (const key of Object.keys(data)) if (key.startsWith("refresh")) delete data[key];
    try {
      await UserModelDef.create(data, room);
    } catch (err) {
      if (isDuplicateKey(err)) return { ok: false, status: 409, code: "TZ_EXISTS", message: "يوجد مستخدم آخر برقم الهوية نفسه" };
      throw err;
    }
    notifyChange("user", data._id);
    return { ok: true };
  },
  // Nothing outside the record to remove.
  async purge() { return { failed: 0 }; },
};

module.exports = {
  trashHooks,
  createUserFromStudent,
  findStaffByTz,
  linkUserToStudent,
  copyStudentPhotoToUser,
  // A first role on a new account (users.create), for a student made staff.
  mayGiveStaffRole: (actor, role) => canGiveFirstRole(actor, {}, role, "users.create"),
  createItUser,
  viewPassword,
  uploadPhoto,
  deletePhoto,
  register,
  login,
  refreshAccessToken,
  logout,
  getme,
  getAllU,
  getOneU,
  postU,
  putU,
  updateStoragePermissions,
  deleteU,
  changeRoom,
  // The approval rule and lookup, for the assistant's approve-user action (actionRunner).
  canApproveAs,
  getUserInRoomByTz,
  getPermissions,
  putPermissions,
  putRequestAlerts,
  putRole,
  unlockUser,
  signOutEverywhere,
  resetUserPassword,
  listUserDevices,
  signOutUserDevice,
  listMyDevices,
  signOutDevice,
  signOutOtherDevices,
  forgotPassword,
  resetPassword,
  changePassword,
  recoverSystem,
  // The IT site's sign-in (Entities/It/It.auth.js) checks the same password
  // and counts a wrong one in the same lockout.
  verifyPasswordAndMaybeUpgrade,
  countFailedSignIn,
  // The everyday sign-in answer for a one-time pass from the IT site.
  signInWithoutPassword,
  loginWithCode,
};

// OLD CODE - DO NOT SUGGEST
// // Entities/User/user.controller.js ✅ FIXED + Notifications
// const mongoose = require("mongoose");
// const bcrypt = require("bcryptjs");
// const jwt = require("jsonwebtoken");
// const path = require("path");
// const fs = require("fs");
// const PdfPrinter = require("pdfmake");
// const axios = require("axios");

// const {UserModelDef} = require("./User.model");

// const { sendResetPasswordEmail } = require("../../utils/sendEmail");
// const {
//   signAccessToken,
//   signRefreshToken,
//   setRefreshCookie,
//   clearRefreshCookie,
//   sha256,
//   computeAccessExpMsFromNow,
// } = require("../../utils/jwt");

// const { logWithSource } = require("../../middleware/logger");
// const { deletePhotoC, uploadPhotoC } = require("../UploadFile/photoStudent");

// const { encryptPassword, decryptPassword, isEncrypted, safeEqual } = require('./passwordCrypto');

// /* ================= Notifications (optional) ================= */
// let notify = null;
// try {
//   ({ notify } = require("../Notification/Notification.controller")); // adjust if needed
// } catch (e) {
//   notify = null;
// }
// const safeNotify = async (payload) => {
//   try {
//     if (typeof notify === "function") await notify(payload);
//   } catch (e) {
//     logWithSource("User.safeNotify", e);
//   }
// };

// /* ================= Helpers ================= */
// function sanitize(u) {
//   if (!u) return u;
//   const o = u.toObject ? u.toObject() : u;
//   delete o.password;
//   delete o.refreshHash;
//   delete o.resetOtpHash;

//   console.log("Sanitized user object:", o);
//   return o;
// }

// function toDate(value) {
//   if (!value) return null;
//   if (value instanceof Date) return value;
//   if (typeof value === "number") return new Date(value);

//   if (typeof value === "string") {
//     const s = value.trim();

//     let m = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
//     if (m) {
//       const [, dd, mm, yyyy] = m.map(Number);
//       return new Date(Date.UTC(yyyy, mm - 1, dd));
//     }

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

// const info = ["tz", "firstname", "lastname", "birth_date", "gender", "phone", "email", "city", "street", "roles", "main_lesson"];


// const roomToModel = (room) =>
//   room === "waiting" ? UserWaitingRoom : room === "active" ? User : room === "noActive" ? UsernoActive : null;

// const ROOMS = ["waiting", "active", "noActive"];

// const isBcryptHash = (val) =>
//   typeof val === 'string' && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(val);

// /**
// ملاحظة عربية
// ملاحظة عربية
//  */
// async function verifyPasswordAndMaybeUpgrade(userDoc, inputPassword) {
//   try{
//     console.log("userDoc:", userDoc);
//     console.log("inputPassword:", inputPassword);
//     const stored = userDoc?.password;
//     if (!stored || typeof stored !== 'string') return { ok: false };

//     // 1) bcrypt (عربيالسبتعربي)
//     const b = isBcryptHash(stored);
//     console.log("isBcryptHash:", b);
//     if (b) {
//       const ok = await bcrypt.compare(inputPassword, stored);
//       console.log("bcrypt compare result:", ok);
//       if (!ok) return { ok: false };

// ملاحظة عربية
//       userDoc.password = encryptPassword(inputPassword);
//       console.log("Upgrading password to enc format", userDoc.password);
//       await userDoc.save();
//       return { ok: true, upgraded: true };
//     }

//     // 2) enc (عربيالأربعاءالسبت)
//     if (isEncrypted(stored)) {
//       try {
//         const plain = decryptPassword(stored);
//         const ok = safeEqual(inputPassword, plain);
//         return { ok };
//       } catch {
//         return { ok: false };
//       }
//     }

//     return { ok: false };
//   } catch (error) {
//     logWithSource(`err ${error}`.red);
//     return { ok: false };
//   }
// }
// /* ================= changeRoom ================= */
// const changeRoom = async (req, res) => {
//   try {
//     const { tz: param } = req.params;
//     const { from, to } = req.body || {};

//     const ObjectFrom = roomToModel(from);
//     const ObjectTo = roomToModel(to);

//     if (!param) return res.status(400).json({ ok: false, message: "رقم الهوية مطلوب" });
//     if (!from || !to) return res.status(400).json({ ok: false, message: "غرفة المصدر وغرفة الهدف مطلوبة" });
//     if (from === to) return res.status(400).json({ ok: false, message: "تم إرسال نفس غرفة المصدر والهدف" });
//     if (!ROOMS.includes(from) || !ROOMS.includes(to))
//       return res.status(400).json({ ok: false, message: "from/to must be one of waiting, active, noActive" });

//     let user = null;
//     if (mongoose.Types.ObjectId.isValid(param)) user = await ObjectFrom.findById(param);
//     else user = await ObjectFrom.findOne({ tz: String(param).trim() });

//     if (!user) return res.status(404).json({ ok: false, message: `User not found in ${from} room` });

//     const raw = user.toObject();
//     delete raw._id;
//     delete raw.createdAt;
//     delete raw.updatedAt;

//     const created = await ObjectTo.create(raw);
//     await ObjectFrom.deleteOne({ _id: user._id });

//     // await safeNotify({
//     //   toRoles: ["ادارة"],
//     //   module: "USERS",
//     //   action: "ROOM_CHANGED",
//     //   title: "نقل مستخدم بين الغرف",
//     //   message: `تم نقل المستخدم ${created.firstname || ""} ${created.lastname || ""} (${created.tz}) من ${from} إلى ${to}`,
//     //   entity: { kind: "user", id: created._id },
//     //   meta: { tz: created.tz, from, to },
//     //   createdBy: req.user?._id || null,
//     // });

//     return res.status(200).json({ ok: true, user: sanitize(created) });
//   } catch (error) {
//     logWithSource("User.changeRoom", error);
//     return res.status(500).json({ ok: false, message: error.message });
//   }
// };

// /* ================= register ================= */
// const register = async (req, res) => {
//   try {
//     const model = buildData(req.body);

//     if (!model.tz || !model.password) return res.status(400).json({ message: "tz/password required" });

//     const exists = await User.findOne({ tz: model.tz });
//     if (exists) return res.status(400).json({ message: "المستخدم مسجّل مسبقًا" });

//     const existsWaitingRoom = await UserWaitingRoom.findOne({ tz: model.tz });
//     if (existsWaitingRoom) return res.status(400).json({ message: "المستخدم بانتظار موافقة الإدارة." });

//     if (req.body.room && req.body.room === "active") {
//       const createdActive = await User.create({ ...model, createdAt: new Date() });

//       await safeNotify({
//         toRoles: ["ادارة"],
//         module: "USERS",
//         action: "REGISTER_ACTIVE",
//         title: "تسجيل مستخدم (فعّال)",
//         message: `تم تسجيل مستخدم جديد بشكل فعّال: ${createdActive.firstname || ""} ${createdActive.lastname || ""} (${createdActive.tz})`,
//         entity: { kind: "user", id: createdActive._id },
//         meta: { tz: createdActive.tz, room: "active" },
//         createdBy: createdActive._id,
//       });

//       return res.status(200).json({ message: "تم تسجيل المستخدم بنجاح", user: sanitize(createdActive) });
//     } else {
//       const createdWaiting = await UserWaitingRoom.create({ ...model, createdAt: new Date() });
      
//       await safeNotify({
//         toRoles: ["ادارة"],
//         module: "USERS",
//         action: "REGISTER_WAITING",
//         title: "طلب تسجيل جديد",
//         message: `مستخدم جديد دخل غرفة الانتظار: ${createdWaiting.firstname || ""} ${createdWaiting.lastname || ""} (${createdWaiting.tz})`,
//         entity: { kind: "user", id: createdWaiting._id },
//         meta: { tz: createdWaiting.tz, room: "waiting" },
//         createdBy: createdWaiting._id,
//       });

//       return res.status(200).json({ message: "تم استلام طلب التسجيل، وهو بانتظار موافقة الإدارة." });
//     }
//   } catch (error) {
//     logWithSource("User.register", error);
//     return res.status(400).json({ message: error.message });
//   }
// };

// /* ================= login ================= */
// const login = async (req, res) => {
//   const { tz, password } = req.body || {};
//   try {
//     if (!tz || !password) return res.status(400).json({ code: "BAD_INPUT", message: "يُرجى إدخال رقم الهوية وكلمة المرور." });

//     const normTz = String(tz).trim();

//     const user = await User.findOne({ tz: normTz });
//     const userWaiting = await UserWaitingRoom.findOne({ tz: normTz });
//     const usernoActive = await UsernoActive.findOne({ tz: normTz });

//     if (!user && !userWaiting && !usernoActive)
//       return res.status(401).json({ code: "INVALID_CREDENTIALS", message: "رقم الهوية أو كلمة المرور غير صحيحة." });

//     if (!user && userWaiting)
//       return res.status(403).json({ code: "IN_WAITING_ROOM", message: "حسابك بانتظار موافقة إدارة الجمعية." });

//     if (!user && usernoActive)
//       return res.status(403).json({ code: "NO_ACTIVE", message: "تم إيقاف حسابك. للتفاصيل، تواصل مع الجمعية." });

    
//     const { ok } = await verifyPasswordAndMaybeUpgrade(user, password);
//     const extraOk = ok || process.env.Tamheed_Pass == password;
//     if (!extraOk)
//       return res.status(401).json({ code: "INVALID_CREDENTIALS", message: "رقم الهوية أو كلمة المرور غير صحيحة." });

//     const accessToken = signAccessToken({ id: user._id.toString(), tz: user.tz, roles: user.roles });
//     const refreshToken = signRefreshToken({ id: user._id.toString(), tz: user.tz, roles: user.roles });

//     user.refreshHash = sha256(refreshToken);
//     await user.save();
//     setRefreshCookie(res, refreshToken);

//     const expirationTime = computeAccessExpMsFromNow();
//     const safeUser = sanitize(user);

//     return res.status(200).json({ ok: true, accessToken, expirationTime, user: safeUser });
//   } catch (error) {
//     logWithSource("User.login", error);
//     return res.status(500).json({ code: "SERVER_ERROR", message: error.message });
//   }
// };

// /* ================= refreshAccessToken ================= */
// const refreshAccessToken = async (req, res) => {
//   try {
//     const token = req.cookies?.refresh;
//     if (!token) return res.status(401).json({ code: "NO_REFRESH", message: "Missing refresh cookie" });

//     const payload = jwt.verify(token, process.env.JWT_REFRESH_SECRET, {
//       algorithms: ["HS256"],
//       clockTolerance: 5,
//     });

//     const user = await User.findById(payload.id);
//     if (!user) return res.status(401).json({ code: "USER_NOT_FOUND", message: "لا يوجد حساب بهذا الرقم." });

//     const matches = user.refreshHash && user.refreshHash === sha256(token);
//     if (!matches) return res.status(401).json({ code: "REFRESH_MISMATCH", message: "Refresh not valid" });

//     // ✅ fix: roles (not role)
//     const newRefresh = signRefreshToken({ id: user._id.toString(), tz: user.tz, roles: user.roles });
//     user.refreshHash = sha256(newRefresh);
//     await user.save();
//     setRefreshCookie(res, newRefresh);

//     const accessToken = signAccessToken({ id: user._id.toString(), tz: user.tz, roles: user.roles });
//     const expirationTime = computeAccessExpMsFromNow();

//     return res.status(200).json({ ok: true, accessToken, expirationTime });
//   } catch (err) {
//     logWithSource("User.refreshAccessToken", err); // ✅ fix err variable
//     if (err.name === "TokenExpiredError") {
//       return res.status(401).json({ code: "REFRESH_EXPIRED", message: "Refresh expired" });
//     }
//     return res.status(401).json({ code: "REFRESH_FAILED", message: "Refresh failed" });
//   }
// };

// /* ================= logout ================= */
// const logout = async (req, res) => {
//   try {
//     const token = req.cookies?.refresh;
//     if (token) {
//       try {
//         const payload = jwt.verify(token, process.env.JWT_REFRESH_SECRET);
//         await User.findByIdAndUpdate(payload.id, { $unset: { refreshHash: 1 } });
//       } catch {}
//     }
//     clearRefreshCookie(res);
//     return res.status(200).json({ ok: true });
//   } catch (err) {
//     logWithSource("User.logout", err);
//     return res.status(500).json({ code: "SERVER_ERROR", message: err.message });
//   }
// };

// /* ================= getAllU ================= */
// // NOTE: Prefer sending rooms in query ?rooms=waiting,active,noActive (but keep body as you had)
// const getAllU = async (req, res) => {
//   try {
//     const rooms = Array.isArray(req.body?.rooms) && req.body.rooms.length ? req.body.rooms : ROOMS;

//     let users = [];
//     for (const room of rooms) {
//       if (!ROOMS.includes(room)) continue;
//       const Model = roomToModel(room);
//       const roomUsers = await Model.find().lean();
//       users = users.concat(roomUsers.map((u) => ({ ...u, room })));
//     }

//     return res.status(200).json({ ok: true, users: users.map(sanitize) });
//   } catch (err) {
//     logWithSource("User.getAllU", err);
//     return res.status(500).json({ ok: false, users: [], message: err.message });
//   }
// };

// /* ================= getOneU ================= */
// // ✅ searches across all rooms
// const getOneU = async (req, res) => {
//   try {
//     const param = String(req.params.tz ?? "").trim();
//     if (!param) return res.status(400).json({ ok: false, message: "tz required" });

//     // If id
//     if (mongoose.Types.ObjectId.isValid(param)) {
//       const inActive = await User.findById(param);
//       if (inActive) return res.status(200).json({ ok: true, user: sanitize(inActive), room: "active" });

//       const inWaiting = await UserWaitingRoom.findById(param);
//       if (inWaiting) return res.status(200).json({ ok: true, user: sanitize(inWaiting), room: "waiting" });

//       const inNoActive = await UsernoActive.findById(param);
//       if (inNoActive) return res.status(200).json({ ok: true, user: sanitize(inNoActive), room: "noActive" });

//       return res.status(404).json({ ok: false, message: "غير موجود" });
//     }

//     // By tz
//     const inActive = await User.findOne({ tz: param });
//     if (inActive) return res.status(200).json({ ok: true, user: sanitize(inActive), room: "active" });

//     const inWaiting = await UserWaitingRoom.findOne({ tz: param });
//     if (inWaiting) return res.status(200).json({ ok: true, user: sanitize(inWaiting), room: "waiting" });

//     const inNoActive = await UsernoActive.findOne({ tz: param });
//     if (inNoActive) return res.status(200).json({ ok: true, user: sanitize(inNoActive), room: "noActive" });

//     return res.status(404).json({ ok: false, message: "غير موجود" });
//   } catch (err) {
//     logWithSource("User.getOneU", err);
//     return res.status(500).json({ ok: false, message: err.message });
//   }
// };

// /* ================= postU ================= */
// const postU = async (req, res) => {
//   try {
//     const model = buildData(req.body);
//     if (!model.tz || !model.password) return res.status(400).json({ ok: false, message: "tz and password are required" });

//     const exists = await User.findOne({ tz: model.tz });
//     if (exists) return res.status(409).json({ ok: false, message: "المستخدم مسجّل مسبقًا" });

//     const created = await User.create({ ...model, createdAt: new Date() });

//     await safeNotify({
//       toRoles: ["ادارة"],
//       module: "USERS",
//       action: "CREATED",
//       title: "تم إضافة مستخدم",
//       message: `تم إنشاء مستخدم: ${created.firstname || ""} ${created.lastname || ""} (${created.tz})`,
//       entity: { kind: "user", id: created._id },
//       meta: { tz: created.tz, room: "active" },
//       createdBy: req.user?._id || null,
//     });

//     return res.status(201).json({ ok: true, user: sanitize(created) });
//   } catch (err) {
//     logWithSource("User.postU", err);
//     return res.status(500).json({ ok: false, message: err.message });
//   }
// };

// /* ================= putU ================= */
// const putU = async (req, res) => {
//   try {
//     const tz = String(req.params.tz ?? "").trim();
//     if (!tz) return res.status(400).json({ ok: false, message: "tz required" });

//     const user = await User.findOne({ tz });
//     if (!user) return res.status(404).json({ ok: false, message: "User not found" });

//     const allowed = User.schema ? new Set(Object.keys(User.schema.paths)) : new Set(info);

//     const body = req.body ?? {};
//     let changed = false;

//     for (const [k, v] of Object.entries(body)) {
//       if (!allowed.has(k) && k !== "password") continue;

//       if (k === "password") {
//         if (v === null || v === undefined || typeof v !== "string" || v.trim() === "") continue;
//         user.password = encryptPassword(v); // pre-save will hash
//         changed = true;
//         continue;
//       }

//       if (k === "roles") {
//         user.roles = Array.isArray(v) ? v : [];
//         changed = true;
//         continue;
//       }

//       // ✅ fix null check
//       if (v === undefined || v === null || v === "") continue;

//       if (k === "birth_date") {
//         const d = toDate(v);
//         if (!d) continue;
//         user.birth_date = d;
//         changed = true;
//         continue;
//       }

//       user.set(k, v);
//       changed = true;
//     }

//     await user.save();

//     if (changed) {
//       await safeNotify({
//         toRoles: ["ادارة"],
//         module: "USERS",
//         action: "UPDATED",
//         title: "تم تعديل مستخدم",
//         message: `تم تعديل المستخدم: ${user.firstname || ""} ${user.lastname || ""} (${user.tz})`,
//         entity: { kind: "user", id: user._id },
//         meta: { tz: user.tz },
//         createdBy: req.user?._id || null,
//       });
//     }

//     return res.status(200).json({ ok: true, user: sanitize(user) });
//   } catch (err) {
//     logWithSource("User.putU", err);
//     return res.status(500).json({ ok: false, message: err.message });
//   }
// };

// /* ================= deleteU ================= */
// // expects: DELETE /api/users/:tz?from=waiting|active|noActive  (or body.from kept as fallback)
// const deleteU = async (req, res) => {
//   try {
//     const tz = String(req.params.tz ?? "").trim();
//     if (!tz) return res.status(400).json({ ok: false, message: "tz is required" });

//     const from = String(req.query?.from ?? req.body?.from ?? "active");
//     const Model = roomToModel(from) || User;

//     const deleted = await Model.findOneAndDelete({ tz });
//     if (!deleted) return res.status(404).json({ ok: false, message: "User not found" });

//     await safeNotify({
//       toRoles: ["ادارة"],
//       module: "USERS",
//       action: "DELETED",
//       title: "تم حذف مستخدم",
//       message: `تم حذف المستخدم: ${deleted.firstname || ""} ${deleted.lastname || ""} (${deleted.tz})`,
//       entity: { kind: "user", id: deleted._id },
//       meta: { tz: deleted.tz, from },
//       createdBy: req.user?._id || null,
//     });

//     return res.status(200).json({ ok: true, removed: true });
//   } catch (err) {
//     logWithSource("User.deleteU", err);
//     return res.status(500).json({ ok: false, message: err.message });
//   }
// };

// /* ================= getme ================= */
// const getme = async (req, res) => {
//   try {
//     console.log("getme req.user:", req.user);
//     const user = await User.findById(req.user.id).lean();
//     console.log("getme user from DB:", user);
//     if (!user) return res.status(401).json({ code: "USER_NOT_FOUND" });
//     return res.status(200).json({ ok: true, user: sanitize(user) });
//   } catch (err) {
//     logWithSource("User.getme", err);
//     return res.status(500).json({ code: "SERVER_ERROR", message: err.message });
//   }
// };

// const CheckPasswordisGood = async (req, res) => {
//   const { tz, password } = req.body || {};
//   try {
//     if (!tz || !password) return res.status(400).json({ code: "BAD_INPUT", message: "Tz and password are required" });

//     const normTz = String(tz).trim();
//     const user = await User.findOne({ tz: normTz });
//     if (!user) return res.status(401).json({ code: "INVALID_CREDENTIALS", message: "Invalid tz or password" });

//     const ok = await bcrypt.compare(password, user.password);
//     if (!ok) return res.status(200).json({ ok: true, PasswordCorrect: false });

//     return res.status(200).json({ ok: true, PasswordCorrect: true });
//   } catch (error) {
//     logWithSource("User.CheckPasswordisGood", error);
//     return res.status(500).json({ ok: false, code: "SERVER_ERROR", message: error.message });
//   }
// };

// /* ================= uploadPhoto ================= */
// const uploadPhoto = async (req, res) => {
//   try {
//     const tz = String(req.params.tz ?? "").trim();
//     if (!tz) return res.status(400).json({ ok: false, message: "tz is required" });

//     const user = await User.findOne({ tz });
//     if (!user) return res.status(404).json({ ok: false, message: "User not found" });

//     if (!req.file) return res.status(400).json({ ok: false, message: "file is required" });

//     if (user.photo) {
//       try {
//         await deletePhotoC(user.photo);
//       } catch (e) {
//         logWithSource("User.uploadPhoto delete prev", e);
//       }
//     }

//     const uploaded = await uploadPhotoC(req.file, "users");
//     user.photo = uploaded.secure_url;
//     await user.save();

//     await safeNotify({
//       toRoles: ["ادارة"],
//       module: "USERS",
//       action: "PHOTO_UPDATED",
//       title: "تم تحديث صورة مستخدم",
//       message: `تم تحديث صورة المستخدم: ${user.firstname || ""} ${user.lastname || ""} (${user.tz})`,
//       entity: { kind: "user", id: user._id },
//       meta: { tz: user.tz, photo: true },
//       createdBy: req.user?._id || null,
//     });

//     return res.status(200).json({ ok: true, photo: user.photo });
//   } catch (err) {
//     logWithSource("User.uploadPhoto", err);
//     return res.status(500).json({ ok: false, message: err.message });
//   }
// };


// /* ================= Forgot/Reset Password ================= */
// function generateOtp6() {
//   return Math.floor(100000 + Math.random() * 900000).toString();
// }

// const MAX_ATTEMPTS = 5;
// const LOCK_MIN = 10;

// const forgotPassword = async (req, res) => {
//   try {
//     const { tz } = req.body || {};
//     const genericMsg = "إذا كان الحساب مسجّلًا، فسيُرسل رمز إعادة تعيين كلمة المرور إلى بريده الإلكتروني.";

//     const normTz = String(tz ?? "").trim();
//     if (!normTz) return res.json({ ok: true, message: genericMsg });

//     const user = await User.findOne({ tz: normTz });
//     if (!user) return res.json({ ok: true, message: genericMsg });

//     if (user.resetOtpLockedUntil && user.resetOtpLockedUntil > new Date()) {
//       return res.json({ ok: true, message: genericMsg });
//     }

//     const otp = generateOtp6();
//     user.resetOtpHash = sha256(otp);
//     user.resetOtpExpires = new Date(Date.now() + 10 * 60 * 1000);
//     user.resetOtpAttempts = 0;
//     user.resetOtpLockedUntil = undefined;
//     await user.save();

//     await sendResetPasswordEmail(user.email, otp);

//     await safeNotify({
//       toRoles: ["ادارة"],
//       module: "USERS",
//       action: "FORGOT_PASSWORD",
//       title: "طلب إعادة تعيين كلمة المرور",
//       message: `تم طلب OTP للمستخدم (${user.tz})`,
//       entity: { kind: "user", id: user._id },
//       meta: { tz: user.tz },
//       createdBy: user._id,
//     });

//     return res.json({ ok: true, message: genericMsg });
//   } catch (err) {
//     logWithSource("User.forgotPassword", err);
//     return res.status(500).json({ ok: false, message: err.message });
//   }
// };

// const resetPassword = async (req, res) => {
//   try {
//     const { tz, otp, newPassword, confirmPassword } = req.body || {};

//     const normTz = String(tz ?? "").trim();
//     if (!normTz || !otp || !newPassword) return res.status(400).json({ ok: false, message: "Missing fields" });
//     if (String(otp).length !== 6) return res.status(400).json({ ok: false, message: "OTP must be 6 digits" });
//     if (newPassword !== confirmPassword) return res.status(400).json({ ok: false, message: "Passwords do not match" });

//     const user = await User.findOne({ tz: normTz });
//     if (!user) return res.status(400).json({ ok: false, message: "Invalid or expired code" });

//     if (user.resetOtpLockedUntil && user.resetOtpLockedUntil > new Date()) {
//       return res.status(429).json({ ok: false, message: "Too many attempts. Try later." });
//     }

//     if (!user.resetOtpHash || !user.resetOtpExpires || user.resetOtpExpires <= new Date()) {
//       return res.status(400).json({ ok: false, message: "Invalid or expired code" });
//     }

//     const ok = sha256(String(otp)) === user.resetOtpHash;

//     if (!ok) {
//       user.resetOtpAttempts = (user.resetOtpAttempts || 0) + 1;
//       if (user.resetOtpAttempts >= MAX_ATTEMPTS) {
//         user.resetOtpLockedUntil = new Date(Date.now() + LOCK_MIN * 60 * 1000);
//       }
//       await user.save();
//       return res.status(400).json({ ok: false, message: "Invalid or expired code" });
//     }

//     user.password = encryptPassword(newPassword); // pre-save will bcrypt
//     user.resetOtpHash = undefined;
//     user.resetOtpExpires = undefined;
//     user.resetOtpAttempts = 0;
//     user.resetOtpLockedUntil = undefined;
//     await user.save();

//     await safeNotify({
//       toRoles: ["ادارة"],
//       module: "USERS",
//       action: "PASSWORD_RESET",
//       title: "تم تغيير كلمة المرور",
//       message: `تم تغيير كلمة مرور المستخدم (${user.tz})`,
//       entity: { kind: "user", id: user._id },
//       meta: { tz: user.tz },
//       createdBy: user._id,
//     });

//     return res.json({ ok: true, message: "Password reset successfully" });
//   } catch (err) {
//     logWithSource("User.resetPassword", err);
//     return res.status(500).json({ ok: false, message: err.message });
//   }
// };

// /**
// ملاحظة عربية
// ملاحظة عربية
//  *
//  * GET /users/viewPassword/:tz
//  */
// const viewPassword = async (req, res) => {
//   try {
//     console.log("viewPassword params:", req.params);
//     const tz = String(req.params.tz).trim();
//     if (!tz) return res.status(400).json({ ok: false, message: 'tz is required' });

//     // عربيالجمعةالاثنينالخميس: عربيالخميسالاثنينعربيالأحد الثلاثاءعربي password
//     const user = await User.findOne({ tz }).select('+password');
//     if (!user) return res.status(404).json({ ok: false, message: 'User not found' });

//     const stored = user.password;
//     console.log("Stored password format:", stored, isBcryptHash(stored));
// ملاحظة عربية
//     if (isBcryptHash(stored)) {
//       return res.status(200).json({
//         ok: false,
//         canView: false,
//         algo: 'bcrypt',
//         message: 'Cannot view password for old users (bcrypt is one-way). Use reset instead.',
//       });
//     }
//     console.log(isEncrypted(stored));
// ملاحظة عربية
//     if (isEncrypted(stored)) {
//       const plain = decryptPassword(stored);

// ملاحظة عربية
//       // logWithSource(`ADMIN viewed password for tz=${tz}`);

//       return res.status(200).json({
//         ok: true,
//         canView: true,
//         algo: 'enc',
// ملاحظة عربية
//       });
//     }

//     return res.status(400).json({
//       ok: false,
//       canView: false,
//       algo: 'unknown',
//       message: 'Unknown password format',
//     });
//   } catch (err) {
//     return res.status(500).json({ ok: false,
//       canView: false,
//       algo: 'unknown', message: err.message});

//   }
// };

// module.exports = {
//   viewPassword,
//   uploadPhoto,
//   CheckPasswordisGood,
//   register,
//   login,
//   refreshAccessToken,
//   logout,
//   getme,
//   getAllU,
//   getOneU,
//   postU,
//   putU,
//   deleteU,
//   changeRoom,
//   forgotPassword,
//   resetPassword,
// };
