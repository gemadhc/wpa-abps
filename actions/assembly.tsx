import { apiRequest } from '../lib/api';
const server = process.env.SERVER;
const office = process.env.OFFICE;

// Failures reject with an ApiError (lib/api.ts).

export const requestAssembly = async (id) => {
  const data = await apiRequest<{ Assembly?: unknown[] }>(`${office}/assembly?` + new URLSearchParams({ id }), {
    fallback: "Couldn't load the assembly",
  });
  return data?.Assembly?.length ? data.Assembly[0] : {};
};

export const updateAssembly = (obj) =>
  apiRequest(`${server}/assembly`, { method: 'PUT', body: { obj }, fallback: "Couldn't update the assembly" });

export const createAssembly = (addressID, stopID) =>
  apiRequest(`${server}/assembly`, { method: 'POST', body: { stopID, addressID }, fallback: "Couldn't create the assembly" });
