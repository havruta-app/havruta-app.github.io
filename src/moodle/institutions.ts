/** Never the university password: a sign-in happens on the institution's own page only. */
export type AuthMethod = "sso" | "session" | "manual-token";

export interface Institution {
  id: string;
  name: { he: string; en: string };
  country: string; // ISO-3166 alpha-2
  /**
   * Base URL of the Moodle site. `{yy}` / `{yyyy}` are replaced by the academic year (the year it starts in) when the site
   * rotates yearly, `{yy+1}` / `{yyyy+1}` by the year it ends in. Empty: no confirmed address, the student enters it.
   */
  baseUrl: string;
  rotatesYearly?: boolean;
  /** Login methods we expect to work. SSO sites need the manual-token or extension bridge. */
  auth: AuthMethod[];
  /** true = URL confirmed from the institution's own pages; false = best guess, user should verify. */
  verified: boolean;
  /**
   * The site's Moodle app is set to log in "via the app" (tool_mobile typeoflogin), so launch.php
   * answers "plugin not configured" to a student who is already signed in. It still works right
   * after a fresh login: launch.php sets a tool_mobile_launch cookie before that check, and after the
   * next login Moodle sends the browser back to launch.php (hook_callbacks::after_login_completed).
   */
  launchNeedsRelogin?: boolean;
  /**
   * SSO entry point that takes a return address (e.g. auth_saml2's login.php?wants=). Havruta opens the
   * login there, aimed at launch.php, so launch.php is the first page after a fresh login: that is the
   * only way older Moodle (4.3 and below, no launch cookie) hands over the link at such sites.
   */
  ssoWantsUrl?: string;
  /** The site gives apps no key at all (its mobile service is off): it is read through the browser's own login, with the extension. */
  sessionOnly?: boolean;
  /** The institution's own video portal (usually Panopto), opened with the browser's university sign-in. Only addresses we know; otherwise it is found from course links. */
  videoPortal?: string;
  /** i18n key under "inst." for a problem at the institution right now, shown on the connect screen. Remove it once it is over. */
  alert?: string;
  /** i18n key under "inst." for a short note shown under the Moodle address */
  notes?: string;
  /** Day this entry was last confirmed against the live site (YYYY-MM-DD). */
  lastVerifiedAt?: string;
  /** Whether the browser may call the site's web services directly. "unknown" until someone checks. */
  corsStatus?: "direct" | "needs-proxy" | "unknown";
  /** Custom role names at this institution (normalised label → role), checked before the built-in patterns. */
  customRoleMap?: import("./roles").RoleMap;
  /** Patterns removed from a course's short name to get its code across semesters (see canonical course id). */
  canonicalCodeRules?: RegExp[];
}

const PICK = "havruta.pick";
/** Chosen on the map of the opening screen: an id of this list, or "custom" for one that is connected by its address. Until the tab closes. */
export function pickOnMap(id: string) { try { sessionStorage.setItem(PICK, id); } catch { /* private mode: the list is there */ } }
export function pickedOnMap(): string | null { try { return sessionStorage.getItem(PICK); } catch { return null; } }

export function institutionById(id: string): Institution | undefined {
  return INSTITUTIONS.find((i) => i.id === id);
}

/**
 * Seed registry. Users can add any Moodle site via "Custom institution".
 * Entries marked verified:false are educated guesses and must be confirmed by the user.
 */
