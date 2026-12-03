import { apiRequest } from '../lib/api';
const server = process.env.SERVER;

// Failures reject with an ApiError (lib/api.ts).

export const requestDispatch = async (date) => {
  const data = await apiRequest(`${server}/dispatch?` + new URLSearchParams({ date }), {
    fallback: "Couldn't load the dispatch list",
  });
  return data.list;
};

export const requestBins = async (date) => {
  const data = await apiRequest(`${server}/dispatch/bins?` + new URLSearchParams({ date }), {
    fallback: "Couldn't load the bins",
  });
  return data.list;
};
