/** Small guards for data that comes from outside (network, storage, other people). */

/** A link that is safe to put in href: http(s), mailto, or an in-app hash route. Anything else (javascript:, data:, …) gives undefined. */
export function safeHref(raw: unknown, opts: { allowHttp?: boolean } = {}): string | undefined {
  if (typeof raw !== "string") return undefined;
  const s = raw.trim();
  if (!s) return undefined;
  if (/^#\/?[\w\-/?=&.%~:+]*$/.test(s)) return s;
  try {
    const u = new URL(s);
    if (u.protocol === "https:" || u.protocol === "mailto:" || (opts.allowHttp && u.protocol === "http:")) return u.toString();
  } catch { /* not a URL */ }
  return undefined;
}

/** JSON.parse that returns a fallback instead of throwing on bad input. */
export function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (text == null) return fallback;
  try { return JSON.parse(text) as T; } catch { return fallback; }
}

/** A meeting place may be plain text ("Taub 301") or a link. Only something that looks like a link has to be a safe one. */
export const badLocation = (raw: string): boolean => /^(www\.|[a-z][a-z0-9+.-]*:\S)|:\/\//i.test(raw.trim()) && !safeHref(raw);
