import { authFetch, storeTokens, getRefreshToken } from '../lib/auth';

const server = process.env.SERVER;
const office = process.env.OFFICE;

// Helper to get JWT from localStorage
export const getToken = () => localStorage.getItem('jwtToken');

// Fetch wrappers with JWT
// (authFetch adds the login token and renews it when needed - lib/auth.tsx)
const request = (id) =>
  authFetch(`${server}/session/addresses?` + new URLSearchParams({ id }), { method: "GET" });

const requestGau = ()=> 
  authFetch(`${server}/session/gauge`, { method: "GET" });

const updateDefault = (newDefault) =>
  authFetch(`${server}/session/addresses`, {
    method: "PUT",
    body: JSON.stringify({ newDefault })
  });

const create = (obj) =>
  authFetch(`${server}/session/addresses`, {
    method: "POST",
    body: JSON.stringify({ obj })
  });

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

export const requestGauge = async () => {
  try {
    const response = await requestGau();
    const data = await response.json();
    return data.list;
  } catch (err) {
    return err;
  }
};

export const requestAddresses = async () => {
  try {
    const response = await request(25);
    const data = await response.json();
    return data.list;
  } catch (err) {
    return err;
  }
};

export const changeDefaultAddress = async (newDefault) => {
  try {
    const response = await updateDefault(newDefault);
    const data = await response.json();
    return data;
  } catch (err) {
    return err;
  }
};

export const createAddress = async (addrObj) => {
  try {
    const response = await create(addrObj);
    const data = await response.json();
    return data;
  } catch (err) {
    return err;
  }
};

export const checkSession = async () => {
  try {
    const response = await requestSessionCheck();
    const data = await response.json();
    return data.active || false;
  } catch (err) {
    return false;
  }
};

export const login = async (credentials) => {
  try {
    const response = await requestLogin(credentials);
    const data = await response.json();

    if (data.success && data.token) {
      // Store JWT (+ refresh token, when the server issues one) in localStorage
      storeTokens(data.token, data.refreshToken);
      localStorage.setItem('user', JSON.stringify(data.user));
      return data
    } else {
      console.log("Login failed...");
      return data;
    }
  } catch (err) {
    console.error("Login error:", err);
    return false;
  }
};

export const logout = async () => {
  try {
    await requestLogout();
  } catch (err) {
    console.warn("Logout request failed:", err);
  } finally {
    // Remove tokens and user info from storage
    localStorage.removeItem('jwtToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('user');
  }
};
