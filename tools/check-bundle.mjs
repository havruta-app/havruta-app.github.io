// Measures what the first screen downloads (scripts and styles linked from dist/index.html, including
// modulepreloads) and fails when it grows past the budget, so regressions show up in CI.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";

export const BUDGET = { jsRaw: 480_000, jsGzip: 155_000, cssRaw: 104_000, cssGzip: 19_000 };

export function initialAssets(html) {
  return [...html.matchAll(/(?:src|href)="(?:\.?\/)?([^"]+\.(?:js|css))"/g)].map((m) => m[1]).filter((f) => f.startsWith("assets/"));
}

export function measure(dist) {
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const sum = { jsRaw: 0, jsGzip: 0, cssRaw: 0, cssGzip: 0 };
  for (const f of new Set(initialAssets(html))) {
    const b = readFileSync(join(dist, f));
    const k = f.endsWith(".css") ? "css" : "js";
    sum[`${k}Raw`] += b.length; sum[`${k}Gzip`] += gzipSync(b).length;
  }
  const chunks = readdirSync(join(dist, "assets")).filter((f) => f.endsWith(".js")).map((f) => ({ f, size: statSync(join(dist, "assets", f)).size })).sort((a, b) => b.size - a.size);
  const total = chunks.reduce((n, c) => n + c.size, 0);
  return { ...sum, total, largest: chunks[0] };
}

export function overBudget(m, budget = BUDGET) {
  return Object.keys(budget).filter((k) => m[k] > budget[k]);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const m = measure(resolve("dist"));
  const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
  console.log(`initial JS ${kb(m.jsRaw)} (${kb(m.jsGzip)} gzip) · initial CSS ${kb(m.cssRaw)} (${kb(m.cssGzip)} gzip) · all JS ${kb(m.total)} · largest ${m.largest.f} ${kb(m.largest.size)}`);
  // The first screen's texts (one language) come through a preload in the inline script, not a tag.
  const texts = /"(?:he|en)":"\.\/(assets\/[^"]+)"/g, html = readFileSync(join(resolve("dist"), "index.html"), "utf8");
  for (const [, f] of html.matchAll(texts)) { const b = readFileSync(join(resolve("dist"), f)); console.log(`  + texts ${f.split("/")[1]} ${kb(b.length)} (${kb(gzipSync(b).length)} gzip), one of these`); }
  const over = overBudget(m);
  if (over.length) { console.error(`over budget: ${over.map((k) => `${k} ${m[k]} > ${BUDGET[k]}`).join(", ")}`); process.exitCode = 1; }
}
