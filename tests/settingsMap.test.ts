// Every setting has one home, every old link still reaches it, and the search finds it in both languages.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../src/i18n/en.json";
import he from "../src/i18n/he.json";
import { askedBy, CATS, find, placeOf } from "../src/settings/map";

const say = (d: unknown) => (k: string): string => { const v = k.split(".").reduce<unknown>((x, p) => (x as Record<string, unknown> | undefined)?.[p], d); return typeof v === "string" ? v : k; };
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []; });
const page = readFileSync("src/pages/SettingsPage.tsx", "utf8");
const folds = CATS.flatMap((c) => c.folds);

describe("settings map", () => {
  it("has each fold once, and the page draws every one", () => {
    expect(new Set(folds.map((f) => f.id)).size).toBe(folds.length);
    expect(folds.filter((f) => !page.includes(`case "${f.id}":`)).map((f) => f.id)).toEqual([]);
  });
  it("keeps the anchors older links and notices use", () => {
    const old = ["profile", "courses", "pair", "google", "cloud", "devices", "localbackup", "recovery", "storage", "reminders", "ai", "notesapps", "checks", "outbox", "advanced", "data"];
    expect(old.filter((id) => !placeOf(`set-${id}`))).toEqual([]);
  });
  it("knows every setting the app jumps to", () => {
    const src = files("src").map((f) => readFileSync(f, "utf8")).join("\n");
    const asked = [...src.matchAll(/toSetting\("([a-z0-9]+)"\)/g), ...src.matchAll(/scrollTo", "set-([a-z0-9]+)"/g), ...src.matchAll(/<See to="([a-z0-9]+)"/g)].map((m) => m[1]);
    expect(asked.length).toBeGreaterThan(5);
    expect(asked.filter((id) => !placeOf(`set-${id}`))).toEqual([]);
  });
  it("reads an address", () => {
    expect(askedBy("#/settings")).toBeNull();
    expect(askedBy("#/settings#set-cloud")).toEqual({ cat: "sync", fold: "cloud" });
    expect(askedBy("#/settings?tab=data")).toEqual({ cat: "data" });
    expect(askedBy("#/settings?tab=ai")).toEqual({ cat: "tools", fold: "ai" });
    expect(askedBy("#/settings?tab=nope")).toBeNull();
    expect(askedBy("#/grades")).toBeNull();
  });
  it("has words for all of it in both languages", () => {
    for (const d of [he, en]) { const t = say(d); expect([...CATS.map((c) => `settings.cats.${c.id}`), ...folds.flatMap((f) => [`settings.folds.${f.id}.title`, `settings.folds.${f.id}.desc`, `settings.folds.${f.id}.words`, ...(f.has ?? [])])].filter((k) => t(k) === k)).toEqual([]); }
  });
  it("finds a setting by its name, a word for it, or what it holds", () => {
    const first = (d: unknown, q: string) => find(q, say(d))[0]?.fold;
    expect(first(he, "מצב לילה")).toBe("look"); expect(first(he, "מפתח שחזור")).toBe("recovery"); expect(first(he, "מודל")).toBe("moodle");
    expect(first(en, "dark mode")).toBe("look"); expect(first(en, "dropbox")).toBe("cloud"); expect(first(en, "proxy")).toBe("advanced");
    expect(find("  ", say(he))).toEqual([]); expect(find("zzzz", say(en))).toEqual([]);
  });
});
