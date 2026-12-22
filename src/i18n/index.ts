import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { useSyncExternalStore } from "react";

export const LANGUAGES = [
  { code: "he", label: "עברית", dir: "rtl" },
  { code: "en", label: "English", dir: "ltr" },
] as const;
type Lang = (typeof LANGUAGES)[number]["code"];

// Each language is two files, downloaded only when used: `core` for the first screen, `rest` right after it
// (cut by the build, see tools/i18n-split.mjs).
type Dict = Promise<{ default: Record<string, unknown> }>;
const LOADERS: Record<Lang, { core: () => Dict; rest: () => Dict }> = {
  he: { core: () => import("./he.json?core"), rest: () => import("./he.json?rest") },
  en: { core: () => import("./en.json?core"), rest: () => import("./en.json?rest") },
};
const isLang = (l: string): l is Lang => l in LOADERS;

const saved = localStorage.getItem("havruta.lang");
const initial: Lang = saved && isLang(saved) ? saved : navigator.language.startsWith("he") ? "he" : "en";

function applyDir(lng: string) {
  const dir = LANGUAGES.find((l) => l.code === lng)?.dir ?? "ltr";
  document.documentElement.lang = lng;
  document.documentElement.dir = dir;
}

const add = (lng: Lang, d: { default: Record<string, unknown> }) => i18n.addResourceBundle(lng, "translation", d.default, true, true);
const full = new Set<Lang>();
const waiting = new Map<Lang, Promise<void>>();
const listeners = new Set<() => void>();

/** Both parts of a language. A failed download is not remembered, so the next call tries again. */
function ensureLoaded(lng: Lang): Promise<void> {
  if (full.has(lng)) return Promise.resolve();
  let p = waiting.get(lng);
  if (!p) {
    p = Promise.all([LOADERS[lng].core(), LOADERS[lng].rest()])
      .then(([a, b]) => { add(lng, a); add(lng, b); full.add(lng); listeners.forEach((f) => f()); })
      .finally(() => waiting.delete(lng));
    waiting.set(lng, p);
  }
  return p;
}

/** True once every text of the current language is here. Screens other than the first one wait for it. */
export function useAllTexts(): boolean {
  return useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => full.has(i18n.language as Lang));
}

/** Load every language's strings, for text written in both languages at once (e.g. a bilingual announcement). */
export async function loadAllLanguages() { await Promise.all(LANGUAGES.map((l) => ensureLoaded(l.code))); }

/** Switch language: load its file first, then change. */
export async function setLanguage(lng: string) {
  if (!isLang(lng)) return;
  await ensureLoaded(lng);
  await i18n.changeLanguage(lng);
}

let failures = 0;
/** While a texts file is being tried again: main.tsx then leaves the page alone instead of reloading it (someone may be typing). */
export const retryingTexts = () => failures < 4 && !full.has(initial);
/** On a lost connection, keep trying quietly. */
async function untilLoaded<T>(load: () => Promise<T>): Promise<T> {
  for (let wait = 1500; ; wait = Math.min(wait * 2, 15_000)) {
    try { return await load(); } catch { failures++; await new Promise((r) => setTimeout(r, wait)); }
  }
}

/** Resolves once the first screen's texts are ready; render after this. */
export const i18nCore = (async () => {
  await i18n.use(initReactI18next).init({
    resources: {},
    partialBundledLanguages: true,
    lng: initial,
    fallbackLng: false,
    interpolation: { escapeValue: false },
  });
  add(initial, await untilLoaded(LOADERS[initial].core));
  await i18n.changeLanguage(initial);
  applyDir(initial);
  i18n.on("languageChanged", (lng) => { localStorage.setItem("havruta.lang", lng); applyDir(lng); });
})();

/** Resolves once all the starting language's texts are ready. */
export const i18nReady = i18nCore.then(() => untilLoaded(() => ensureLoaded(initial)));

export default i18n;
