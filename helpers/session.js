'use client';
import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { getAccessToken, getStoredUser, storeTokens, storeUser, migrateLegacySession, SESSION_ENDED_EVENT, verifySession } from '../lib/auth';
import { logout } from '../actions/session';

// -------------------------------------------------------
// Who is signed in on this phone.
//
// Storage is owned by lib/auth.tsx (jwtToken, refreshToken, user); this
// provider only mirrors the user into React state and does the routing:
//   not signed in            -> /login
//   still on a temp password -> /reset
//   signed in                -> away from /login and /reset
//   session ended            -> /login (the server refused the sign-in and it
//                               couldn't be renewed: lib/auth.tsx endSession)
// Sign in / out only through signIn() and signOut() so storage and state
// never disagree.
// -------------------------------------------------------

const SessionContext = createContext();

export const SessionProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const router = useRouter();
  const pathname = usePathname();

  // Load the saved sign-in on mount
  useEffect(() => {
    migrateLegacySession();
    const storedUser = getStoredUser();
    if (getAccessToken() && storedUser) setUser(storedUser);
    setLoading(false);
    // opened with an old sign-in: renew it, or end it if the server refuses it
    verifySession().catch(() => {});
  }, []);

  // The session is no longer valid: forget the user, the redirect below goes to /login
  useEffect(() => {
    const onEnded = () => setUser(null);
    // signed out (or the session ended) in another tab of the app
    const onStorage = (e) => {
      if (e.key === null || (e.key === 'jwtToken' && !e.newValue)) setUser(null);
    };
    window.addEventListener(SESSION_ENDED_EVENT, onEnded);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SESSION_ENDED_EVENT, onEnded);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Redirect logic
  useEffect(() => {
    if (loading) return;

    if (!user) {
      if (pathname !== '/login') router.replace('/login');
      return;
    }
    if (!user.account_activated) {
      if (pathname !== '/reset') router.replace('/reset');
      return;
    }
    if (pathname === '/login' || pathname === '/reset') router.replace('/');
  }, [user, pathname, router, loading]);

  /** Store a login response ({ token, refreshToken?, user }) - from /session or a password change. */
  const signIn = useCallback((data) => {
    storeTokens(data.token, data.refreshToken);
    storeUser(data.user);
    setUser(data.user);
  }, []);

  /** Revoke this phone's login on the server (when reachable) and forget it here. */
  const signOut = useCallback(async () => {
    await logout();
    setUser(null);
  }, []);

  // `session` kept for the screens that only check whether someone is signed in
  const session = user ? { user } : null;

  return (
    <SessionContext.Provider value={{ session, user, loading, signIn, signOut }}>
      {children}
    </SessionContext.Provider>
  );
};

export const useSession = () => useContext(SessionContext);
