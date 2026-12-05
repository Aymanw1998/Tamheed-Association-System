// The site's button icons (owner, 2026-12-04): drawn, not typed. Characters
// like ⏮ ▶ ⏸ ⏭ 🔍 became coloured emoji boxes on the iPhone; these lines take
// the button's own colour and look the same on every phone and computer.
// Each is decorative: the button carries its name in aria-label.
const Svg = ({ children, size = 22, fill = false }) => (
  <svg
    className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false"
    fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
  >
    {children}
  </svg>
);

export const PlayIcon = (p) => <Svg fill {...p}><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" stroke="none" /></Svg>;
export const PauseIcon = (p) => <Svg fill {...p}><rect x="6" y="4.5" width="4" height="15" rx="1.2" stroke="none" /><rect x="14" y="4.5" width="4" height="15" rx="1.2" stroke="none" /></Svg>;
export const PrevIcon = (p) => <Svg fill {...p}><rect x="4.5" y="5" width="2.6" height="14" rx="1" stroke="none" /><path d="M19 6.2v11.6a.9.9 0 0 1-1.4.75L9.4 12.75a.9.9 0 0 1 0-1.5l8.2-5.8A.9.9 0 0 1 19 6.2z" stroke="none" /></Svg>;
export const NextIcon = (p) => <Svg fill {...p}><rect x="16.9" y="5" width="2.6" height="14" rx="1" stroke="none" /><path d="M5 6.2v11.6a.9.9 0 0 0 1.4.75l8.2-5.8a.9.9 0 0 0 0-1.5L6.4 5.45A.9.9 0 0 0 5 6.2z" stroke="none" /></Svg>;
export const SearchIcon = (p) => <Svg {...p}><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 20 20" /></Svg>;
export const CloseIcon = (p) => <Svg {...p}><path d="M6 6l12 12M18 6 6 18" /></Svg>;
export const UploadIcon = (p) => <Svg {...p}><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></Svg>;
export const LinkIcon = (p) => <Svg {...p}><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1" /><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" /></Svg>;
export const ScissorsIcon = (p) => <Svg {...p}><circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M8.6 7.6 20 18M8.6 16.4 20 6" /></Svg>;
export const GripIcon = (p) => <Svg fill {...p}>{[7, 12, 17].flatMap((y) => [9, 15].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" stroke="none" />))}</Svg>;
