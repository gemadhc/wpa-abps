import { authFetch, getRefreshToken, clearTokens } from '../lib/auth';
import { apiRequest, messageFromBody } from '../lib/api';

const server = process.env.SERVER;
const office = process.env.OFFICE;

// Helper to get JWT from localStorage
export const getToken = () => localStorage.getItem('jwtToken');

// Login requests from the same endpoint but store JWT
const requestLogin = (obj) =>
  fetch(`${office}/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // ask for a refresh token so the phone stays signed in (renewed automatically)
    body: JSON.stringify({ ...obj, wantRefreshToken: true })
  });

// Logout: the server revokes the refresh token so it can't be used again
const requestLogout = () =>
  fetch(`${office}/session`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken: getRefreshToken() })
  });

const requestSessionCheck = () =>
  authFetch(`${office}/session`, { method: "GET" });

// ---- Exported Actions ---- //

// These reject with an ApiError (lib/api.ts) instead of resolving with the error.

export const requestGauge = async () =>
  (await apiRequest(`${server}/session/gauge`, { fallback: "Couldn't load your gauge" }))?.list ?? [];

export const requestAddresses = async () =>
  (await apiRequest(`${server}/session/addresses?` + new URLSearchParams({ id: 25 }), {
    fallback: "Couldn't load your addresses",
  }))?.list ?? [];

export const changeDefaultAddress = (newDefault) =>
  apiRequest(`${server}/session/addresses`, {
    method: "PUT",
    body: { newDefault },
    fallback: "Couldn't change the default address",
  });

export const createAddress = (addrObj) =>
  apiRequest(`${server}/session/addresses`, {
    method: "POST",
    body: { obj: addrObj },
    fallback: "Couldn't add the address",
  });

export const checkSession = async () => {
  try {
    const response = await requestSessionCheck();
    const data = await response.json();
    return data.active || false;
  } catch (err) {
    return false;
  }
};

// Returns the server's answer ({ success, token, refreshToken?, user } or
// { success: false, message }). Storing it is the session provider's job:
// useSession().signIn(data).
export const login = async (credentials) => {
  let response;
  try {
    response = await requestLogin(credentials);
  } catch (err) {
    console.error("Login request failed:", err?.message);
    return { success: false, message: "Could not reach the server. Check your connection and try again." };
  }
  const data = await response.json().catch(() => null);
  if (response.ok && data?.success) return data;
  // wrong password (401), inactive account, server trouble: same shape for the login screen
  return { success: false, code: data?.code, message: messageFromBody(data) || "Sign in failed. Please try again." };
};

// Use useSession().signOut() from screens; this is the storage/server half.
export const logout = async () => {
  try {
    await requestLogout();
  } catch (err) {
    console.warn("Logout request failed:", err?.message);
  } finally {
    clearTokens();
  }
};
