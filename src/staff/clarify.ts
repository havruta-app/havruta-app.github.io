/** Turns answered questions from the course feed into one announcement for Moodle, without students' names. */
import type { Post } from "../db/db";
import { scrubPII } from "./pii";

export interface QA { id: string; topic: string; q: string; a: string[]; at: number; verified: boolean }
/** Questions with answers from the last `days`. `isVerified` says which answers the staff confirmed. */
export function collectQA(posts: Post[], isVerified: (p: Post) => boolean, days: number, now = Date.now()): QA[] {
  const since = now / 1000 - days * 86_400, shown = posts.filter((p) => !p.hidden && !p.groupId);
  return shown.filter((p) => !p.parentId && p.kind === "question").flatMap((p): QA[] => {
    const answers = shown.filter((r) => r.parentId === p.id), ok = answers.filter(isVerified);
    const use = ok.length ? ok : answers.slice().sort((a, b) => b.upvotes - a.upvotes).slice(0, 1);
    const at = Math.max(p.createdAt, ...use.map((r) => r.createdAt));
    return use.length && at >= since ? [{ id: p.id, topic: p.tags[0] ?? "", q: [p.title, p.body].filter(Boolean).join("\n"), a: use.map((r) => r.body), at, verified: ok.length > 0 }] : [];
  }).sort((a, b) => Number(b.verified) - Number(a.verified) || b.at - a.at);
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const plain = (s: string) => s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#{1,6}\s+/gm, "").replace(/`([^`]+)`/g, "$1").trim();
export function digest(list: QA[], names: string[], lang: "he" | "en"): { subject: string; text: string; html: string } {
  const he = lang === "he", L = he ? { s: "הבהרות ושאלות נפוצות", hi: "שלום לכולם,", intro: "ריכזנו כאן תשובות לשאלות שעלו לאחרונה:", q: "שאלה", a: "תשובה", bye: "בהצלחה,\nצוות הקורס", other: "כללי" }
    : { s: "Clarifications and common questions", hi: "Hello everyone,", intro: "Here are answers to questions that came up recently:", q: "Question", a: "Answer", bye: "Good luck,\nThe course staff", other: "General" };
  const topics = new Map<string, QA[]>();
  for (const x of list) topics.set(x.topic, [...(topics.get(x.topic) ?? []), x]);
  const clean = (s: string) => scrubPII(plain(s), names).text;
  const text: string[] = [L.hi, L.intro, ""], html: string[] = [`<div dir="${he ? "rtl" : "ltr"}"><p>${L.hi}</p><p>${L.intro}</p>`];
  const br = (s: string) => esc(s).replace(/\n/g, "<br>");
  let n = 0;
  for (const [topic, qs] of topics) {
    if (topics.size > 1 || topic) { const h = clean(topic) || L.other; text.push(`— ${h} —`, ""); html.push(`<h4>${esc(h)}</h4>`); }
    for (const x of qs) {
      n++;
      const q = clean(x.q), as = x.a.map(clean);
      text.push(`${n}. ${L.q}: ${q}`, ...as.map((a) => `   ${L.a}: ${a}`), "");
      html.push(`<p><b>${n}. ${L.q}:</b> ${br(q)}<br>${as.map((a) => `<b>${L.a}:</b> ${br(a)}`).join("<br>")}</p>`);
    }
  }
  text.push(L.bye); html.push(`<p>${br(L.bye)}</p></div>`);
  return { subject: L.s, text: text.join("\n"), html: html.join("\n") };
}
