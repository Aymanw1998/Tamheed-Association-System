// Times for cutting a recording (owner, 2026-12-05): "45", "m:ss" or
// "h:mm:ss", in Western or Arabic-Indic digits. The same rules as
// parseTime in server/services/audioConvert.js; keep them the same.
export const BAD_TIME = "اكتب الوقت هكذا: 1:30 أو 1:02:03";
export const BAD_CUT = "«إلى» يجب أن يكون بعد «من»";

// Seconds, null when empty, NaN when it is not a time.
export function parseTime(value) {
  const text = String(value ?? "").trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
  if (!text) return null;
  if (!/^\d+(:\d{1,2}){0,2}$/.test(text)) return NaN;
  const parts = text.split(":").map(Number);
  if (parts.slice(1).some((n) => n >= 60)) return NaN;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

const two = (n) => String(n).padStart(2, "0");
// 700 → "11:40", 3723 → "1:02:03".
export function clock(seconds) {
  const whole = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

// { error } or { length } (seconds, null when the cut runs to the end or
// there is no cut) for the two fields as typed.
export function checkCut({ from, to }) {
  const start = parseTime(from);
  const end = parseTime(to);
  if (Number.isNaN(start) || Number.isNaN(end)) return { error: BAD_TIME };
  if (end !== null && end <= (start || 0)) return { error: BAD_CUT };
  return { length: end === null ? null : end - (start || 0) };
}
