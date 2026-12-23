/** "2026-12-22" as a day in the reader's language, the same day in every time zone. */
export const fmtDate = (d: string, lang: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(lang === "en" ? "en-GB" : "he-IL", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
