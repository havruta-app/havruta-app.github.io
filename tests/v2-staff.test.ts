import { describe, expect, it } from "vitest";
import { applyFactor, buckets, compileExpr, DEFAULT_OPTS, gradeColumns, kpis, moodleFormula, saved } from "../src/staff/factor";
import { cleanSet, feedback, parseSnippet, scoreOf, type SnippetSet } from "../src/staff/snippets";
import { generateSecretKey, getPublicKey } from "nostr-tools";
import { b64url } from "../src/share/codec";
import { avgMinutes, callNext, cleanQueueView, endQueue, finishNow, openFromGuest, sealToHost, tokenOf, liveUrl, newPulse, newQueue, newSession, paceCounts, parseLiveRef, seal, unseal, pulseMsg, queueMsg, queueView } from "../src/staff/live";
import { audit, badLinks, type AuditInput } from "../src/moodle/preflightAudit";
import { collectQA, digest } from "../src/staff/clarify";
import { parseCsv } from "../src/lib/csv";
import type { Post } from "../src/db/db";

describe("factor lab", () => {
  const v = [40, 53, 54, 64, 100];
  it("applies each curve, the cap and the bump", () => {
    expect(applyFactor(v, { kind: "add", c: 5 }, DEFAULT_OPTS)).toEqual([45, 58, 59, 69, 100]);
    expect(applyFactor(v, { kind: "sqrt", a: 10, b: 0 }, DEFAULT_OPTS)).toEqual([63, 73, 73, 80, 100]);
    expect(applyFactor(v, { kind: "linear", lo: 55, hi: 100 }, DEFAULT_OPTS)[0]).toBe(55);
    expect(applyFactor(v, { kind: "mul", k: 1.1 }, { ...DEFAULT_OPTS, cap: false })[4]).toBe(110);
    const out = applyFactor(v, { kind: "none" }, { ...DEFAULT_OPTS, bumpFrom: 53 });
    expect(out).toEqual([40, 55, 55, 64, 100]); expect(saved(v, out, 55)).toBe(2);
    expect(kpis(v, 55)).toMatchObject({ n: 5, pass: 40, top: 20 }); expect(buckets(v)).toEqual([0, 0, 0, 0, 1, 2, 1, 0, 0, 1]);
  });
  it("evaluates expressions safely", () => {
    expect(compileExpr("min(100, 10*sqrt(x) + 2)")(81)).toBe(92);
    expect(compileExpr("-x^2 + 2*3")(2)).toBe(2); expect(compileExpr("2^3^2")(0)).toBe(512); expect(compileExpr("x*2^-1")(8)).toBe(4);
    for (const bad of ["alert(1)", "x.constructor", "constructor(1)", "x;x", "", "(x", "sqrt(1,2)", "x x", "__proto__(1)", "(".repeat(300)]) expect(() => compileExpr(bad), bad).toThrow("EXPR");
    expect(applyFactor([0, 50], { kind: "expr", src: "ln(x)/0" }, DEFAULT_OPTS)).toEqual([0, 50]);
  });
  it("writes a Moodle formula", () => {
    expect(moodleFormula({ kind: "sqrt", a: 10, b: -2 }, DEFAULT_OPTS, v)).toBe("=round(min(100,10*sqrt([[exam]])-2))");
    expect(moodleFormula({ kind: "expr", src: "max(x, exp(1)*x)" }, { ...DEFAULT_OPTS, cap: false, round: false }, v)).toBe("=max([[exam]], exp(1)*[[exam]])");
    expect(moodleFormula({ kind: "expr", src: "10×pow(x,0.5)" }, DEFAULT_OPTS, v)).toBe("=round(min(100,10*power([[exam]],0.5)))");
    expect(moodleFormula({ kind: "add", c: 5 }, DEFAULT_OPTS, v, { min: 0, max: 10 })).toBe("=round(min(100,([[exam]]*10)+5))");
  });
  it("keeps only the grade columns of a gradebook file", () => {
    const cols = gradeColumns(parseCsv('First name,ID number,Email,"Quiz (Real)",Total\nDana,123456789,d@x.il,80,90.5\nOmer,987654321,o@x.il,-,70\nLia,111111111,l@x.il,60,55'));
    expect(cols).toEqual([{ name: "Quiz (Real)", values: [80, 60] }, { name: "Total", values: [90.5, 70, 55] }]);
  });
});

