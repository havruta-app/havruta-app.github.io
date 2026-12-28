import { modulesOff } from "../modules";
import "./palette.css";
import { courseName } from "../courses/prefs";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFocusTrap } from "./useFocusTrap";
import { useTranslation } from "react-i18next";
import { db } from "../db/db";
import { vault } from "../crypto/vault";
import { LANGUAGES, setLanguage } from "../i18n";
import { resolvedDark, setTheme } from "../theme";
import { go } from "./hooks";
import { NEW_TAB, openTab, swapPanes, toggleSplitView } from "../workspace/actions";
import { isEnabled, isSplit } from "../workspace/workspaceStore";
import { isDemo } from "../demo/mode";
import { askAi } from "../chat/open";
import { normalize, smartRank, type Searchable } from "../search/fuzzy";
import { findRecordings } from "../moodle/recordings";
import { CATS } from "../settings/map";
import { toSetting } from "./toSetting";
import { AppIcon, IconBadge } from "./ui/AppIcons";
import { toneOf, type Tone } from "./ui/palette";

/** group: the heading the result is listed under when searching. */
type Group = "actions" | "courses" | "work" | "study" | "messages" | "pages";
const TONE: Record<Group, Tone> = { courses: "sky", work: "amber", study: "violet", messages: "teal", pages: "slate", actions: "mint" };
/** extra: words that also find it (never shown). sub: the second line, when it says something. */
interface Item extends Searchable { sub?: string; icon: string; tone?: Tone; kind: string; group: Group; run: () => void }

/** The title with the parts that match the query marked (niqqud, geresh and case ignored). */
function Highlight({ text, q }: { text: string; q: string }) {
  const toks = normalize(q).split(" ").filter((x) => x.length > 1);
  if (!toks.length) return <>{text}</>;
  // Map each kept character of the normalized form back to its place in the original text.
  const marks = new Array<boolean>(text.length).fill(false);
  let norm = ""; const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const n = normalize(text[i]);
    for (const ch of n) { norm += ch; at.push(i); }
    if (!n && /\s/.test(text[i]) && !norm.endsWith(" ")) { norm += " "; at.push(i); }
  }
  for (const tok of toks) for (let k = norm.indexOf(tok); k >= 0; k = norm.indexOf(tok, k + tok.length)) for (let j = k; j < k + tok.length; j++) marks[at[j]] = true;
  const out: React.ReactNode[] = []; let i = 0;
  while (i < text.length) { let j = i; while (j < text.length && marks[j] === marks[i]) j++; const part = text.slice(i, j); out.push(marks[i] ? <mark key={i} className="rounded bg-amber-100 px-0.5 text-inherit">{part}</mark> : part); i = j; }
  return <>{out}</>;
}

/** Work, files, notes and messages show the course they belong to; screens and actions need no second line. */
const sub = (it: Item) => it.sub ?? (/^[adfmnrt]:/.test(it.id) ? it.extra : "");
const RECENT_KEY = "havruta.palette.recent";
const recent = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]").filter((x: unknown) => typeof x === "string"); } catch { return []; } };
const remember = (id: string) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 6))); } catch { /* private mode */ } };

const openHash = (h: string) => {
  // The same link again: tabs changed inside the page don't change the hash, so tell the page to follow it anyway.
  if (location.hash === h) window.dispatchEvent(new HashChangeEvent("hashchange")); else location.hash = h;
};

/** Ctrl/Cmd+K search over everything on this device: courses, assignments, deadlines, groups,
 *  study files, flashcard decks, settings and quick actions. Nothing leaves the browser. */
