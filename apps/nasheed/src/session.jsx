import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import * as api from "./api";
import { navigate, usePath } from "./router.jsx";
import { clearAllDrafts } from "./ui/draft";

// Who is signed in: { name } or null for a guest. Guests read; adding,
// editing and building a list need the sign-in (owner, 2026-11-27).
const SessionContext = createContext({ user: null, loading: true, setUser: () => {}, signOut: async () => {} });

export function SessionProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    api.setSignedOutHandler(() => setUser(null));
    Promise.resolve(api.getMe()).then((res) => {
      if (!alive) return;
      setUser(res?.ok && res.data?.user ? res.data.user : null);
      setLoading(false);
    }, () => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const signOut = useCallback(async () => {
    await api.logout();
    clearAllDrafts(); // «خروج» on a shared device keeps no unsaved text
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, loading, setUser, signOut }), [user, loading, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export const useSession = () => useContext(SessionContext);

// May this user do it (Codex, 2026-11-28): one key per operation,
// nasheeds.create, .edit, .delete, .purge, as /me and the sign-in name them.
// Only hides buttons: the server checks each write.
export const can = (user, key) => Array.isArray(user?.permissions) && user.permissions.includes(key);

// The sign-in address that comes back here afterwards.
export const loginPath = (back) => `/login?next=${encodeURIComponent(back || "/")}`;

// Only a path on this site: never another host ("//x", "/\x") or a scheme.
export function safeNext(value) {
  const next = String(value || "");
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
}

// A staff-only screen: a guest is sent to the sign-in, and nothing is shown.
// need: the key the screen's work needs; without it the screen says so.
export function StaffOnly({ need, children }) {
  const { user, loading } = useSession();
  const path = usePath();
  useEffect(() => {
    if (!loading && !user) navigate(loginPath(path));
  }, [loading, user, path]);
  if (loading) return <p className="center muted">جارٍ التحميل…</p>;
  if (!user) return null;
  if (need && !can(user, need)) {
    return (
      <section className="page">
        <p role="alert" className="error">ليس لديك صلاحية لهذا العمل.</p>
        <a href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }}>كل الأناشيد</a>
      </section>
    );
  }
  return children;
}
