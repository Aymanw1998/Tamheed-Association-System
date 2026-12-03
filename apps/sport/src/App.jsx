import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { getMe, getNotices, logout, signInWithCard } from "./api.js";
import { signInFromCard } from "./cardLogin";
import PasskeyOffer from "./PasskeyOffer.jsx";
import { InstallAppButton } from "./pwa/InstallApp";
import LoginPage from "./LoginPage.jsx";
import HomePage from "./HomePage.jsx";
import NoticesPage from "./NoticesPage.jsx";
import { markSeen, readSeen, unseenCount } from "./noticesSeen";
import StadiumHeader from "./StadiumHeader.jsx";
import BottomTabs from "./BottomTabs.jsx";
import { Ball } from "./Art.jsx";
import AppChrome from "./pwa/AppChrome.jsx";
import { clearApiCache } from "./pwa/clearApiCache";
import { unsubscribeSport } from "./pwa/pushOptIn";
import { hasSeenGuide, markGuideSeen } from "./guide/guideSteps.js";
import { GUIDE_ENABLED } from "./guide/guideSwitch.js";
import { attachRefresh } from "./refreshOnReturn";

import { openLiveMe } from "./liveMe";
import { clearSignOutPending, finishPendingSignOut, markSignOutPending, signOutReached } from "./pendingSignOut";

// The guide and its drawings (DiceBear) download only when it opens; it is
// off for now (guideSwitch.js), so not at all (Codex efficiency review, 2026-12-03).
const FirstVisitGuide = lazy(() => import("./guide/FirstVisitGuide.jsx"));

// Session ended: forget cached answers and stop pushes for this device (best effort, 3s cap).
async function endSession() {
  await Promise.race([unsubscribeSport(), new Promise((resolve) => setTimeout(resolve, 3000))]).catch(() => {});
  await clearApiCache();
}