export const INSTITUTIONS: Institution[] = [
  { id: "il-tau", name: { he: "אוניברסיטת תל אביב", en: "Tel Aviv University" }, country: "IL", baseUrl: "https://moodle.tau.ac.il/{yyyy}", rotatesYearly: true, auth: ["sso", "manual-token"], verified: true, notes: "tauYearly", videoPortal: "https://tau.cloud.panopto.eu" },
  { id: "il-technion", name: { he: "הטכניון", en: "Technion" }, country: "IL", baseUrl: "https://moodle{yy}.technion.ac.il", rotatesYearly: true, auth: ["sso", "manual-token"], verified: true, notes: "yearly",
    // Short names look like "00440268.200": the 8-digit course number, then a term code.
    canonicalCodeRules: [/\.\d{3}$/] },
  { id: "il-huji", name: { he: "האוניברסיטה העברית", en: "Hebrew University" }, country: "IL", baseUrl: "https://moodle.huji.ac.il/{yyyy}-{yy+1}", rotatesYearly: true, auth: ["sso", "manual-token"], verified: true, notes: "hujiYearly", lastVerifiedAt: "2026-12-27" },
  // Set up exactly like Haifa: a key only right after a university login, which the extension makes by itself.
  { id: "il-bgu", name: { he: "אוניברסיטת בן-גוריון", en: "Ben-Gurion University" }, country: "IL", baseUrl: "https://moodle.bgu.ac.il/moodle", auth: ["sso", "manual-token"], launchNeedsRelogin: true, ssoWantsUrl: "/auth/saml2/login.php?passive=off&wants=", verified: true, lastVerifiedAt: "2026-12-27" },
  { id: "il-haifa", name: { he: "אוניברסיטת חיפה", en: "University of Haifa" }, country: "IL", baseUrl: "https://mw{yy}.haifa.ac.il", rotatesYearly: true, auth: ["sso", "manual-token"], launchNeedsRelogin: true, ssoWantsUrl: "/auth/saml2/login.php?passive=off&wants=", verified: true, notes: "yearlyPassword", alert: "haifaBlocked" },
  { id: "il-biu", name: { he: "אוניברסיטת בר-אילן", en: "Bar-Ilan University" }, country: "IL", baseUrl: "https://lemida.biu.ac.il", auth: ["sso", "manual-token"], verified: false },
  { id: "il-braude", name: { he: "המכללה להנדסה בראודה", en: "Braude College of Engineering" }, country: "IL", baseUrl: "https://moodle27.braude.ac.il", auth: ["sso", "manual-token"], verified: true },
  { id: "il-openu", name: { he: "האוניברסיטה הפתוחה", en: "Open University of Israel" }, country: "IL", baseUrl: "https://opal.openu.ac.il", auth: ["session"], sessionOnly: true, verified: true, notes: "session", lastVerifiedAt: "2026-12-27" },
  // Its address (moodlearn.ariel.ac.il) is refused by the university's firewall, also from homes in Israel.
  { id: "il-ariel", name: { he: "אוניברסיטת אריאל", en: "Ariel University" }, country: "IL", baseUrl: "", auth: ["sso", "manual-token"], verified: false, notes: "noAddress" },
  // A site for each year, named by the year it ends in (/2027 is 2026-27). It answers only inside Israel, where it was checked.
  { id: "il-runi", name: { he: "אוניברסיטת רייכמן", en: "Reichman University" }, country: "IL", baseUrl: "https://moodle.runi.ac.il/{yyyy+1}", rotatesYearly: true, auth: ["sso", "manual-token"], verified: true, notes: "runiYearly", lastVerifiedAt: "2026-12-28" },
  { id: "il-afeka", name: { he: "אפקה, המכללה להנדסה", en: "Afeka College of Engineering" }, country: "IL", baseUrl: "https://moodle.afeka.ac.il", auth: ["sso", "manual-token"], verified: false },
  { id: "il-colman", name: { he: "המכללה למינהל", en: "College of Management" }, country: "IL", baseUrl: "https://moodle.colman.ac.il", auth: ["sso", "manual-token"], verified: false },
  { id: "il-ono", name: { he: "הקריה האקדמית אונו", en: "Ono Academic College" }, country: "IL", baseUrl: "", auth: ["sso", "manual-token"], verified: false, notes: "noAddress" },
  { id: "uk-ou", name: { he: "The Open University (UK)", en: "The Open University (UK)" }, country: "GB", baseUrl: "https://learn2.open.ac.uk", auth: ["sso", "manual-token"], verified: false },
  { id: "es-ub", name: { he: "Universitat de Barcelona", en: "Universitat de Barcelona" }, country: "ES", baseUrl: "https://campusvirtual.ub.edu", auth: ["sso", "manual-token"], verified: false },
  { id: "de-tud", name: { he: "TU Darmstadt", en: "TU Darmstadt" }, country: "DE", baseUrl: "https://moodle.tu-darmstadt.de", auth: ["sso", "manual-token"], verified: false },
  { id: "demo", name: { he: "אתר הדגמה של Moodle", en: "Moodle demo sandbox" }, country: "XX", baseUrl: "https://sandbox.moodledemo.net", auth: ["sso", "manual-token"], launchNeedsRelogin: true, verified: true, notes: "demo" },
];

