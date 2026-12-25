/**
 * A course's name without its number: "02340218 - מבני נתונים 1" and "מבני נתונים 1 (0368-1105-01)" are both one name
 * and a number that takes half the card on a phone. Only a long number at the start or the end goes; "1", "2מ" and years stay.
 */
const NUM = String.raw`\d+(?:[.\-_/]\d+)*`, EDGE = String.raw`[\s\-–—:|_,.]*`;
const HEAD = new RegExp(`^[\\s([]*(${NUM})(?![\\d\\p{L}"'״׳])[\\s)\\]]*${EDGE}`, "u"), TAIL = new RegExp(`${EDGE}(?<![\\d\\p{L}])[([]?(${NUM})[\\s)\\]]*$`, "u");
const YEARS = /^(?:19|20)\d{2}(?:[.\-_/](?:\d{2}|(?:19|20)\d{2}))?$/;
const isCode = (s: string) => s.replace(/\D/g, "").length >= 5 && !YEARS.test(s);
export function shortName(full: string): string {
  let s = full.trim();
  for (const re of [HEAD, TAIL]) { const m = re.exec(s); if (m && isCode(m[1])) s = re === HEAD ? s.slice(m[0].length).trim() : s.slice(0, m.index).trim(); }
  return (s.match(/\p{L}/gu)?.length ?? 0) >= 2 ? s : full;
}
/** Two groups of one course in the same semester look the same without the number, so these keep it. */
export function twinNames(courses: { fullname: string; semester?: string }[]): Set<string> {
  const by = new Map<string, Set<string>>();
  for (const c of courses) { const k = `${c.semester ?? ""}|${shortName(c.fullname)}`; by.set(k, (by.get(k) ?? new Set()).add(c.fullname)); }
  return new Set([...by.values()].filter((x) => x.size > 1).flatMap((x) => [...x]));
}
