import { Link, usePath } from "./router.jsx";
import { SessionProvider, StaffOnly, loginPath, useSession } from "./session.jsx";
import { Toaster } from "./ui/toast.jsx";
import Library from "./screens/Library.jsx";
import Read from "./screens/Read.jsx";
import Edit from "./screens/Edit.jsx";
import Build from "./screens/Build.jsx";
import Trash from "./screens/Trash.jsx";
import SignIn from "./screens/SignIn.jsx";
import Playlists from "./screens/Playlists.jsx";
import WaveHero from "./ui/WaveHero.jsx";
import { PlayerProvider, usePlayer } from "./player/PlayerProvider.jsx";
import MiniPlayer from "./player/MiniPlayer.jsx";
import { sourceFor } from "./offline/store";
import QuickSearch from "./ui/QuickSearch.jsx";
import { useEffect, useState } from "react";

// The nasheed site (owner, 2026-11-27). Guests read the library; the manager
// (nasheeds.create, .edit, .delete, each its own key) adds, edits, deletes;
// anyone signed in builds a list for the PDF.
//   /            the library        /n/:id       one nasheed
//   /new         a new nasheed      /n/:id/edit  edit one
//   /build       build a list       /login       staff sign-in
//   /trash       «سلة المحذوفات» (nasheeds.delete, owner 2026-11-30)
//   /lists       «قوائمي», /lists/:id one of them (anyone, owner 2026-12-03)
const ID = "([0-9a-fA-F]{24})";

function Screen({ path }) {
  if (path === "/login") return <SignIn />;
  if (path === "/new") return <StaffOnly need="nasheeds.create"><Edit /></StaffOnly>;
  if (path === "/build") return <StaffOnly><Build /></StaffOnly>;
  if (path === "/trash") return <StaffOnly need="nasheeds.delete"><Trash /></StaffOnly>;
  if (path === "/lists") return <Playlists />;
  const list = path.match(/^\/lists\/([a-z0-9]{1,40})$/);
  if (list) return <Playlists id={list[1]} />;
  let m = path.match(new RegExp(`^/n/${ID}/edit$`));
  if (m) return <StaffOnly need="nasheeds.edit"><Edit id={m[1]} /></StaffOnly>;
  m = path.match(new RegExp(`^/n/${ID}$`));
  if (m) return <Read id={m[1]} />;
  return <Library />;
}

// The header «موج الصوت» (owner, 2026-11-28): full on the library, a lower
// strip on the other screens so a nasheed's lines start near the top.
// 🔍 (owner, 2026-12-04) opens the quick search on every page but the
// library, which has its own field.
function Header({ path, onSearch }) {
  const { user, loading, signOut } = useSession();
  return (
    <WaveHero compact={path !== "/"}>
      {path !== "/" && <button type="button" className="wave-search" aria-label="بحث سريع" onClick={onSearch}>🔍</button>}
      <Link to="/lists">قوائمي</Link>
      {!loading && (user ? (
        <>
          <span className="wave-user">{user.name}</span>
          <button type="button" onClick={signOut}>خروج</button>
        </>
      ) : (
        <Link to={loginPath(path + window.location.search)}>دخول</Link>
      ))}
    </WaveHero>
  );
}

function Shell() {
  const path = usePath();
  const { current } = usePlayer();
  const [searching, setSearching] = useState(false);
  useEffect(() => { setSearching(false); }, [path]);
  if (path === "/login") return <Screen path={path} />;
  return (
    <>
      <Header path={path} onSearch={() => setSearching((on) => !on)} />
      {searching && <QuickSearch onClose={() => setSearching(false)} />}
      <main id="main" className={current ? "with-player" : undefined}><Screen path={path} /></main>
      <MiniPlayer />
    </>
  );
}

export default function App() {
  return (
    <SessionProvider>
      {/* The player outlives every page (owner, 2026-12-03). */}
      {/* A nasheed downloaded to the device plays from it, also offline. */}
      <PlayerProvider resolveSource={sourceFor}>
        <Shell />
      </PlayerProvider>
      <Toaster />
    </SessionProvider>
  );
}
