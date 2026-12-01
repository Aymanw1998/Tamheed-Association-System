// The reader chooses the font of the nasheeds (owner, 2026-12-01): a few
// Arabic fonts, the choice kept on this device only. The PDF made on this
// device uses the same font.
export const FONTS = [
  { id: "plex", name: "عادي", family: "'IBM Plex Sans Arabic', 'IBM Plex Sans', Arial, sans-serif" },
  { id: "naskh", name: "نسخ", family: "'Noto Naskh Arabic', 'IBM Plex Sans Arabic', serif" },
  { id: "amiri", name: "أميري", family: "'Amiri', 'IBM Plex Sans Arabic', serif" },
  { id: "scheherazade", name: "تشكيل واضح", family: "'Scheherazade New', 'IBM Plex Sans Arabic', serif" },
];

const KEY = "nasheed.font";

export const fontOf = (id) => FONTS.find((f) => f.id === id) || FONTS[0];

// Storage can be missing or blocked (a private window); the default font is
// used then.
export function readFont() {
  try { return fontOf(window.localStorage.getItem(KEY)); } catch { return FONTS[0]; }
}

export function saveFont(id) {
  try { window.localStorage.setItem(KEY, fontOf(id).id); } catch { /* kept for this visit only */ }
}
