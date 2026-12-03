import { apiRequest } from '../lib/api';
const server = process.env.SERVER;

// Failures reject with an ApiError (lib/api.ts).

export const setAsReady = (id) =>
  apiRequest(`${server}/service/ready`, { method: 'PUT', body: { id }, fallback: "Couldn't mark the service as ready" });

export const setAsNotReady = (id, reason) =>
  apiRequest(`${server}/service/not-ready`, {
    method: 'PUT',
    body: { id, reason },
    fallback: "Couldn't mark the service as not ready",
  });

export const updateStatus = (id, newstatus) =>
  apiRequest(`${server}/service/status`, {
    method: 'PUT',
    body: { id, newstatus },
    fallback: "Couldn't update the service status",
  });
