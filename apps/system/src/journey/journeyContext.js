import { createContext, useContext } from "react";

// The guided journey's context on its own (Codex efficiency review,
// 2026-12-03): screens that only ask useJourney() no longer pull the whole
// journey (JourneyProvider, its chapters and actions) into the first bundle.
// Without a JourneyProvider above it answers this "nothing" value.
export const JOURNEY_NOOP = {
  offer: () => false,
  startJourney: async () => false,
  stopJourney: () => {},
  running: false,
  currentChapterId: null,
  settled: false,
  offering: false,
  offerAnswered: false,
  tours: {},
};
export const JourneyContext = createContext(JOURNEY_NOOP);
export const useJourney = () => useContext(JourneyContext);
