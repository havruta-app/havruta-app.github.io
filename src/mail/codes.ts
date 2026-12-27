/** Course numbers in their different written forms. Small and used on the first screen, so apart from the matching itself. */
/** "02340218" also appears as "234218" and "0234-0218"; other codes as written. */
export function codeForms(code: string): string[] {
  const d = code.replace(/\D/g, "");
  if (d.length < 5) return [];
  const out = new Set([d]);
  if (d.length === 8 && d[0] === "0" && d[4] === "0") out.add(d.slice(1, 4) + d.slice(5));
  if (d.length === 6) out.add(`0${d.slice(0, 3)}0${d.slice(3)}`);
  return [...out];
}

/** Code from the course record: the saved code, else the leading digits of the short name. */
export function courseCodeOf(c: { courseCode?: string; shortname?: string }): string {
  return c.courseCode || c.shortname?.match(/\d{5,}/)?.[0] || "";
}
