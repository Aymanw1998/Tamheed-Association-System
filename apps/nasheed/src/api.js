// Every call goes to /api/nasheed and carries the nasheed cookie (path
// /api/nasheed). Answers { status, ok, data } and never throws.
import { getClientId } from "./clientId";

const BASE = "/api/nasheed";

export const GENERIC_ERROR = "حدث خطأ غير متوقع، حاول مرة أخرى";
export const TOO_MANY = "محاولات كثيرة. حاول مرة أخرى بعد قليل.";
export const NETWORK_ERROR = "لا يوجد اتصال بالخادم. تحقّق من الإنترنت وحاول مرة أخرى.";

let onSignedOut = () => {};
// The session tells the api what to do when a call finds the session gone.
export const setSignedOutHandler = (fn) => { onSignedOut = typeof fn === "function" ? fn : () => {}; };

async function call(path, { method = "GET", body, keepalive = false } = {}) {
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      keepalive,
      credentials: "include",
      cache: "no-store",
      // The tab, for an occasion list's lock (owner, 2026-12-06).
      headers: { "Content-Type": "application/json", "X-Client-Id": getClientId() },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (res.status === 401 && data?.code === "NASHEED_SIGNED_OUT" && path !== "/me") onSignedOut();
    return { status: res.status, ok: res.ok && data?.ok !== false, data: data || {} };
  } catch {
    return { status: 0, ok: false, data: { ok: false, code: "NETWORK" } };
  }
}

// The Arabic text to show for a failed call.
export const errorText = (res, byCode = {}) => {
  if (res?.status === 429) return TOO_MANY;
  if (res?.status === 0) return NETWORK_ERROR;
  const code = res?.data?.code;
  if (code && byCode[code]) return byCode[code];
  return typeof res?.data?.message === "string" && res.data.message ? res.data.message : GENERIC_ERROR;
};

const enc = encodeURIComponent;
const send = (method, path, body) => call(path, { method, body: body ?? {} });

// Anyone: the library, title and lines only.
export const listPublic = () => call("/public");
export const getPublic = (id) => call(`/public/${enc(id)}`);

// «قوائم المناسبات» (owner, 2026-12-06): anyone reads; anyone signed in
// creates, edits and deletes. Body { name, date: "YYYY-MM-DD", items: [id…] },
// and updatedAt when editing.
export const listOccasions = () => call("/occasions");
export const getOccasion = (id) => call(`/occasions/${enc(id)}`);
export const createOccasion = (body) => send("POST", "/occasions", body);
export const updateOccasion = (id, body) => send("PUT", `/occasions/${enc(id)}`, body);
// Only the version shown is deleted (409 otherwise).
export const deleteOccasion = (id, updatedAt) => call(`/occasions/${enc(id)}`, { method: "DELETE", body: { updatedAt } });
// One tab edits a list at a time, as in the main system: 423 { holder } when
// another tab holds it; the heartbeat answers 410 when the lock was lost.
export const lockOccasion = (id) => send("POST", `/occasions/${enc(id)}/lock`);
export const heartbeatOccasion = (id) => send("POST", `/occasions/${enc(id)}/lock/heartbeat`);
export const releaseOccasion = (id) => send("POST", `/occasions/${enc(id)}/lock/release`);
// The tab closing: sendBeacon carries the cookie but no headers, so the tab
// goes in the body.
export function releaseOccasionOnClose(id) {
  const body = new Blob([JSON.stringify({ clientId: getClientId() })], { type: "application/json" });
  if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(`${BASE}/occasions/${enc(id)}/lock/release`, body)) return;
  call(`/occasions/${enc(id)}/lock/release`, { method: "POST", body: {}, keepalive: true });
}

// Sign-in with the Tamheed ID number and password.
export const login = (tz, password) => send("POST", "/login", { tz, password });
export const logout = () => send("POST", "/logout");
export const getMe = () => call("/me");

// nasheeds.create / .edit / .delete (each write its own key)
export const createNasheed = (body) => send("POST", "/", body);
export const updateNasheed = (id, body) => send("PUT", `/${enc(id)}`, body);
// Two or more nasheeds into one new one (owner, 2026-12-05): { title, items: [{ _id, updatedAt }] }.
export const mergeNasheeds = (body) => send("POST", "/merge", body);
export const deleteNasheed = (id) => call(`/${enc(id)}`, { method: "DELETE" });
export const restoreNasheed = (trashId) => send("POST", `/restore/${enc(trashId)}`);

// «سلة المحذوفات» of the nasheed site (owner, 2026-11-30): nasheeds.delete to
// see and restore, nasheeds.purge to delete for good.
export const listTrash = () => call("/trash");
export const restoreFromTrash = (id) => send("POST", `/trash/${enc(id)}/restore`);
export const purgeFromTrash = (id) => call(`/trash/${enc(id)}`, { method: "DELETE" });

// A nasheed's recording (owner, 2026-12-03). Anyone listens; the address
// changes with each new recording, so a kept copy is never an old one.
export const audioUrl = (id, updatedAt) => `${BASE}/public/${enc(id)}/audio?v=${new Date(updatedAt).getTime()}`;

// nasheeds.edit: attach or replace (progress 0..1 while it uploads) and remove.
// Any audio or video file, optionally cut (owner, 2026-12-05): the server
// turns it into MP3. Answers like call(): { status, ok, data }.
export function uploadAudio(id, file, updatedAt, onProgress = () => {}, cut = {}) {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", `${BASE}/${enc(id)}/audio`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch { data = null; }
      if (xhr.status === 401 && data?.code === "NASHEED_SIGNED_OUT") onSignedOut();
      resolve({ status: xhr.status, ok: xhr.status >= 200 && xhr.status < 300 && data?.ok !== false, data: data || {} });
    };
    xhr.onerror = () => resolve({ status: 0, ok: false, data: { ok: false, code: "NETWORK" } });
    const form = new FormData();
    form.append("updatedAt", updatedAt || "");
    form.append("from", cut.from || "");
    form.append("to", cut.to || "");
    form.append("audio", file, file.name);
    xhr.send(form);
  });
}
// Or the sound of one video from a link (YouTube 2026-12-04, other sites
// 2026-12-05), optionally cut, converted on the server.
export const audioFromLink = (id, url, updatedAt, cut = {}) => send("PUT", `/${enc(id)}/audio/link`, { url, updatedAt, from: cut.from || "", to: cut.to || "" });
export const removeAudio = (id, updatedAt) => call(`/${enc(id)}/audio`, { method: "DELETE", body: { updatedAt } });
