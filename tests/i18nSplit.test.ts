import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import he from "../src/i18n/he.json";
import en from "../src/i18n/en.json";
import { CORE, CORE_KEYS, LATER_KEYS, splitDict } from "../tools/i18n-split.mjs";

/** Files the first screen loads: static imports from main.tsx, plus the lazy parts of the landing and lock screens. */
function firstScreenFiles() {
  const seen = new Set<string>();
  const stack = ["src/main.tsx", "src/pages/LockForm.tsx", "src/landing/Bento.tsx", "src/components/RecoveryKey.tsx"];
  while (stack.length) {
    const p = stack.pop()!;
    if (seen.has(p)) continue;
    seen.add(p);
    for (const m of readFileSync(p, "utf8").matchAll(/^(?:import|export)\s(?!type\b)[^;]*?from\s+"(\.[^"]+)"/gm)) {
      const base = normalize(join(dirname(p), m[1]));
      const f = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((x) => /\.tsx?$/.test(x) && existsSync(x));
      if (f) stack.push(f);
    }
  }
  return [...seen];
}

describe("first-screen texts", () => {
  it("core and rest together are the whole dictionary", () => {
    for (const d of [he, en]) {
      const { core, rest } = splitDict(d);
      const whole: Record<string, unknown> = { ...core };
      for (const [g, v] of Object.entries(rest)) whole[g] = { ...(core[g] as object), ...(v as object) };
      expect(whole).toEqual(d);
      expect(Object.keys(core).length).toBeGreaterThan(10);
      expect(JSON.stringify(core).length).toBeLessThan(JSON.stringify(d).length / 5);
    }
  });
  it("every text a first-screen file asks for is in the core part", () => {
    const missing: string[] = [];
    for (const f of firstScreenFiles()) for (const m of readFileSync(f, "utf8").matchAll(/["'`]([A-Za-z]\w*)\.([\w]*)/g)) {
      if (m[1] in he && !CORE.includes(m[1]) && !CORE_KEYS.includes(`${m[1]}.${m[2]}`) && new RegExp(`\\bt\\([^)]*["'\`]${m[1]}\\.`).test(readFileSync(f, "utf8"))) missing.push(`${f}: ${m[1]}.${m[2]}`);
    }
    expect(missing).toEqual([]);
  });
  it("only the part below the fold uses the texts that come later", () => {
    const early = firstScreenFiles().filter((f) => !/landing\/(Bento|Compare|CountryMap)\.tsx$/.test(f));
    for (const f of early) for (const k of LATER_KEYS) expect(readFileSync(f, "utf8"), `${f} uses ${k}`).not.toContain(k);
  });
});
