/** On which page a file was left, on this device: it opens there, and its small picture shows that page. */
const KEY = "havruta.pdf.at", MAX = 300;
const all = (): Record<string, number> => { try { const x = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown; return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, number>) : {}; } catch { return {}; } };
/** Counted from 0. */
export const pageLeft = (id: string): number => { const n = all()[id]; return Number.isInteger(n) && n > 0 ? n : 0; };
let tell: ((id: string, page: number) => void) | undefined;
/** The other devices hear it too (sync/live.ts). */
export const onLeft = (f?: typeof tell) => { tell = f; };
export function leftAt(id: string, page: number) {
  const { [id]: was, ...rest } = all(); if ((was ?? 0) === page) return; tell?.(id, page);
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(rest), ...(page ? [[id, page] as const] : [])].slice(-MAX)))); } catch { /* opens at the start */ }
}