describe("grading comments", () => {
  const set: SnippetSet = { from: "max", max: 100, items: [{ id: "a", text: "חסר מקרה קצה n=0", pts: -4 }, { id: "b", text: "סיבוכיות", pts: -8 }] };
  it("adds up and clamps", () => {
    expect(scoreOf(set, new Set(["a", "b"]))).toBe(88); expect(scoreOf(set, new Set(["a"]), -200)).toBe(0); expect(scoreOf({ ...set, from: "zero" }, new Set(["a"]), 10)).toBe(6);
    expect(parseSnippet("חסר מקרה קצה n=0 (-4)")).toEqual({ text: "חסר מקרה קצה n=0", pts: -4 }); expect(parseSnippet("Clean proof")).toEqual({ text: "Clean proof", pts: 0 });
    for (const x of ["ראו שאלה 2-3", "loop 0..n-1", "O(n+1)", "should be n - 1"]) expect(parseSnippet(x)).toEqual({ text: x, pts: 0 });
    expect(parseSnippet("typo -2")).toEqual({ text: "typo", pts: -2 });
  });
  it("writes the feedback", () => {
    expect(feedback(set, new Set(["a"]), "עבודה יפה", 0, "he").replace(/[\u2066\u2069]/g, "")).toBe("• חסר מקרה קצה n=0 (-4)\n• עבודה יפה\n\nציון: 96/100");
    expect(cleanSet({ items: [{ text: "x", pts: "abc" }] })).toBeNull(); expect(cleanSet({ items: [{ text: "x", pts: -1 }], max: -4 })!.max).toBe(100);
  });
});

describe("live sessions", () => {
  it("round-trips the link", () => {
    const s = newSession("queue", false), [k, ref] = liveUrl(s, "https://h/").split("#/s/")[1].split("/");
    expect(parseLiveRef(k, ref)).toEqual({ type: "queue", id: s.id, key: s.key, host: s.host, demo: false });
    expect(parseLiveRef("q", "nabc")).toBeNull(); expect(parseLiveRef("x", ref)).toBeNull();
  });
  it("every random key can encrypt, including ones with - and _", async () => {
    for (let i = 0; i < 40; i++) { const s = newSession("pulse", true); expect(await unseal(s, await seal(s, { t: "x", i }))).toEqual({ t: "x", i }); }
  });
  it("students' messages open only with the teacher's key", async () => {
    const s = newSession("queue", false), a = generateSecretKey(), b = generateSecretKey();
    const sealed = await sealToHost(s, a, { name: "דנה" });
    expect(await openFromGuest(s, b64url.decode(s.sk), getPublicKey(a), sealed)).toEqual({ name: "דנה" });
    await expect(openFromGuest(s, b, getPublicKey(a), sealed).catch(() => { throw new Error("no"); })).rejects.toThrow("no");
    await expect(unseal(s, sealed)).rejects.toThrow();
  });
  const pk = (c: string) => c.repeat(64), join = (name: string, j = "aaaaaa", q = "") => ({ t: "join", j, name, q });
  it("runs a queue: places, pause, limit, waiting time", () => {
    let q = queueMsg(newQueue("t", "", 2), join("A"), pk("a"), 0); q = queueMsg(q, join("B"), pk("b"), 1);
    expect(queueMsg(q, join("B"), pk("b"), 2)).toBe(q); // a repeated request keeps the place
    q = queueMsg(q, join("C"), pk("c"), 3);
    expect(q.list).toHaveLength(2); expect(q.full).toEqual([tokenOf(pk("c"), "aaaaaa")]);
    q = callNext(q, 0); expect(q.now?.name).toBe("A");
    q = queueMsg(q, join("C"), pk("c"), 4); expect([q.list.length, q.full.length]).toEqual([2, 0]); // room freed up
    q = callNext(q, 240_000); expect([q.now?.name, q.served, avgMinutes(q)]).toEqual(["B", 1, 4]);
    q = finishNow(q, 840_000); expect(avgMinutes(q)).toBe(7);
    expect(queueMsg(q, join("B"), pk("b"), 5)).toBe(q); // a late repeat of a served request
    expect(queueMsg(q, join("B", "bbbbbb"), pk("b"), 5).list).toHaveLength(2); // a new one
    expect(queueMsg({ ...q, paused: true }, join("D"), pk("d"), 9).list).toHaveLength(1);
    expect(JSON.stringify(endQueue(q))).not.toContain('"C"');
  });
  it("leaving wins over a late join, and rejoining keeps one place", () => {
    let q = queueMsg(newQueue("t", "", 0), { t: "leave", j: "aaaaaa" }, pk("a"), 0);
    q = queueMsg(q, join("A"), pk("a"), 1); expect(q.list).toHaveLength(0);
    q = queueMsg(q, join("A", "bbbbbb"), pk("a"), 2); q = queueMsg(q, join("A", "cccccc"), pk("a"), 3);
    expect(q.list.map((w) => w.tok)).toEqual([tokenOf(pk("a"), "cccccc")]);
    expect(queueMsg(q, { t: "join", j: "../..", name: "x" }, pk("e"), 4)).toBe(q);
  });
  it("students never receive names or questions", () => {
    const q = queueMsg(newQueue("t", "r", 0), join("דנה", "aaaaaa", "סוד"), pk("a"), 0), v = queueView(q);
    expect(JSON.stringify(v)).not.toMatch(/דנה|סוד/); expect(cleanQueueView(JSON.parse(JSON.stringify(v)))).toEqual(v);
  });
  it("counts one vote per person", () => {
    let p = pulseMsg(newPulse("t"), { t: "vote", pace: "fast", topic: "מיון" }, "a", 0); p = pulseMsg(p, { t: "vote", pace: "ok" }, "a", 1); p = pulseMsg(p, { t: "vote", pace: "zzz" }, "b", 1);
    expect(paceCounts(p)).toEqual({ fast: 1, ok: 0, slow: 0 });
  });
});

