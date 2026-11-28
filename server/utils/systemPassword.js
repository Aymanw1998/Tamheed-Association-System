// The system account's password rules (spec الجزء 6; no periodic change since
// the owner's decision of 2026-11-03),
// a temporary password that only ever travels to SYSTEM_ADMIN_EMAIL, and the
// emails sent to that mailbox. Pure functions except resetSystemPassword,
// which takes every side effect as an argument.
const crypto = require("crypto");

const PASSWORD_CHANGE_SCOPE = "password-change";
const PASSWORD_CHANGE_TOKEN_TTL_SEC = 15 * 60;
const RECOVERY_MIN_FAILURES = 3;
const RECOVERY_COOLDOWN_MS = 10 * 60 * 1000;
// Any non-empty password (owner, 2026-11-03).
const MIN_PASSWORD_LENGTH = 1;
const MAX_PASSWORD_LENGTH = 128;
const TEMP_PASSWORD_LENGTH = 16;
// A new IT user's first password: digits only, changed at the first sign-in.
const TEMP_DIGITS_LENGTH = 8;
// No < > & " ': the password is placed in an HTML email body as is.
const TEMP_PASSWORD_CHARSET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^*-_=+?";

const toTime = (value) => {
  if (!value) return NaN;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : NaN;
};

// A temporary password is changed at the next sign-in: a user flagged
// mustChangePassword (a new IT user, owner 2026-11-03), and the system account
// while it has no valid change date (its first password, or a recovery, which
// sets it to 0). No periodic change (owner, 2026-11-03).
function mustChangePassword(user, { isSystem, now = new Date() } = {}) {
  if (user?.mustChangePassword === true) return true;
  if (!isSystem) return false;
  const changed = toTime(user?.passwordChangedAt);
  return Number.isNaN(changed) || changed <= 0;
}

// Sessions end when the password changes, the account is recovered or an
// admin signs the user out everywhere (signedOutAt): a token signed (iat, in
// seconds) before any of them is refused. Whole seconds, so the
// token issued in the same second as the change still works.
//
// cv (Codex, 2026-11-28): the credential version a sign-in checked the
// password against (credentialStamp of the account as read before the check).
// A token that carries it is stale as soon as the account's credentials are
// newer, whatever the clock says: a password changed while the old one was
// being checked ends that sign-in's session at its first use.
function credentialStamp(user) {
  return Math.max(
    ...[user?.passwordChangedAt, user?.recoveredAt, user?.signedOutAt].map(toTime).filter((t) => !Number.isNaN(t)),
    0,
  );
}

function tokenIsStale(iat, user, cv) {
  if (typeof cv === "number" && Number.isFinite(cv) && credentialStamp(user) > cv) return true;
  if (typeof iat !== "number" || !Number.isFinite(iat)) return false;
  return iat < Math.floor(credentialStamp(user) / 1000);
}

// True while a recovery happened less than 10 minutes ago.
function recoveryCoolingDown(user, now = new Date()) {
  const last = toTime(user?.recoveredAt);
  return !Number.isNaN(last) && new Date(now).getTime() - last < RECOVERY_COOLDOWN_MS;
}

function generateTempDigits(randomInt = crypto.randomInt) {
  let out = "";
  for (let i = 0; i < TEMP_DIGITS_LENGTH; i += 1) out += String(randomInt(10));
  return out;
}

function generateTempPassword(randomInt = crypto.randomInt) {
  let out = "";
  for (let i = 0; i < TEMP_PASSWORD_LENGTH; i += 1) {
    out += TEMP_PASSWORD_CHARSET[randomInt(TEMP_PASSWORD_CHARSET.length)];
  }
  return out;
}

// Null when acceptable, else an error code for the client. Any password is
// accepted on every site (owner, 2026-11-03): no minimum length, no other
// rule. It must not be empty, and the 128-character cap only keeps a huge
// body out of the encryption.
function newPasswordProblem(newPassword, currentPassword) {
  if (typeof newPassword !== "string" || newPassword.length < MIN_PASSWORD_LENGTH) return "PASSWORD_REQUIRED";
  if (newPassword.length > MAX_PASSWORD_LENGTH) return "PASSWORD_TOO_LONG";
  return null;
}

// Readable Arabic text for newPasswordProblem codes, worded like the client's
// passwordChange.errors (apps/system/src/i18n/accessStrings.js).
const PASSWORD_PROBLEM_MESSAGES = {
  PASSWORD_REQUIRED: "يجب إدخال كلمة مرور جديدة.",
  PASSWORD_TOO_LONG: `كلمة المرور الجديدة طويلة جدًا (${MAX_PASSWORD_LENGTH} حرفًا على الأكثر).`,
};
const passwordProblemMessage = (code) => PASSWORD_PROBLEM_MESSAGES[code] || "كلمة المرور الجديدة غير صالحة.";

