import { lazy, Suspense } from "react";

// The system's guidance: the guided journey (its sign-in invitation and the
// guide character) and the help center around it (the "?" button, the
// new-access card, "what's new", the menu's "new" badges).
// Turned off for now by the owner (2026-11-01); set to true to bring it back.
// While off, useJourney()/useTour() answer their built-in "nothing" defaults,
// and the guidance code is not downloaded at all (Codex efficiency review,
// 2026-12-03): it loads on its own only when turned on.
export const GUIDANCE_ENABLED = false;

const GuidanceStack = lazy(() => import("./GuidanceStack"));

export default function GuidanceProviders({ enabled = GUIDANCE_ENABLED, children }) {
  if (!enabled) return children;
  return (
    <Suspense fallback={null}>
      <GuidanceStack>{children}</GuidanceStack>
    </Suspense>
  );
}