export default function App() {
  const [state, setState] = useState("loading"); // loading | out | in | error
  const [me, setMe] = useState(null);
  // A notice push opens the site on /?tab=notices.
  const [tab, setTab] = useState(() => (new URLSearchParams(window.location.search).get("tab") === "notices" ? "notices" : "home"));
  // The notices with the student they were read for: only that student's
  // list is ever shown or marked seen.
  const [noticeBox, setNoticeBox] = useState({ key: "", list: [] });
  const [noticesFailed, setNoticesFailed] = useState(false);
  const [seenBefore, setSeenBefore] = useState(0);
  const [guideOpen, setGuideOpen] = useState(false);
  // A sign-in card that was refused (cancelled by a newer card): shown on the sign-in page.
  const [cardError, setCardError] = useState("");

  const closeGuide = () => {
    markGuideSeen();
    setGuideOpen(false);
  };

  const load = async () => {
    try {
      // A sign-out that never reached the server is finished first; until
      // then the session is not brought back (pendingSignOut.js).
      if (!(await finishPendingSignOut(async () => (await logout()).status))) {
        setState("out");
        return;
      }
      const r = await getMe();
      if (r.status === 401) {
        setState("out");
        return endSession();
      }
      if (!r.ok) return setState("error");
      setMe(r.data);
      setState("in");
      if (GUIDE_ENABLED && !hasSeenGuide()) setGuideOpen(true);
    } catch {
      setState("error");
    }
  };

  // Opened from a sign-in card's QR: sign this phone in with it first.
  useEffect(() => {
    (async () => {
      try {
        const card = await signInFromCard({ location: window.location, history: window.history, signIn: signInWithCard });
        if (card.tried && card.ok) { clearSignOutPending(); await clearApiCache(); }
        if (card.tried && !card.ok) setCardError(card.message || "البطاقة غير صالحة. اطلب بطاقة جديدة من المرشد");
      } catch {
        // The usual sign-in page is shown.
      }
      load();
    })();
  }, []);

  // While signed in, reload quietly when the app comes back to the screen, so
  // changes the staff made (stats, attendance, name, photo) show without signing in again.
  const stateRef = useRef(state);
  stateRef.current = state;
  const reloadQuietly = useRef(null);
  reloadQuietly.current = async () => {
    if (stateRef.current !== "in") return;
    try {
      const r = await getMe();
      if (r.status === 401) {
        setState("out");
        return endSession();
      }
      if (r.ok) setMe(r.data);
    } catch {
      // Keep what is on screen; the next return tries again.
    }
  };
  useEffect(() => attachRefresh(() => reloadQuietly.current()), []);

  // While signed in, the server tells us at once when staff change this player.
  // The stream closes on logout or 401 (state leaves "in") and reopens with backoff.
  const signedIn = state === "in";
  useEffect(() => {
    if (!signedIn) return undefined;
    return openLiveMe(() => reloadQuietly.current());
  }, [signedIn]);

  const onLogout = async () => {
    // Unsubscribe first: it needs the sport cookie that logout removes.
    await endSession();
    // On a network failure we still leave the screen, and remember the
    // sign-out until the server gets it (pendingSignOut.js).
    let status = 0;
    try {
      status = (await logout())?.status || 0;
    } catch {
      status = 0;
    }
    if (!signOutReached(status)) markSignOutPending();
    setMe(null);
    setNoticeBox({ key: "", list: [] });
    setTab("home");
    setGuideOpen(false);
    setState("out");
  };

  // Another student signed in (on a shared phone, or in another tab): nothing
  // of the previous one stays, and the "seen" marks are this student's.
  const studentKey = me?.student?.key || "";
  const recheckedFor = useRef(null);
  const notices = noticeBox.key === studentKey ? noticeBox.list : [];
  useEffect(() => {
    setNoticesFailed(false);
    setSeenBefore(readSeen(studentKey));
  }, [studentKey]);

  // The notices are read again with every new card (sign-in, return to the
  // app, a live change). Best effort: the card shows even when they fail; a
  // 401 ends the session like /me does.
  useEffect(() => {
    if (state !== "in") return undefined;
    let gone = false;
    const owner = studentKey;
    Promise.resolve()
      .then(() => getNotices())
      .then((r) => {
        if (gone) return;
        if (r.ok && (r.data?.key || "") !== owner) {
          // The cookie now belongs to another student (signed in from another
          // tab): read the card again rather than show their notices on this
          // one, and drop the list shown so far, even if that read fails.
          setNoticeBox({ key: "", list: [] });
          if (recheckedFor.current !== owner) {
            recheckedFor.current = owner;
            reloadQuietly.current();
          }
        } else if (r.ok) {
          setNoticeBox({ key: owner, list: r.data?.notices || [] });
          setNoticesFailed(false);
        } else if (r.status === 401) {
          setNoticeBox({ key: "", list: [] });
          setState("out");
          endSession();
        } else setNoticesFailed(true);
      })
      .catch(() => !gone && setNoticesFailed(true));
    return () => {
      gone = true;
    };
  }, [state, me, studentKey]);

  // Opening the notices tab marks what is there as seen; the "new" marks stay
  // for this visit (seenBefore is read when the tab opens).
  const openTab = (next) => {
    if (next === "notices" && tab !== "notices") setSeenBefore(readSeen(studentKey));
    setTab(next);
  };
  useEffect(() => {
    if (tab === "notices" && noticeBox.key === studentKey) markSeen(noticeBox.list, studentKey);
  }, [tab, noticeBox, studentKey]);

  const chrome = <AppChrome aboveTabs={state === "in"} />;
  if (state === "loading") {
    return (
      <>
        <div className="center-note">
          <Ball className="loading-ball" />
          <p>جارٍ التحميل…</p>
        </div>
        {chrome}
      </>
    );
  }
  if (state === "out") return (<><LoginPage onSignedIn={() => { clearSignOutPending(); load(); }} notice={cardError} />{chrome}</>);
  if (state === "error") {
    return (
      <>
        <div className="center-note">
          <p>حدث خطأ، حاول مرة أخرى</p>
          <button className="btn" onClick={load}>إعادة المحاولة</button>
        </div>
        {chrome}
      </>
    );
  }

  return (
    <div className="app">
      <StadiumHeader firstname={me.student.firstname} onLogout={onLogout} onHelp={GUIDE_ENABLED ? () => setGuideOpen(true) : undefined} />
      <main className="content">
        {tab === "home" && !guideOpen && <PasskeyOffer key={studentKey} account={studentKey} />}
        {tab === "home" && <InstallAppButton className="btn btn-ghost install-app" />}
        {/* key: each tab's page fades in when it opens (2026-11-08). */}
        <div key={tab} className="tab-enter">
          {tab === "home" ? <HomePage me={me} /> : <NoticesPage notices={notices} seenBefore={seenBefore} failed={noticesFailed} />}
        </div>
      </main>
      {chrome}
      <BottomTabs tab={tab} onChange={openTab} badges={{ notices: tab === "notices" ? 0 : unseenCount(notices, readSeen(studentKey)) }} />
      {guideOpen && (
        <Suspense fallback={null}>
          <FirstVisitGuide firstname={me.student.firstname} gender={me.student.gender} onClose={closeGuide} />
        </Suspense>
      )}
    </div>
  );
}