export default function CommandPalette({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [data, setData] = useState<Item[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true);

  useEffect(() => {
    input.current?.focus();
    let live = true;
    void (async () => {
      const [courses, assigns, deadlines, groups, docs, cards, notes, tasks, discussions, sections] = await Promise.all([
        db.courses.toArray(), db.assignments.toArray(), db.deadlines.toArray(), db.groups.filter((g) => !g.pair).toArray(),
        db.studyDocs.toArray(), db.flashcards.toArray(), db.notes.filter((n) => !n.deleted).toArray(),
        db.plannerItems.filter((p) => !p.deleted && p.status !== "done").toArray(), db.discussions.toArray(), db.sections.toArray(),
      ]);
      const cname = new Map(courses.map((c) => [c.id, courseName(c)]));
      const bySection = new Map<string, typeof sections>();
      for (const s of sections) bySection.set(s.courseId, [...(bySection.get(s.courseId) ?? []), s]);
      const course = (id: string, tab?: string) => () => openHash(`#/course/${encodeURIComponent(id)}${tab ? `?tab=${tab}` : ""}`);
      const deckCount = new Map<string, number>();
      for (const c of cards) deckCount.set(c.courseId, (deckCount.get(c.courseId) ?? 0) + 1);
      const items: Item[] = [
        ...courses.map((c) => ({ id: `c:${c.id}`, icon: "book", tone: toneOf(c.courseHash || c.fullname), kind: t("palette.kind.course"), group: "courses" as const, title: courseName(c), extra: `${c.shortname} ${c.fullname}`, sub: c.id.startsWith("local:") ? undefined : c.shortname, run: course(c.id) })),
        ...assigns.map((a) => ({ id: `a:${a.id}`, icon: "clipboard", kind: t("palette.kind.assignment"), group: "work" as const, title: a.name, extra: cname.get(a.courseId) ?? "", run: course(a.courseId, "assignments") })),
        ...deadlines.filter((d) => d.due * 1000 > Date.now() - 86400e3 * 7).map((d) => ({ id: `d:${d.id}`, icon: "alarm", kind: t("palette.kind.deadline"), group: "work" as const, title: d.name, extra: cname.get(d.courseId) ?? "", run: () => go("calendar") })),
        ...groups.map((g) => ({ id: `g:${g.id}`, icon: "users", kind: t("palette.kind.group"), group: "messages" as const, title: g.name, run: () => openHash(`#/groups/${g.id}`) })),
        ...docs.map((d) => ({ id: `f:${d.id}`, icon: "file", kind: t("palette.kind.file"), group: "study" as const, title: d.title, extra: cname.get(d.courseId) ?? "", run: course(d.courseId, "study") })),
        ...notes.map((n) => ({ id: `n:${n.id}`, icon: "notebook", kind: t("palette.kind.note"), group: "study" as const, title: n.title, extra: `${cname.get(n.courseId) ?? ""} ${n.unit ?? ""} ${n.tags.join(" ")}`.trim(), run: () => openHash(`#/notebooks/${encodeURIComponent(n.notebookId ?? n.courseId)}/${encodeURIComponent(n.id)}`) })),
        ...[...deckCount].map(([cid, n]) => ({ id: `k:${cid}`, icon: "layers", kind: t("palette.kind.cards", { count: n }), group: "study" as const, title: `${t("palette.cards")} · ${cname.get(cid) ?? ""}`, run: course(cid, "study") })),
        ...(["", "calendar", "grades", "groups", "settings"] as const).map((p) => ({
          id: `p:${p}`, icon: { "": "sun", calendar: "calendar", grades: "chart", groups: "users", settings: "gear" }[p], kind: t("palette.kind.page"), group: "pages" as const,
          title: t(`nav.${p || "dashboard"}`), extra: { "": "home today dashboard my day בית היום שלי לוח בקרה", calendar: "calendar events יומן לוח שנה", grades: "grades average gpa ציונים ממוצע", groups: "groups friends room קבוצות חברים חדר לימוד", settings: "settings preferences הגדרות" }[p], run: () => go(p),
        })),
        ...CATS.flatMap((c) => c.folds).map(({ id: s }) => ({
          id: `s:${s}`, icon: "gear", kind: t("palette.kind.setting"), group: "pages" as const, title: `${t("nav.settings")} · ${t(`settings.folds.${s}.title`)}`, extra: t(`settings.folds.${s}.words`), run: () => toSetting(s),
        })),
        ...tasks.map((p) => ({ id: `t:${p.id}`, icon: p.kind === "exam" ? "pencil" : "checkCircle", kind: t(p.kind === "exam" ? "palette.kind.exam" : "palette.kind.task"), group: "work" as const, title: p.title, extra: `${p.courseId ? cname.get(p.courseId) ?? "" : ""} ${(p.tags ?? []).join(" ")}`.trim(), run: () => openHash(`#/calendar?item=${encodeURIComponent(p.id)}`) })),
        ...discussions.map((d) => ({ id: `m:${d.id}`, icon: "megaphone", kind: t("palette.kind.message"), group: "messages" as const, title: d.subject, extra: cname.get(d.courseId) ?? "", run: () => openHash(`#/course/${encodeURIComponent(d.courseId)}?tab=forums&d=${encodeURIComponent(d.id)}`) })),
        ...courses.flatMap((c) => findRecordings(bySection.get(c.id) ?? []).map((r) => ({ id: `r:${c.id}:${r.id}`, icon: "video", kind: t("palette.kind.recording"), group: "study" as const, title: r.name, extra: `${courseName(c)} ${r.section}`, run: () => openHash(`#/course/${encodeURIComponent(c.id)}?tab=recordings`) }))),
        ...courses.flatMap((c) => (bySection.get(c.id) ?? []).flatMap((s) => { const recs = new Set(findRecordings([s]).map((r) => r.id)); return s.modules.filter((m) => /^(resource|folder|page|url|book)$/.test(m.modname) && !recs.has(`m${m.id}`)).map((m) => ({ id: `u:${c.id}:${m.id}`, icon: "file", kind: t("palette.kind.file"), group: "study" as const, title: m.name, extra: `${courseName(c)} ${s.name}`, run: course(c.id, "materials") })); })),
        ...courses.filter((c) => !c.id.startsWith("local:")).map((c) => ({ id: `e:${c.id}`, icon: "layers", kind: t("palette.kind.exams"), group: "study" as const, title: `${t("course.exams")} · ${courseName(c)}`, extra: `past exams מבחני עבר שחזורים ${c.shortname}`, run: course(c.id, "exams") })),
        ...courses.map((c) => ({ id: `h:${c.id}`, icon: "printer", kind: t("palette.kind.sheet"), group: "study" as const, title: `${t("palette.act.sheet")} · ${courseName(c)}`, extra: `cheat sheet formula דף נוסחאות ${c.shortname}`, run: () => openHash(`#/notebooks/${encodeURIComponent(c.id)}?sheet=1`) })),
        { id: "x:newtask", icon: "plus", kind: t("palette.kind.action"), group: "actions", title: t("palette.act.newTask"), extra: "new task add event משימה חדשה הוספה אירוע", run: () => openHash("#/calendar?quickAdd=1") },
        { id: "x:focus25", icon: "timer", kind: t("palette.kind.action"), group: "actions", title: t("palette.act.focus25"), extra: "focus 25 pomodoro פוקוס פומודורו", run: () => openHash("#/focus?preset=25") },
        ...(isDemo() ? [] : [{ id: "x:sync", icon: "refresh", kind: t("palette.kind.action"), group: "actions" as const, title: t("palette.act.sync"), extra: "sync moodle refresh סנכרון מודל רענון", run: () => openHash("#/?sync=1") }]),
        { id: "x:ask", icon: "sparkles", kind: t("palette.kind.action"), group: "actions", title: t("chat.askAi"), extra: "ai assistant chat claude gpt gemini עוזר בינה מלאכותית צ׳אט שאלה", run: () => askAi({ place: "general" }) },
        { id: "x:schedule", icon: "grid", kind: t("palette.kind.action"), group: "actions", title: t("palette.act.importSchedule"), extra: "timetable schedule import מערכת שעות ייבוא", run: () => go("schedule") },
        { id: "x:focus", icon: "timer", kind: t("palette.kind.action"), group: "actions" as const, title: t("focus.title"), extra: "pomodoro timer פומודורו טיימר", run: () => go("focus") },
        { id: "x:recordings", icon: "video", kind: t("palette.kind.action"), group: "actions" as const, title: t("rechub.title"), extra: "panopto video הקלטות וידאו פנופטו", run: () => go("recordings") },
        { id: "x:courses", icon: "book", kind: t("palette.kind.action"), group: "actions" as const, title: t("nav.courses"), extra: "courses קורסים", run: () => go("courses") },
        { id: "x:cards", icon: "layers", kind: t("palette.kind.action"), group: "actions" as const, title: t("nav.cards"), extra: "flashcards anki כרטיסיות", run: () => go("cards") },
        { id: "x:notes", icon: "notebook", kind: t("palette.kind.action"), group: "actions" as const, title: t("nav.notebooks"), extra: "notebook notes מחברת פתקים", run: () => go("notebooks") },
        { id: "x:planner", icon: "calendar", kind: t("palette.kind.action"), group: "actions" as const, title: t("planner.view.planner"), extra: "plan schedule תכנון לוז", run: () => openHash("#/calendar?view=planner") },
        { id: "x:connect", icon: "building", kind: t("palette.kind.action"), group: "actions" as const, title: t("palette.act.connect"), run: () => go("connect") },
        { id: "x:theme", icon: "moon", kind: t("palette.kind.action"), group: "actions" as const, title: t(resolvedDark() ? "palette.act.light" : "palette.act.dark"), extra: "theme dark light ערכת", run: () => setTheme(resolvedDark() ? "light" : "dark") },
        ...LANGUAGES.filter((l) => l.code !== i18n.language).map((l) => ({ id: `x:lang:${l.code}`, icon: "globe", kind: t("palette.kind.action"), group: "actions" as const, title: `${t("settings.language")}: ${l.label}`, extra: "language שפה", run: () => void setLanguage(l.code) })),
        ...(isDemo() ? [] : [{ id: "x:lock", icon: "logout", kind: t("palette.kind.action"), group: "actions" as const, title: t("nav.lock"), extra: "lock logout sign out vault כספת נעילה יציאה", run: () => vault.lock() }]),
      ];
      const off = await modulesOff();
      const act = (id: string, icon: string, title: string, extra: string, hash: string): Item => ({ id: `x:${id}`, icon, kind: t("palette.kind.action"), group: "actions", title, extra, run: () => openHash(hash) });
      const at = (id: string) => `#/course/${encodeURIComponent(id)}`;
      if (isEnabled()) {
        const split = isSplit(), step = (id: string, icon: string, title: string, extra: string, run: () => void): Item => ({ id: `x:${id}`, icon, kind: t("palette.kind.action"), group: "actions", title, extra, run });
        items.push(
          step("newtab", "plus", t("workspace.openNew"), "new tab לשונית חדשה טאב", () => openTab(NEW_TAB)),
          step("split", "split", t(split ? "workspace.unsplit" : "workspace.split"), "split view side by side screen פיצול מסך שני חלונות", () => toggleSplitView()),
          ...(split ? [step("swap", "swap", t("workspace.swap"), "swap sides panes החלפת צדדים", swapPanes)] : []),
        );
      }
      items.push(
        act("timetable", "grid", t("nav.schedule"), "timetable weekly schedule מערכת שעות", "#/schedule"),
        act("mail", "mail", t("nav.mail"), "mail inbox outlook email דואר מייל תיבת דואר", "#/mail"),
        act("generator", "puzzle", t("palette.act.generator"), "schedule generator timetable builder מערכת שעות בניית מערכת יוצר מערכות", "#/schedule"),
        act("tree", "nodes", t("palette.act.tree"), "degree tree prerequisites עץ תואר קדמים קדם מפת קורסים", "#/degree"),
        act("free", "clock", t("free.title"), "free windows time together חלונות חופשיים זמן פנוי משותף", "#/free"),
        act("guides", "ruler", t("nav.guides"), "calculator magen average pomodoro exam plan tools guides מחשבון מגן ממוצע פומודורו כלים מדריכים כמה צריך במבחן", "#/guides"),
        act("miluim", "medal", t("miluim.title"), "miluim reserve duty dossier 3010 מילואים תיק מילואים", "#/miluim"),
        ...(off.includes("hours") ? [] : [act("hours", "heart", t("hours.title"), "volunteering scholarship perach hours פרח פר״ח אימפקט מלגה שעות התנדבות מעורבות", "#/hours")]),
        ...courses.map((c) => act(`pack:${c.id}`, "box", `${t("starter.title")} · ${courseName(c)}`, "starter pack share syllabus חבילת פתיחה סמסטר שיתוף", `${at(c.id)}?tab=${c.id.startsWith("local:") ? "notes" : "materials"}&pack=1`)),
        ...(off.includes("reviews") ? [] : courses.filter((c) => c.courseKey).map((c) => act(`rev:${c.id}`, "star", `${t("reviews.tab")} · ${courseName(c)}`, "course reviews rating tips חוות דעת דירוג טיפים", `${at(c.id)}?tab=reviews`))),
        ...(off.includes("staff") ? [] : courses.filter((c) => c.role === "staff").flatMap((c) => ([
          ["factor", "ruler", "factor.tab", "factor lab curve grades מעבדת פקטור פקטורים ציונים"], ["snippets", "chat", "snippets.tab", "ta rubric comments grading feedback מחוון רובריקה הערות בדיקה"],
          ["queue", "hand", "live.queueTab", "office hours queue תור שעת קבלה"], ["pulse", "pulse", "live.pulseTab", "classroom pulse poll live דופק כיתה סקר חי"],
          ["preflight", "send", "preflight.tab", "pre-flight preflight audit course check בדיקת קורס לפני פתיחה"], ["faq", "help", "staffTools.faq.title", "clarifications questions announcement הבהרות שאלות"],
        ] as const).map(([id, icon, label, words]) => act(`${id}:${c.id}`, icon, `${t(label)} · ${courseName(c)}`, words, `${at(c.id)}?tab=staff&tool=${id}`)))),
      );
      if (live) setData(items);
      // The university's own links, only for its students (any of the five in demo mode).
      const [{ campusesFor, loadPack }, { isOwnerDevice }] = await Promise.all([import("../campus/registry"), import("../admin/useIsAdmin")]);
      const packs = await Promise.all(campusesFor(await db.accounts.toArray(), await isOwnerDevice()).map(loadPack));
      const lang = i18n.language.startsWith("he") ? "he" : "en";
      const links = packs.flatMap((p) => p.campusShortcuts.map((s): Item => ({
        id: `u:${p.institutionId}:${s.id}`, icon: s.icon, tone: "teal", kind: t("palette.kind.campus"), group: "pages", title: s.label[lang],
        extra: `${p.displayName.he} ${p.displayName.en} ${s.label.he} ${s.label.en} campus קמפוס`, run: () => (s.url.startsWith("#") ? openHash(s.url) : void window.open(s.url, "_blank", "noopener,noreferrer")),
      })));
      if (packs.length) links.push(act("campus", "building", t("nav.campus"), "campus university links portal קמפוס אוניברסיטה קישורים", "#/campus"));
      if (live) setData([...items, ...links]);
    })();
    return () => { live = false; };
  }, [t, i18n.language]);

  const found = useMemo(() => (q.trim() ? smartRank(q, data, 120, recent()) : null), [q, data]);
  const shown = useMemo(() => {
    if (found) {
      // Best matches first within each group; groups in a fixed order, each capped so one kind can't flood the list.
      // Groups appear in the order of their best match, so Enter always runs the best result overall.
      const ranked = found.list;
      const order = [...new Set(ranked.map((it) => it.group))];
      return order.flatMap((g) => ranked.filter((it) => it.group === g).slice(0, g === "actions" ? 4 : 8));
    }
    const r = recent();
    const byId = new Map(data.map((d) => [d.id, d]));
    const rec = r.map((id) => byId.get(id)).filter(Boolean) as Item[];
    return [...rec, ...data.filter((d) => d.id.startsWith("p:") || d.id.startsWith("c:")).filter((d) => !r.includes(d.id))].slice(0, 20);
  }, [found, data]);
  const recentCount = q.trim() ? 0 : recent().filter((id) => data.some((d) => d.id === id)).length;

  useEffect(() => setSel(0), [q]);
  useEffect(() => { list.current?.querySelector<HTMLElement>(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" }); }, [sel]);

  const choose = (it?: Item) => { if (!it) return; remember(it.id); onClose(); it.run(); };
  // Enter pressed before the index finished loading (fast typists): run the top result once it arrives.
  const pendingEnter = useRef(false);
  useEffect(() => { if (pendingEnter.current && data.length) { pendingEnter.current = false; choose(shown[0]); } }); // eslint-disable-line react-hooks/exhaustive-deps
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(shown.length - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); if (!data.length) pendingEnter.current = true; else choose(shown[sel]); }
    else if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "Tab") e.preventDefault(); // focus stays in the dialog
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 p-4 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={t("palette.title")} className="w-full max-w-2xl animate-pop overflow-hidden rounded-2xl pal [animation-duration:.2s]" onKeyDown={onKey}>
        <div className="flex items-center gap-2 border-b border-slate-100 px-4">
          <span aria-hidden className="text-slate-400"><AppIcon n="search" /></span>
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(matchMedia("(max-width: 639px)").matches ? "palette.short" : "palette.placeholder")}
            role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={shown[sel] ? `pal-${sel}` : undefined} aria-autocomplete="list"
            className="min-h-12 flex-1 bg-transparent py-3 text-base !outline-none placeholder:text-slate-400" />
          <kbd className="hidden rounded border border-slate-200 px-1.5 text-[11px] text-slate-500 sm:inline">Esc</kbd>
        </div>
        <ul id="palette-list" ref={list} role="listbox" className="max-h-[60dvh] overflow-y-auto p-2">
          {found?.asked && <li role="presentation" data-asked className="px-3 py-1.5 text-xs text-slate-500">{t("palette.asked")} <button type="button" className="font-semibold text-brand-700 hover:underline" onClick={() => setQ(found.asked!)}><bdi>{found.asked}</bdi></button></li>}
          {shown.length === 0 && <li className="p-6 text-center text-sm text-slate-500">{data.length ? t("palette.none") : t("palette.loading")}</li>}
          {shown.map((it, i) => (
            <li key={it.id}>
              {q.trim() && (i === 0 || shown[i - 1].group !== it.group) && <div className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase text-slate-500">{t(`palette.group.${it.group}`)}</div>}
              {i === 0 && recentCount > 0 && <div className="px-3 pb-1 pt-1 text-[11px] font-semibold uppercase text-slate-400">{t("palette.recent")}</div>}
              {i === recentCount && recentCount > 0 && <div className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase text-slate-400">{t("palette.suggested")}</div>}
              <div id={`pal-${i}`} data-i={i} role="option" aria-selected={i === sel} onMouseMove={() => setSel(i)} onClick={() => choose(it)}
                className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 ${i === sel ? "nav-on" : "text-slate-700"}`}>
                <IconBadge n={it.icon} tone={it.tone ?? TONE[it.group]} size={30} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium"><Highlight text={it.title} q={found?.asked ?? q} /></span>
                  {sub(it) && <span className="block truncate text-xs text-slate-500"><bdi>{sub(it)}</bdi></span>}
                </span>
                <span className="shrink-0 text-xs text-slate-500">{it.kind}</span>
              </div>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3 border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500">
          <span className="flex gap-3 pointer-coarse:hidden"><span><kbd>↑↓</kbd> {t("palette.hint.move")}</span><span><kbd>Enter</kbd> {t("palette.hint.open")}</span><span><kbd>Esc</kbd> {t("palette.hint.close")}</span></span>
          <span className="ms-auto"><AppIcon n="lock" /> {t("palette.local")}</span>
        </div>
      </div>
    </div>
  );
}
