/**
 * Weekly health check of the Campus Packs. Run: node tools/campus-sync/canary.mjs [--dry]   (--dry: print only, no issues)
 *
 * For each campus, alone:
 *  1. Links: does every shortcut and portal address still exist? Only a clear answer counts as broken (the name no longer
 *     exists, 404, 410). A timeout, a 403 or a 5xx is "unclear": many universities block cloud servers.
 *  2. Open data: does the source of the grade statistics still give files in the agreed shape, and is our copy fresh?
 *  3. Selectors: does selectors.json still find the right deadlines in the sample pages in fixtures/? (The real pages are
 *     behind a login, so a change there is only seen by students: the app has a "tell us" link.)
 *
 * And once for all universities on the connect screen: does the Moodle address in src/moodle/institutions.ts still answer,
 * and does it let apps in? (institutions.mjs)
 * One bad week is only written down (canary-state.json). From the second in a row an issue is opened, or updated, and it is
 * closed with a comment once the campus passes again.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { ADAPTERS, CAMPUSES } from "./run.mjs";
import { checkInstitutions } from "./institutions.mjs";
import { checkHistograms, keepsUp } from "./schema.mjs";

const ROOT = new URL("../../", import.meta.url).pathname, HERE = new URL("./", import.meta.url).pathname;
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
export const LABEL = "campus-pack-drift", MOODLES = "institutions";
const PORTALS = { technion: ["webcourse", "webwork"], tau: ["tau-portal"], huji: ["huji-portal"], bgu: ["bgu-portal"], haifa: ["haifa-portal"] };

/** Outside addresses of a pack, read from its source file (they are plain strings there; tests check that). */
export const linksOf = (id) => [...new Set([...readFileSync(`${ROOT}src/campus/packs/${id}.ts`, "utf8").matchAll(/(?:url|example): "(https:\/\/[^"]+)"/g)].map((m) => m[1]))];

const GONE = new Set(["ENOTFOUND"]);
/** → "ok" | "broken" | "unclear" */
export async function checkLink(url, fetchImpl = fetch) {
  let last = { state: "unclear", why: "" };
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetchImpl(url, { redirect: "follow", signal: AbortSignal.timeout(20_000), headers: { "user-agent": "Mozilla/5.0 (compatible; campus-link-check)" } });
      await r.body?.cancel?.().catch(() => {});
      if (r.status === 404 || r.status === 410) return { state: "broken", why: `HTTP ${r.status}` };
      if (r.status < 400) return { state: "ok", why: "" };
      last = { state: "unclear", why: `HTTP ${r.status}` };
    } catch (e) {
      const code = [e?.cause?.code, e?.name].find((x) => typeof x === "string") ?? "error";
      last = GONE.has(code) ? { state: "broken", why: "the address no longer exists" } : { state: "unclear", why: String(code) };
    }
  }
  return last;
}

export async function checkData(id, { adapters = ADAPTERS, root = `${ROOT}public/campus-packs`, now = new Date() } = {}) {
  if (!adapters[id]) return [];
  const bad = [];
  try {
    const { source, courses } = await (await adapters[id]()).collect({ sinceYear: now.getFullYear() - 6 });
    const next = { v: 1, id, source, updatedAt: now.toISOString().slice(0, 10), courses };
    checkHistograms(next, id); keepsUp(next, json(`${root}/${id}/histograms.json`));
  } catch (e) { bad.push(`Open data: ${e?.message ?? e}`); }
  const p = json(`${root}/manifest.json`).packs[id];
  if (p?.lastSuccessAt && now - new Date(p.lastSuccessAt) > 30 * 864e5) bad.push("Open data: our copy has not been refreshed for over 30 days");
  return bad;
}

/** Runs the extension's own engine over the sample pages. Each fixture is <source>.html with the expected result next to it. */
export async function checkSelectors(id, selectors = json(`${ROOT}public/campus-packs/selectors.json`)) {
  const { selectorsOk } = await import("../../extension/portals.js");
  if (!selectorsOk(selectors)) return ["Selectors: selectors.json is not valid"];
  const { Window } = await import("happy-dom");
  const had = globalThis.DOMParser;
  globalThis.DOMParser = new Window().DOMParser;
  try {
    await import("../../extension/portal-engine.js");
    return PORTALS[id].flatMap((s) => {
      const want = json(`${HERE}fixtures/${s}.json`);
      const got = globalThis.HavrutaPortals.parse(readFileSync(`${HERE}fixtures/${s}.html`, "utf8"), selectors.portals[s], want.url).items ?? [];
      const flat = JSON.stringify(got.map((i) => [i.title, new Date(i.due * 1000).toISOString(), i.url]));
      return flat === JSON.stringify(want.items) ? [] : [`Selectors: ${s} no longer finds the right deadlines in its sample page`];
    });
  } finally { globalThis.DOMParser = had; }
}

