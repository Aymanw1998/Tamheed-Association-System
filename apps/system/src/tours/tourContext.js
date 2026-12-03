import { createContext, useContext } from "react";

// The help center's context on its own (Codex efficiency review, 2026-12-03):
// the menu's "new" badges ask useTour() without pulling the help center into
// the first bundle. Without a TourProvider above it answers "nothing".
export const TOUR_NOOP = { openHelp: () => {}, openWhatsNew: () => {}, state: null, newSections: [] };
export const TourContext = createContext(TOUR_NOOP);
export const useTour = () => useContext(TourContext);
