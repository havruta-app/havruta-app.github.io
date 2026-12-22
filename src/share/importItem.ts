/** Save a shared cheat sheet, deck or quiz into one of my courses. Personal review history starts fresh. */
import { db } from "../db/db";
import { newCard, toCards } from "../study/srs";
import { saveQuiz } from "../study/quizzes";
import { getKV } from "../db/db";
import { findRecordings } from "../moodle/recordings";
import { editRec, formatTime, jumpUrl, mergeMarks, publicUrl } from "../study/chapters";
import type { SharedItem } from "./payload";

export async function importShared(item: SharedItem, courseId: string, now = Date.now(), examTitle: (term: string) => string = (x) => x): Promise<{ tab: "notes" | "notes&view=syllabus" | "study" | "recordings" | "staff&tool=snippets"; count: number; /** Submission rules with nothing in Moodle to hang on yet. */ skipped?: string[] }> {
  if (item.t === "deck") {
    const cards = toCards(item.cards.map((c) => ({ front: c.f, back: c.b, source: c.src }))).filter((c) => c.front);
    await db.flashcards.bulkPut(cards.map((c) => newCard({ courseId, front: c.front, back: c.back, source: c.source }, now)));
    return { tab: "study", count: cards.length };
  }
  if (item.t === "quiz") {
    await saveQuiz(courseId, { title: item.title || item.course || "Quiz", qs: item.qs });
    return { tab: "study", count: item.qs.length };
  }
  if (item.t === "rubric") {
    const [{ updateWs }, { EMPTY_SET, mergeSet }] = await Promise.all([import("../staff/workspace"), import("../staff/snippets")]);
    await updateWs(courseId, (w) => ({ ...w, snippets: { ...w.snippets, course: mergeSet(w.snippets?.course ?? EMPTY_SET, item.set) } }));
    return { tab: "staff&tool=snippets", count: item.set.items.length };
  }
  if (item.t === "starter") {
    const skipped = await (await import("./starter")).importStarter(item, courseId, examTitle, now);
    return { tab: "notes&view=syllabus", count: 1, skipped };
  }
  if (item.t === "chapters") {
    // Match my own recordings by address, then by name; chapters of a recording I don't have become a note.
    const block = await getKV<{ links?: { title: string; href: string }[] } | null>(`recBlocks.${courseId}`, null);
    const own = [...findRecordings(await db.sections.where("courseId").equals(courseId).toArray()), ...(block?.links ?? []).map((l) => ({ id: `b:${l.href}`, name: l.title, href: l.href }))];
    const fold = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
    // "Recording" ten times over can't be matched by name.
    const only = <T,>(list: T[], sent: number) => (list.length === 1 && sent === 1 ? list[0] : undefined);
    const lost: typeof item.recs = [];
    let count = 0;
    for (const r of item.recs) {
      count += r.marks.length;
      const hit = own.find((o) => r.url && publicUrl(o.href) === r.url) ?? only(own.filter((o) => fold(o.name) === fold(r.name)), item.recs.filter((x) => fold(x.name) === fold(r.name)).length);
      if (!hit) { lost.push(r); continue; }
      await editRec(courseId, hit.id, (st) => ({ ...st, url: st.url ?? (r.url && r.url !== publicUrl(hit.href) ? r.url : undefined), marks: mergeMarks(st.marks, r.marks.map((m) => ({ ...m, id: crypto.randomUUID() }))) }));
    }
    if (lost.length) await db.notes.put({
      id: crypto.randomUUID(), courseId, title: item.title || item.course || "Chapters", tags: [], versions: [], createdAt: now, updatedAt: now,
      body: lost.map((r) => `## ${r.name}\n\n${r.marks.map((m) => { const u = r.url && jumpUrl(r.url, m.t); return `- ${u ? `[${formatTime(m.t)}](${u})` : `\`${formatTime(m.t)}\``} ${m.title}${m.note ? ` – ${m.note}` : ""}`; }).join("\n")}`).join("\n\n"),
    });
    return { tab: lost.length === item.recs.length ? "notes" : "recordings", count };
  }
  if (item.t !== "cheatsheet") throw new Error("NOT_IMPORTABLE"); // opened in its own viewer, not saved to a course
  const notes = item.groups.flatMap((g) => g.notes.map((n, i) => ({
    id: crypto.randomUUID(), courseId, title: n.title || `${item.title} ${i + 1}`.trim(), body: n.body, tags: [], unit: g.unit || undefined,
    pinToCheatSheet: true, versions: [], createdAt: now, updatedAt: now,
  })));
  await db.notes.bulkPut(notes);
  return { tab: "notes", count: notes.length };
}
