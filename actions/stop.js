import { apiRequest } from '../lib/api';
const server = process.env.SERVER;

// Failures reject with an ApiError (lib/api.ts).

export const requestStop = (id) =>
  apiRequest(`${server}/stop?` + new URLSearchParams({ id }), { fallback: "Couldn't load the stop" });

export const updateStop = (obj) =>
  apiRequest(`${server}/stop`, { method: 'PUT', body: obj, fallback: "Couldn't update the stop" });

export const requestServices = async (id) => {
  const data = await apiRequest(`${server}/stop/services?` + new URLSearchParams({ id }), {
    fallback: "Couldn't load the services",
  });
  return data.list;
};

export const completeStop = (id) =>
  apiRequest(`${server}/stop/complete`, { method: 'PUT', body: { stopID: id }, fallback: "Couldn't complete the stop" });
