/** Tiny tour flags for the first load; the steps and card placement stay in ./steps (loaded with the tour). */
export const TOUR_DONE = "havruta.tour.done";
export const tourDone = () => { try { return localStorage.getItem(TOUR_DONE) === "1"; } catch { return true; } };
export const startTour = () => window.dispatchEvent(new Event("havruta:tour"));
