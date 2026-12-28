/** "Notes (2) (2)" is "Notes" and 2. A longer number is part of the name: "Exam (2024)". */
export function unnumber(name: string): { bare: string; n: number } { let bare = name, n = 0; for (let m; (m = /^(.*\S)\s*\((\d{1,3})\)$/.exec(bare)); ) { bare = m[1]; n ||= Number(m[2]); } return { bare, n }; }
/** The name, or the next one that is free: "Notes", "Notes (2)", "Notes (3)". Never a number after a number. `ext`: what comes after the number. */
export function numbered(name: string, taken: (name: string) => boolean, ext = ""): string {
  if (!taken(name + ext)) return name + ext;
  const { bare, n } = unnumber(name); let i = Math.max(2, n + 1); while (taken(`${bare} (${i})${ext}`)) i++; return `${bare} (${i})${ext}`;
}
/** The same for a file: the number goes before the ending. */
export function numberedFile(name: string, taken: (name: string) => boolean, ext = name.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? ""): string { return numbered(name.slice(0, name.length - ext.length), taken, ext); }