/** Academic year that starts in the autumn of the current calendar year (Sept switch). */
export function academicYY(now = new Date()): string {
  const y = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  return String(y % 100).padStart(2, "0");
}

export function resolveBaseUrl(inst: Pick<Institution, "baseUrl">, yy = academicYY()): string {
  const next = String((Number(yy) + 1) % 100).padStart(2, "0");
  return inst.baseUrl.replace("{yyyy}", `20${yy}`).replace("{yy}", yy).replace("{yyyy+1}", `20${next}`).replace("{yy+1}", next).replace(/\/+$/, "");
}

/** The Moodle itself, from the address of any page in it: …/moodle/course/view.php?id=5 → …/moodle. */
export function moodleRoot(url: string): string {
  try {
    const u = new URL(url.trim());
    if (!u.hostname.includes(".")) return url;
    return u.origin + u.pathname.replace(/\/(?:my|login|course|mod|user|grade|calendar|message|admin|auth|pluginfile\.php|index\.php)(?:\/.*)?$/, "").replace(/\/+$/, "");
  } catch { return url; }
}

/** A site address without protocol, "www." or trailing slash, lowercased: equal for the same Moodle site. */
export function siteKey(siteUrl: string): string {
  try {
    const u = new URL(siteUrl);
    return `${u.host.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "").toLowerCase()}`;
  } catch { return siteUrl.trim().toLowerCase().replace(/\/+$/, ""); }
}

/** The institution's own part of a host name: "moodle.haifa.ac.il" → "haifa.ac.il", "campusvirtual.ub.edu" → "ub.edu". */
function siteDomain(url: string): string {
  try {
    const parts = new URL(url).hostname.toLowerCase().split(".");
    return parts.length < 2 ? "" : parts.slice(/^(ac|co|edu|org)$/.test(parts[parts.length - 2]) ? -3 : -2).join(".");
  } catch { return ""; }
}

/**
 * Whose site this address is. The picked institution only while the address is under its domain (or not yet a whole
 * one); otherwise the known institution it is under; otherwise none, and it is a site of its own.
 */
export function institutionAt(pickedId: string, siteUrl: string): Institution | undefined {
  const picked = institutionById(pickedId), domain = siteDomain(siteUrl.trim());
  if (!domain) return picked;
  const owns = (i: Institution) => siteDomain(resolveBaseUrl(i)) === domain;
  // A picked institution with no address of its own (baseUrl "") keeps whatever is typed, unless another one owns it.
  if (picked && owns(picked)) return picked;
  return INSTITUTIONS.find(owns) ?? (picked && !picked.baseUrl ? picked : undefined);
}

/**
 * The year in a yearly site's address, read with the institution's pattern:
 * moodle26.technion.ac.il → "2026", moodle.tau.ac.il/2025 → "2025". Null when the site is not yearly.
 */
export function siteYear(institutionId: string, siteUrl: string): string | null {
  const inst = INSTITUTIONS.find((i) => i.id === institutionId);
  if (!inst?.rotatesYearly) return null;
  const pattern = siteKey(inst.baseUrl.replace(/\{yyyy(\+1)?\}/, "qq4qq").replace("{yy+1}", "qqnqq").replace("{yy}", "qq2qq"))
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("qq4qq", "(\\d{4})").replace("qqnqq", "\\d{2}").replace("qq2qq", "(\\d{2})");
  const m = new RegExp(`^${pattern}$`).exec(siteKey(siteUrl));
  if (!m) return null;
  return m[1].length === 4 ? m[1] : `20${m[1]}`;
}

/** How an account is named everywhere: "Tel Aviv University · 2026", or the site address for unknown sites. */
export function accountLabel(a: { institutionId: string; siteUrl: string }, lang: string): string {
  const inst = INSTITUTIONS.find((i) => i.id === a.institutionId)?.name[lang === "en" ? "en" : "he"];
  if (!inst) { try { return new URL(a.siteUrl).host + new URL(a.siteUrl).pathname.replace(/\/+$/, ""); } catch { return a.siteUrl; } }
  const year = siteYear(a.institutionId, a.siteUrl);
  return year ? `${inst} · ${year}` : inst;
}