// A placeholder (blank, or the ".local" default) cannot receive mail.
function isUsableSystemEmail(email) {
  const value = String(email ?? "").trim().toLowerCase();
  return Boolean(value) && value.includes("@") && !value.endsWith(".local");
}

function systemEmailWarning(email) {
  if (isUsableSystemEmail(email)) return null;
  return "SYSTEM_ADMIN_EMAIL is blank or a placeholder (.local): system account recovery and alert emails "
    + "cannot be delivered. Set a real mailbox in server/config/.env and restart.";
}

// "owner@example.org" -> "o***@e***.org". Safe to print.
function maskEmail(email) {
  const value = String(email ?? "").trim();
  const at = value.lastIndexOf("@");
  if (at <= 0) return "***";
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";
  return `${local[0]}***@${host[0] || ""}***${tld}`;
}

function passwordChangedAtPatch(user, now = new Date()) {
  return Number.isNaN(toTime(user?.passwordChangedAt)) ? { passwordChangedAt: now } : {};
}

function tempPasswordEmail(tempPassword) {
  const subject = "Tamheed: temporary password for the system account";
  const text = [
    "A temporary password was set for the Tamheed system account.",
    "تم تعيين كلمة مرور مؤقتة لحساب النظام في تمهيد.",
    "",
    `Temporary password / كلمة المرور المؤقتة: ${tempPassword}`,
    "",
    "Sign in with it; you will be asked to choose a new password right away.",
    "سجّل الدخول بها، وسيُطلب منك اختيار كلمة مرور جديدة فورًا.",
  ].join("\n");
  const html = `<div style="font-family:Arial;line-height:1.6">
<p>A temporary password was set for the Tamheed system account.</p>
<p dir="rtl">تم تعيين كلمة مرور مؤقتة لحساب النظام في تمهيد.</p>
<div style="font-size:22px;font-weight:700;letter-spacing:2px;font-family:monospace">${tempPassword}</div>
<p>Sign in with it; you will be asked to choose a new password right away.</p>
<p dir="rtl">سجّل الدخول بها، وسيُطلب منك اختيار كلمة مرور جديدة فورًا.</p>
</div>`;
  return { subject, text, html };
}

function lockoutAlertEmail(failedLoginCount) {
  const subject = "5 failed sign-in attempts on the system account";
  const text = [
    "5 failed sign-in attempts on the system account.",
    "5 محاولات دخول فاشلة متتالية لحساب النظام.",
    "",
    `Consecutive failures so far / عدد المحاولات الفاشلة المتتالية: ${Number(failedLoginCount) || 0}`,
    "The account is not locked. If this was not you, change the password.",
    "الحساب غير محظور. إن لم تكن أنت، غيّر كلمة المرور.",
  ].join("\n");
  return { subject, text, html: `<pre style="font-family:Arial">${text}</pre>` };
}

// Shared by POST /api/user/system/recover and scripts/systemRecover.js.
// The email goes first: if it cannot be sent, nothing is changed and the
// current password keeps working.
async function resetSystemPassword({ user, model, room = "active", email, send, encrypt, generate = generateTempPassword }) {
  const tempPassword = generate();
  await send(String(email).trim(), tempPasswordEmail(tempPassword));
  const patch = {
    password: encrypt(tempPassword),
    passwordChangedAt: new Date(0),
    failedLoginCount: 0,
    lockedAt: null,
    refreshHash: null,
    refreshHashes: [],
    // Ends every session signed before now (tokenIsStale) and starts the cooldown.
    recoveredAt: new Date(),
  };
  await model.update({ tz: user.tz }, patch, room);
  return {
    before: {
      tz: user.tz, firstname: user.firstname, lastname: user.lastname,
      failedLoginCount: Number(user.failedLoginCount) || 0,
      passwordChangedAt: user.passwordChangedAt ?? null,
    },
    after: {
      tz: user.tz, firstname: user.firstname, lastname: user.lastname,
      failedLoginCount: 0, passwordChangedAt: patch.passwordChangedAt, password: "***",
    },
  };
}

module.exports = {
  PASSWORD_CHANGE_SCOPE,
  PASSWORD_CHANGE_TOKEN_TTL_SEC,
  RECOVERY_MIN_FAILURES,
  RECOVERY_COOLDOWN_MS,
  MIN_PASSWORD_LENGTH,
  TEMP_PASSWORD_CHARSET,
  mustChangePassword,
  tokenIsStale,
  credentialStamp,
  recoveryCoolingDown,
  generateTempPassword,
  generateTempDigits,
  TEMP_DIGITS_LENGTH,
  newPasswordProblem,
  passwordProblemMessage,
  isUsableSystemEmail,
  systemEmailWarning,
  maskEmail,
  passwordChangedAtPatch,
  tempPasswordEmail,
  lockoutAlertEmail,
  resetSystemPassword,
};
