// Compares the Hebrew and English dictionaries: missing keys, empty values, and {{placeholders}} that differ.
// Also lists JSX text in components that looks like a hard-coded UI string (a warning, not a failure).
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}
const vars = (s) => [...String(s).matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort().join(",");

/** Keys that are empty on purpose (for example, no label for an empty PIN). */
export const ALLOW_EMPTY = new Set(["lock.strength.0"]);
const PLURAL = /_(zero|one|two|few|many|other)$/;
// Hebrew has more plural forms than English (_two, _many): a form one language lacks is fine
// as long as the other language has the same base key.
const base = (k) => k.replace(PLURAL, "");

export function compare(he, en) {
  const a = flatten(he), b = flatten(en);
  const bases = (o) => new Set(Object.keys(o).map(base));
  const ba = bases(a), bb = bases(b);
  const problems = [];
  for (const k of Object.keys(a)) if (!(k in b) && !(PLURAL.test(k) && bb.has(base(k)))) problems.push(`missing in en: ${k}`);
  for (const k of Object.keys(b)) if (!(k in a) && !(PLURAL.test(k) && ba.has(base(k)))) problems.push(`missing in he: ${k}`);
  for (const [k, v] of Object.entries(a)) {
    if (typeof v === "string" && !v.trim() && !ALLOW_EMPTY.has(k)) problems.push(`empty in he: ${k}`);
    if (k in b) {
      if (typeof b[k] === "string" && !b[k].trim() && !ALLOW_EMPTY.has(k)) problems.push(`empty in en: ${k}`);
      // Plural forms (_one/_other) may drop the count.
      if (!/_(one|two|few|many|other|zero)$/.test(k) && vars(v) !== vars(b[k])) problems.push(`placeholders differ: ${k} (he: ${vars(v) || "-"} / en: ${vars(b[k]) || "-"})`);
    }
  }
  return { problems, keys: Object.keys(a).length };
}

/** Keys the code asks for with t("a.b") that no dictionary has: these show up on screen as raw text. */
export function missingUsed(src, dict) {
  const all = Object.keys(flatten(dict)), known = new Set([...all, ...all.map(base)]), out = [];
  const has = (k) => known.has(k) || all.some((x) => x.startsWith(`${k}.`));
  for (const m of src.matchAll(/\bt\(\s*(["'])([\w-]+(?:\.[\w-]+)+)\1/g)) if (!has(m[2])) out.push(m[2]);
  // t(`a.b.${x}`): at least one key must start that way.
  for (const m of src.matchAll(/\bt\(\s*`([\w-]+\.[\w.-]*)\$\{/g)) if (!all.some((x) => x.startsWith(m[1]))) out.push(`${m[1]}*`);
  return [...new Set(out)];
}

function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* files(p); else if (/\.tsx?$/.test(e.name)) yield p;
  }
}
/** JSX text nodes with letters that don't go through t(): likely hard-coded UI strings. */
export function hardcoded(src) {
  const out = [];
  for (const m of src.matchAll(/>\s*([^<>{}\n]*[A-Za-z\u0590-\u05FF]{3,}[^<>{}\n]*)\s*</g)) {
    const text = m[1].trim();
    // Skip code that happens to sit between angle brackets (generics, comparisons, ternaries).
    if (/[()=&|?:;"`$]|=>|\.\w/.test(text) || /^[A-Za-z]\w*$/.test(text) && !/[\u0590-\u05FF]/.test(text) && text.length < 12) continue;
    if (!text || /^(PNG|PDF|CSV|ICS|TSV|AI|URL|QR|Moodle|Havruta|Google Drive|Dropbox|OneDrive|Anki|KaTeX|Nostr|SAS|nsec|npub|TURN|STUN|LaTeX|HTML|Markdown|Google Calendar|Outlook|⬇️ PNG|Anthropic \\(Claude\\)|OpenAI|Google Gemini|admin|info|warning)$/i.test(text)) continue;
    out.push(text.slice(0, 60));
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const he = JSON.parse(readFileSync(resolve("src/i18n/he.json"), "utf8"));
  const en = JSON.parse(readFileSync(resolve("src/i18n/en.json"), "utf8"));
  const { problems, keys } = compare(he, en);
  let warn = 0;
  for (const f of files(resolve("src"))) {
    const src = readFileSync(f, "utf8"), short = f.replace(resolve(".") + "/", "");
    for (const k of missingUsed(src, he)) problems.push(`used in ${short} but not in the dictionaries: ${k}`);
    if (!f.endsWith("x")) continue;
    const hits = hardcoded(src);
    if (hits.length) { warn += hits.length; if (process.argv.includes("--verbose")) console.log(`  ${f.replace(resolve(".") + "/", "")}: ${hits.join(" | ")}`); }
  }
  for (const p of problems) console.error(p);
  console.log(`i18n: ${keys} keys, ${problems.length} problems, ${warn} possible hard-coded strings${warn && !process.argv.includes("--verbose") ? " (run with --verbose to list)" : ""}`);
  if (problems.length) process.exitCode = 1;
}
