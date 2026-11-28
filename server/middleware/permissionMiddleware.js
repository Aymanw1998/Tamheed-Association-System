const {
  effectivePermissions, can, isSystemTz,
  isHiddenIt, isItUser, resolveRole, SYSTEM_ACTOR, SYSTEM_ACTOR_NAME,
} = require("../utils/permissions");
const { logWithSource } = require("./logger");
const { LOCKED_MESSAGE, isLocked } = require("../utils/loginLockout");
const { tokenIsStale } = require("../utils/systemPassword");
const { sessionEnded } = require("../utils/refreshSessions");

const FORBIDDEN_BODY = { code: "FORBIDDEN", message: "لا توجد صلاحية" };
const PASSWORD_CHANGE_SCOPE = "password-change";
const PASSWORD_CHANGE_REQUIRED = { code: "PASSWORD_CHANGE_REQUIRED", message: "يجب تغيير كلمة المرور أولًا" };

// Loaded lazily so requiring this file does not pull in the database layer.
async function defaultFindActiveUserByTz(tz) {
  const { UserModelDef } = require("../Entities/User/User.model");
  const result = await UserModelDef.get({ tz }, "active");
  if (result?.success && Array.isArray(result.result) && result.result.length > 0) {
    return result.result[0];
  }
  return null;
}

// Runs after requireAuth. The JWT outlives permission changes, so the user is
// re-read from the active room on every request. A "password-change" token
// (expired system password) is refused unless allowPasswordChange is set.
function createLoadActor({ findActiveUserByTz, systemTz, allowPasswordChange = false } = {}) {
  return async function loadActor(req, res, next) {
    try {
      if (req.user?.scope && !(allowPasswordChange && req.user.scope === PASSWORD_CHANGE_SCOPE)) {
        return res.status(403).json(PASSWORD_CHANGE_REQUIRED);
      }
      const tz = req.user?.tz;
      const user = tz ? await findActiveUserByTz(tz) : null;
      if (!user) return res.status(401).json({ code: "NO_ACTIVE" });
      // Signed before the last password change, recovery or admin sign-out, or
      // its device was signed out from "my devices": that session ended.
      // cv: the credentials the sign-in checked (Codex, 2026-11-28).
      if (tokenIsStale(req.user?.iat, user, req.user?.cv) || sessionEnded(req.user?.sid, user)) {
        return res.status(401).json({ code: "TOKEN_STALE", message: "انتهت الجلسة، سجّل الدخول من جديد" });
      }

      const actorTz = String(user.tz || "");
      const realSystemTz = systemTz === undefined ? process.env.SYSTEM_ADMIN_TZ : systemTz;
      const isRealSystem = isSystemTz(actorTz, realSystemTz);
      // An IT user with no role acts as the system; only 000000000 skips the lock.
      const hidden = !isRealSystem && isHiddenIt(user, { systemTz: realSystemTz });
      const isSystem = isRealSystem || hidden;
      // Signed in before the code and passkey step, or before he became one of
      // these: only a session from that step counts (req.user.strong).
      const needsStrong = isRealSystem || (isItUser(user) && !resolveRole(user));
      if (needsStrong && !req.user?.scope && req.user?.strong !== true) {
        return res.status(401).json({ code: "TOKEN_STALE", message: "انتهت الجلسة، سجّل الدخول من جديد" });
      }
      if (isLocked(user, { isSystem: isRealSystem })) {
        return res.status(423).json({ code: "ACCOUNT_LOCKED", message: LOCKED_MESSAGE });
      }

      const name = `${user.firstname || ""} ${user.lastname || ""}`.trim();
      req.actor = {
        id: String(user._id ?? ""),
        tz: actorTz,
        name,
        role: resolveRole(user),
        grants: Array.isArray(user.permissionGrants) ? user.permissionGrants : [],
        revokes: Array.isArray(user.permissionRevokes) ? user.permissionRevokes : [],
        permissions: effectivePermissions(user, { isSystem }),
        isSystem,
        ...(hidden && { hidden: true }),
        user,
      };
      return next();
    } catch (error) {
      logWithSource("permissionMiddleware.loadActor", error);
      return next(error);
    }
  };
}

// Through the short user cache (services/actorCache): requests that arrive
// together share one read, and a user is read again after 5 s or any user write.
const cachedFindActiveUserByTz = (tz) => require("../services/actorCache").sharedCache(defaultFindActiveUserByTz).get(tz);

const loadActor = createLoadActor({ findActiveUserByTz: cachedFindActiveUserByTz });
// Only for POST /api/auth/change-password.
const loadActorAllowingPasswordChange = createLoadActor({
  findActiveUserByTz: cachedFindActiveUserByTz, allowPasswordChange: true,
});

function requirePermission(...keys) {
  return (req, res, next) => {
    const set = req.actor?.permissions;
    if (set && keys.some((key) => can(set, key))) return next();
    return res.status(403).json(FORBIDDEN_BODY);
  };
}

// True when `identity` (a route param) names the actor: their tz, or their DB
// id unless tzOnly. A blank identity never matches.
function isSelf(actor, identity, { tzOnly = false } = {}) {
  const target = String(identity ?? "").trim();
  if (!target || !actor) return false;
  if (target === String(actor.tz ?? "").trim()) return true;
  return !tzOnly && target === String(actor.user?._id ?? "").trim();
}

// The actor may act on their own record (req.params[paramName]); anyone else
// needs one of the keys.
function requireSelfOr(paramName, ...keys) {
  const permitted = requirePermission(...keys);
  return (req, res, next) =>
    isSelf(req.actor, req.params?.[paramName]) ? next() : permitted(req, res, next);
}

function actorLabel(actor) {
  if (actor?.isSystem) return { actor: SYSTEM_ACTOR, actorName: SYSTEM_ACTOR_NAME };
  const tz = String(actor?.tz || "");
  return { actor: tz, actorName: actor?.name || tz };
}

// An administrator's own permissions route, open while IT's switch is on.
// Required here on use: permissionRules needs nothing from this file.
const adminPowersGate = (req, res, next) => (
  req.actor?.hidden === true || require("../utils/permissionRules").isAdminWithPowers(req.actor)
    ? next() : res.status(403).json(FORBIDDEN_BODY)
);

module.exports = { createLoadActor, loadActor, loadActorAllowingPasswordChange, requirePermission, requireSelfOr, adminPowersGate, isSelf, actorLabel };
