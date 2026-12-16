import { apiRequest } from '../lib/api';
const server = process.env.SERVER;
const office = process.env.OFFICE;

// Failures reject with an ApiError (lib/api.ts).

export const requestReport = async (id) => {
  const data = await apiRequest<{ Report?: unknown[] }>(`${office}/report?` + new URLSearchParams({ id }), {
    fallback: "Couldn't load the report",
  });
  return data?.Report?.length ? data.Report[0] : {};
};

export const updateReport = (obj) =>
  apiRequest(`${server}/report`, { method: 'PUT', body: { obj }, fallback: "Couldn't update the report" });

// PUT { id, obj } to one section of the report
const sectionUpdater = (url) => (obj, id) =>
  apiRequest(url, { method: 'PUT', body: { id, obj }, fallback: "Couldn't update the report" });

export const updateApproved = sectionUpdater(`${server}/report/approved`);
export const updateAssembly = sectionUpdater(`${server}/assembly`);
export const updateFinalDC = sectionUpdater(`${server}/report/finalDC`);
export const updateFinalRP = sectionUpdater(`${server}/report/finalRP`);
export const updateFinalSystem = sectionUpdater(`${server}/report/finalSystem`);
export const updateFinalXVB = sectionUpdater(`${server}/report/finalXVB`);
export const updateAG = sectionUpdater(`${server}/report/ag`);
export const updateInitialDC = sectionUpdater(`${server}/report/initialDC`);
export const updateInitialRP = sectionUpdater(`${server}/report/initialRP`);
export const updateInitialXVB = sectionUpdater(`${server}/report/initialXVB`);
export const updateParts = sectionUpdater(`${server}/report/parts`);
export const updateRemarks = sectionUpdater(`${server}/report/remarks`);
export const updateSystem = sectionUpdater(`${server}/report/system`);
export const updateRemoved = sectionUpdater(`${server}/report/removed`);

// (status, id) -> PUT { id, newStatus }. Kept on /report/removed as before.
export const updateStatus = (id, newStatus) =>
  apiRequest(`${server}/report/removed`, { method: 'PUT', body: { id, newStatus }, fallback: "Couldn't update the report" });