describe("pre-flight audit", () => {
  const now = Date.UTC(2026, 9, 20) / 1000, D = 86_400;
  const base: AuditInput = { site: "https://m.x.ac.il/", courseId: 5, now, start: now - D, sections: [], assignments: [], items: [] };
  it("finds old dates, visible solutions and empty folders", () => {
    const f = audit({ ...base, assignments: [{ name: "Homework 1", cmid: 1, duedate: now - 300 * D }, { name: "Homework 2", cmid: 2, duedate: now + 9 * D }],
      sections: [{ id: 1, name: "S1", modules: [
        { id: 10, name: "Solution 1", modname: "resource" }, { id: 11, name: "Homework 2 solution", modname: "resource" }, { id: 12, name: "HW2_solution", modname: "resource", hidden: true },
        { id: 13, name: "טיוטה למעבדה", modname: "page" }, { id: 14, name: "Files", modname: "folder" }] }, { id: 2, name: "Empty", modules: [] }] });
    expect(f.map((x) => [x.check, x.name])).toEqual([["staleDate", "Homework 1"], ["solution", "Homework 2 solution"], ["draft", "טיוטה למעבדה"], ["emptyFolder", "Files"], ["emptySection", "Empty"]]);
    expect(f[0].url).toBe("https://m.x.ac.il/mod/assign/view.php?id=1");
  });
  it("leaves old exams alone and pairs solutions by number", () => {
    const f = (name: string) => audit({ ...base, assignments: [{ name: "Homework 2", cmid: 2, duedate: now + 9 * D }], sections: [{ id: 1, name: "S", modules: [{ id: 1, name, modname: "resource" }] }] }).map((x) => x.severity);
    for (const n of ["calc2_final_2024_moed_a_sol.pdf", "Exam 2023 solution", "פתרון מבחן מועד א", "Homework 1 solution"]) expect(f(n), n).toEqual([]);
    expect([f("HW2sol"), f("פתרון תרגיל 2"), f("Rubric")]).toEqual([["critical"], ["critical"], ["warning"]]);
    expect(audit({ ...base, start: now - 365 * D, assignments: [{ name: "x", cmid: 1, duedate: now - 300 * D }] })).toHaveLength(1);
  });
  it("checks links and weights", () => {
    expect(badLinks('<a href="file:///C:/x.pdf">a</a><a href="http://localhost:80">b</a><a href="/mod/x">c</a><a href="https://ok.com/?a=1&amp;b">d</a><a href="#x">e</a>')).toEqual(["file:///C:/x.pdf", "http://localhost:80"]);
    const items = [0.5, 0.3, 0].map((weight, i) => ({ id: i, name: `g${i}`, type: "mod", category: 1, weight, graded: true }));
    expect(audit({ ...base, items: items.map((x) => ({ ...x, weight: 0, graded: false })) })).toEqual([]); // before the semester
    expect(audit({ ...base, items: [...items.slice(0, 2), { id: 8, name: "HW", type: "category", weight: 0.2 }] })).toEqual([]);
    expect(badLinks('<iframe src="//www.youtube.com/embed/x">')).toEqual([]);
    expect(audit({ ...base, items }).map((x) => [x.check, x.detail])).toEqual([["weights", "80%"], ["zeroWeight", undefined]]);
    expect(audit({ ...base, items: [...items, { id: 9, name: "z", type: "mod", category: 1 }] })).toEqual([]);
  });
});

describe("clarifications", () => {
  const p = (x: Partial<Post>): Post => ({ id: "q", courseHash: "h", kind: "question", author: "a", body: "", tags: [], createdAt: 1000, upvotes: 0, ...x });
  it("groups staff answers and drops names", () => {
    const posts = [p({ id: "q1", title: "מותר להניח שהעץ מאוזן?", body: "דנה שואלת", authorName: "דנה כהן", tags: ["תרגיל 2"] }), p({ id: "r1", parentId: "q1", kind: "answer", body: "**כן**, <b>מותר</b>" }), p({ id: "r2", parentId: "q1", kind: "answer", body: "לא", upvotes: 9 }), p({ id: "q2", body: "בלי תשובה" }), p({ id: "q3", body: "סודי", groupId: "g" }), p({ id: "r3", parentId: "q3", kind: "answer", body: "x", groupId: "g" })];
    const qa = collectQA(posts, (x) => x.id === "r1", 7, 2_000_000);
    expect(qa).toHaveLength(1); expect(qa[0].a).toEqual(["**כן**, <b>מותר</b>"]);
    const d = digest(qa, ["דנה כהן"], "he");
    expect(d.text).toContain("תשובה: כן"); expect(d.text).not.toContain("דנה"); expect(d.html).toContain("&lt;b&gt;"); expect(d.html).not.toContain("<b>מותר");
    expect(collectQA(posts, () => true, 7, 9e12)).toEqual([]);
  });
});