/** What to do about one campus, from its history and today's result. Pure, so it is tested without GitHub. */
export function decide(prevCount, problems, open) {
  const count = problems.length ? prevCount + 1 : 0;
  if (!problems.length) return { count, action: open ? "close" : "none" };
  if (count < 2 && !open) return { count, action: "none" };
  return { count, action: open ? (open.body.includes(hash(problems)) ? "none" : "update") : "open" };
}
const hash = (p) => { let h = 5381; for (const c of p.join("\n")) h = ((h * 33) ^ c.codePointAt(0)) >>> 0; return `drift:${h.toString(16)}`; };
/** Text from outside goes into an issue as plain text: no mentions, links, or formatting. */
const plain = (s) => String(s).replace(/[`<>@#[\]\r\n]/g, " ").slice(0, 220);
export const bodyOf = (id, problems, unclear) => `The weekly check of ${id === MOODLES ? "the **Moodle addresses**" : `the **${id}** Campus Pack`} failed at least twice in a row.\n\n${problems.map((p) => `- \`${plain(p)}\``).join("\n")}\n${unclear.length ? `\nNo clear answer from (may only be blocking cloud servers):\n${unclear.map((p) => `- \`${plain(p)}\``).join("\n")}\n` : ""}${id === MOODLES ? "\nNothing was changed by itself.\n\n**Where to fix:** \`src/moodle/institutions.ts\`, after opening the address in a browser." : `\nStudents keep getting the last good copy of the data.\n\n**Where to fix:** links in \`src/campus/packs/${id}.ts\`, data in \`tools/campus-sync/adapters/${id}.mjs\`, selectors in \`public/campus-packs/selectors.json\` (and the same file in \`extension/\`).`}\nThis issue closes by itself when the check passes.\n\n<!-- ${hash(problems)} -->`;

const gh = (...a) => execFileSync("gh", a, { encoding: "utf8" });
/** The issue this check opened earlier, never one that a person wrote. */
export function findOpen(id, run = gh) {
  const all = JSON.parse(run("issue", "list", "--state", "open", "--label", LABEL, "--label", id, "--author", "app/github-actions", "--json", "number,title,body", "--limit", "20"));
  return all.find((i) => i.title === titleOf(id)) ?? null;
}
const titleOf = (id) => `[campus] ${id}: the weekly check is failing`;

export function act(id, action, open, problems, unclear, run = gh) {
  if (action === "open") {
    for (const l of [LABEL, id]) run("label", "create", l, "--force", "--color", l === LABEL ? "d97706" : "0f766e");
    run("issue", "create", "--title", titleOf(id), "--label", LABEL, "--label", id, "--body", bodyOf(id, problems, unclear));
  } else if (action === "update") {
    run("issue", "edit", String(open.number), "--body", bodyOf(id, problems, unclear));
    run("issue", "comment", String(open.number), "--body", `Still failing, with different problems:\n${problems.map((p) => `- \`${plain(p)}\``).join("\n")}`);
  } else if (action === "close") {
    run("issue", "comment", String(open.number), "--body", "The check passes again. Closing.");
    run("issue", "close", String(open.number));
  }
}

export async function check(id, o = {}) {
  const parts = await Promise.all([
    Promise.all(linksOf(id).map(async (u) => ({ u, ...(await checkLink(u, o.fetch)) }))),
    checkData(id, o).catch((e) => [`Open data: ${e.message}`]),
    checkSelectors(id).catch((e) => [`Selectors: ${e.message}`]),
  ]);
  const say = (l) => `Link: ${l.u} (${l.why})`;
  return { problems: [...parts[0].filter((l) => l.state === "broken").map(say), ...parts[1], ...parts[2]], unclear: parts[0].filter((l) => l.state === "unclear").map(say) };
}

if (process.argv[1]?.endsWith("campus-sync/canary.mjs")) {
  const dry = process.argv.includes("--dry"), file = `${HERE}canary-state.json`;
  let state = {}; try { state = json(file); } catch { /* first run */ }
  const next = {};
  let failed = false;
  for (const id of [...CAMPUSES, MOODLES]) {
    try {
      const { problems, unclear, table } = await (id === MOODLES ? checkInstitutions() : check(id)), open = dry ? null : findOpen(id), d = decide(state[id] ?? 0, problems, open);
      if (d.count) next[id] = d.count;
      console.log(`${id}: ${problems.length ? `FAILING (${d.count} in a row)` : "ok"}${d.action === "none" ? "" : ` → ${d.action}`}${[...problems, ...unclear.map((u) => `unclear: ${u}`)].map((x) => `\n    ${x}`).join("")}`);
      if (table) { console.log(table); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Moodle addresses\n\n${table}\n`); }
      if (!dry) act(id, d.action, open, problems, unclear);
    } catch (e) { failed = true; if (state[id]) next[id] = state[id]; console.error(`${id}: the check itself failed: ${e.message}`); }
  }
  if (!dry && JSON.stringify(next) !== JSON.stringify(state)) writeFileSync(file, JSON.stringify(next, null, 2) + "\n");
  if (failed) process.exitCode = 1;
}
