// features/actions/employee.js

import { apiRequest } from '../lib/api';
const server = process.env.OFFICE;

// Each one resolves with the server's data, or rejects with an ApiError
// (lib/api.ts) whose message can be shown to the user.

export const fetchEmployeesAPI = () =>
  apiRequest(`${server}/employee/list`, { fallback: "Failed to fetch employees" });

export const fetchEmployeeByIdAPI = (id) =>
  apiRequest(`${server}/employee?${new URLSearchParams({ id })}`, { fallback: "Failed to fetch employee" });

export const updateEmployeeAPI = (id, obj) =>
  apiRequest(`${server}/employee`, { method: "PUT", body: { id, obj }, fallback: "Failed to update employee" });

export const deleteEmployeeAPI = (id) =>
  apiRequest(`${server}/employee?${new URLSearchParams({ id })}`, { method: "DELETE", fallback: "Failed to delete employee" });

export const createNewEmployee = async (obj) =>
  (await apiRequest(`${server}/employee`, { method: "POST", body: { obj }, fallback: "Failed to create employee" })).id;

export const deactivateMe = (id) =>
  apiRequest(`${server}/employee/deactivate`, { method: "POST", body: { id }, fallback: "Failed to deactivate employee" });

export const activateMe = (id) =>
  apiRequest(`${server}/employee/activate`, { method: "POST", body: { id }, fallback: "Failed to activate employee" });

export const resetEmployeePassword = (id) =>
  apiRequest(`${server}/employee/reset`, { method: "POST", body: { id }, fallback: "Failed to reset password" });

export const requestCerts = async (id) =>
  (await apiRequest(`${server}/employee/certification?${new URLSearchParams({ id })}`, { fallback: "Failed to fetch certifications" })).list;

export const updateCertification = (obj) =>
  apiRequest(`${server}/employee/certification`, { method: "PUT", body: obj, fallback: "Failed to update certification" });

export const createCertification = (obj) =>
  apiRequest(`${server}/employee/certification`, { method: "POST", body: obj, fallback: "Failed to create certification" });

export const removeCertification = (id) =>
  apiRequest(`${server}/employee/certification`, { method: "DELETE", body: { id }, fallback: "Failed to remove certification" });

/**
 * Resolves with { success, user, token, refreshToken? } - a fresh login for this phone.
 * currentPassword: needed when changing a password (not when replacing a temporary one).
 */
export const updatePassword = (newpassword, currentPassword) =>
  apiRequest(`${server}/employee/password`, {
    method: "PUT",
    // the server signs out every other device; ask for a new refresh token for this one
    body: { newpassword, wantRefreshToken: true, ...(currentPassword ? { current_password: currentPassword } : {}) },
    fallback: "Could not save the new password. Please try again.",
  });

export const requestIfActivated = () =>
  apiRequest(`${server}/employee/isActivated`, { fallback: "Failed to check the account" });
