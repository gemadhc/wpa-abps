'use client';
import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { getAccessToken, getStoredUser, storeTokens, storeUser, migrateLegacySession } from '../lib/auth';
import { logout } from '../actions/session';

// -------------------------------------------------------
// Who is signed in on this phone.
//
// Storage is owned by lib/auth.tsx (jwtToken, refreshToken, user); this
// provider only mirrors the user into React state and does the routing:
//   not signed in            -> /login
//   still on a temp password -> /reset
//   signed in                -> away from /login and /reset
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
