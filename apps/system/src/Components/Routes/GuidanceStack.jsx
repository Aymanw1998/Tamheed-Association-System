import { JourneyProvider } from "../../journey/JourneyProvider";
import { TourProvider } from "../../tours/TourProvider";

// The journey wraps the help center: every «أرني» and «ابدأ» runs it.
// Loaded only while the guidance is on (GuidanceProviders).
export default function GuidanceStack({ children }) {
  return (
    <JourneyProvider>
      <TourProvider>{children}</TourProvider>
    </JourneyProvider>
  );
}
