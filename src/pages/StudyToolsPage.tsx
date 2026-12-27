/**
 * Flashcards and notebooks across all courses, arranged by semester, institution or degree: what is due today and where
 * each course's material lives. Cards are practised right here (components/cards/); notes open in the course's Notes tab.
 */
import { isDue } from "../study/srs";
import { useSticky } from "../components/hooks";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV, type Flashcard } from "../db/db";
import { courseName, isHidden, useCoursePrefs } from "../courses/prefs";
import { isLocalCourse } from "../courses/local";
import { accountLabel } from "../moodle/institutions";
import { useLens } from "../grades/degreeStore";
import { DegreeSwitch } from "../components/Degrees";
import { arrange, matchesCourse, type ToolsGroup } from "../courses/arrange";
import { semLabel } from "../util/semester";
import { ColorButton, colorTarget } from "../components/CourseColor";
import { CourseAvatar, courseLook } from "../components/look";
import { Card, Input, PageTitle, Select } from "../components/ui";
import { Suspense, lazy, useEffect, useState } from "react";
import { usePane } from "../workspace/pane";
import { AppIcon, IconBadge } from "../components/ui/AppIcons";
// The notes-folder status (and the folder code) loads only on the notebooks page.
const CourseNotesStatus = lazy(() => import("../components/NotesFolderStatus").then((m) => ({ default: m.CourseNotesStatus })));
const deckHub = () => import("../components/cards/DeckHub");
const DeckTile = lazy(() => deckHub().then((m) => ({ default: m.DeckTile })));
const DeckSummary = lazy(() => deckHub().then((m) => ({ default: m.DeckSummary })));
const FoundCards = lazy(() => deckHub().then((m) => ({ default: m.FoundCards })));
const NotesTab = lazy(() => import("./NotesTab").then((m) => ({ default: m.NotesTab })));
const FolderSummary = lazy(() => import("../components/NotesFolderStatus").then((m) => ({ default: m.FolderSummary })));

/** Notes of no course (`GENERAL` in notes/tree.ts, which loads only with the notebook). */
const GENERAL = "general";

export function StudyToolsPage(p: { kind: "cards" | "notes" }) {
  const pane = usePane();
  const [hash, setHash] = useState(pane.hash);
  useEffect(() => { setHash(pane.hash()); return pane.listen(() => setHash(pane.hash())); }, [pane]);
  const at = new URLSearchParams(hash.split("?")[1]), note = at.get("note") ?? undefined;
  return p.kind === "notes" && (note || at.has("general")) ? <GeneralNotes note={note} /> : <ToolsHub {...p} />;
}

/** The general notes: the notebook itself, with a way back to all of them. */
function GeneralNotes({ note }: { note?: string }) {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <div className="flex flex-wrap items-center gap-3"><a href="#/notes" className="act"><AppIcon n="prev" /> {t("tools.allBooks")}</a><h1 className="min-w-0 flex-1 text-lg font-bold text-slate-900">{t("notes.general")}</h1></div>
      <Suspense fallback={<div style={{ minHeight: "20rem" }} />}><NotesTab courseId={GENERAL} courseName={t("notes.general")} open={note} /></Suspense>
    </div>
  );
}

const GROUPS: ToolsGroup[] = ["semester", "institution", "degree", "none"];

function ToolsHub({ kind }: { kind: "cards" | "notes" }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language as "he" | "en";
  const prefs = useCoursePrefs();
  const lens = useLens();
  const [q, setQ] = useState("");
  const [place, setPlace] = useState("");
  const [sem, setSem] = useSticky("tools.sem", "");
  const saved = useLiveQuery(() => getKV<ToolsGroup>("tools.group", "semester"), []) ?? "semester";
  const data = useLiveQuery(async () => {
    const [courses, cards, notes, accounts] = await Promise.all([db.courses.toArray(), db.flashcards.toArray(), db.notes.toArray(), db.accounts.toArray()]);
    return { courses, cards: cards as Flashcard[], notes: notes.filter((n) => !n.deleted), accounts };
  }, []);
  if (!data || !lens.ready) return null;
  const now = Date.now();
  const group = saved === "degree" && !lens.multi ? "semester" : saved;
  const mine = data.courses.filter((c) => !isHidden(c.id, prefs) && lens.sees(c.id));
  const placeName = (id: string) => { const a = data.accounts.find((x) => x.id === id); return a ? accountLabel(a, lang) : t("local.title"); };
  const semName = (s: string) => (s ? semLabel(s, t) : t("degrees.noSemester"));
  const places = [...new Set(mine.map((c) => c.accountId))], sems = [...new Set(mine.map((c) => c.semester ?? ""))].sort().reverse();
  // A filter left from another degree, where it has no courses, counts as "all".
  const inPlace = places.includes(place) ? place : "", inSem = sems.includes(sem) ? sem : "";
  const scope = mine.filter((c) => (!inPlace || c.accountId === inPlace) && (!inSem || c.semester === inSem));
  const named = scope.filter((c) => matchesCourse(q, courseName(c, prefs), c.fullname, c.shortname, c.courseCode));
  const href = (id: string, tab: string, extra = "") => `#/course/${encodeURIComponent(id)}?tab=${tab}${extra}`;
  const count = new Map<string, { total: number; due: number }>();
  for (const x of kind === "cards" ? data.cards : data.notes) { const r = count.get(x.courseId) ?? { total: 0, due: 0 }; r.total++; if ("due" in x && isDue(x, now)) r.due++; count.set(x.courseId, r); }
  // A search on the cards page also looks inside the cards: a deck with a match stays, and the cards are listed.
  const inCards = kind === "cards" && q.trim() ? data.cards.filter((x) => scope.some((c) => c.id === x.courseId) && matchesCourse(q, x.front, x.back, x.tags?.join(" "))) : [];
  const decks = new Map<string, typeof data.cards>();
  if (kind === "cards") for (const x of data.cards) { const l = decks.get(x.courseId); if (l) l.push(x); else decks.set(x.courseId, [x]); }
  const rows = named.map((c) => ({ c, ...(count.get(c.id) ?? { total: 0, due: 0 }) })).sort((a, b) => (b.due - a.due) || (b.total - a.total) || courseName(a.c, prefs).localeCompare(courseName(b.c, prefs), lang));
  const dueAll = rows.reduce((n, r) => n + r.due, 0);
  const inScope = new Map(scope.map((c) => [c.id, c]));
  const recent = data.notes.filter((n) => (inScope.has(n.courseId) || (n.courseId === GENERAL && !inPlace && !inSem)) && (!q.trim() || matchesCourse(q, n.title, n.body, courseName(inScope.get(n.courseId), prefs))))
    .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, q.trim() ? 20 : 6);
  const fmt = new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { day: "numeric", month: "short" });
  const sections = arrange(rows, group, (r) => ({ semester: r.c.semester ?? "", institution: isLocalCourse(r.c) ? "" : r.c.accountId, degree: lens.homes.get(r.c.id) ?? "" }), lens.tracks.map((d) => d.id));
  const title = (key: string) => (group === "semester" ? semName(key) : group === "institution" ? placeName(key) : lens.tracks.find((d) => d.id === key)?.name ?? "");
  const where = (c: (typeof mine)[number]) => [group !== "semester" && c.semester && semName(c.semester), group !== "institution" && places.length > 1 && placeName(c.accountId)].filter(Boolean).join(" · ");
  const tile = ({ c, total }: (typeof rows)[number]) => kind === "cards" ? <DeckTile key={c.id} course={c} name={courseName(c, prefs)} cards={decks.get(c.id) ?? []} where={where(c)} /> : (
    <div key={c.id} data-tool-course className="relative" style={courseLook(c).vars}>
    <a href={href(c.id, "notes")} className="card lift flex h-full items-center gap-3 rounded-2xl bg-white p-4 pe-14 shadow-sm" style={{ background: "radial-gradient(90% 180% at var(--at) 0, var(--course-bg), transparent), var(--card)", borderColor: "var(--course-border)" }}>
      <CourseAvatar course={c} size={40} />
      <span className="min-w-0 flex-1">
        <span className="block break-words font-semibold text-slate-800">{courseName(c, prefs)}</span>
        <Suspense fallback={<span className="block text-xs text-slate-500">{t("tools.noteCount", { count: total })}</span>}><CourseNotesStatus courseId={c.id} /></Suspense>
        <span className="block truncate text-xs text-slate-500">{where(c)}</span>
      </span>
    </a>
    <ColorButton target={colorTarget(c)} className="absolute end-2.5 top-1/2 -translate-y-1/2" />
    </div>
  );
  const grid = (list: typeof rows) => <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Suspense fallback={<div style={{ minHeight: "10rem" }} />}>{list.map(tile)}</Suspense></div>;

  return (
    <div data-tour="tools" className="mx-auto max-w-4xl space-y-5">
      <header>
        <PageTitle n={kind === "cards" ? "layers" : "notebook"} tone={kind === "cards" ? "violet" : "mint"}>{t(kind === "cards" ? "tools.cardsTitle" : "tools.notesTitle")}</PageTitle>
        <p className="mt-1 text-sm text-slate-600">{t(kind === "cards" ? "tools.cardsSub" : "tools.notesSub")}</p>
      </header>
      {kind === "cards" && dueAll + scope.reduce((n, c) => n + (decks.get(c.id)?.length ?? 0), 0) > 0 && <Suspense fallback={<div style={{ minHeight: "7rem" }} />}><DeckSummary cards={scope.flatMap((c) => decks.get(c.id) ?? [])} /></Suspense>}
      {data.courses.length > 0 && <div data-tools-bar className="space-y-2">
        <DegreeSwitch tracks={lens.tracks} view={lens.view} onView={(v) => void lens.setView(v)} />
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(kind === "cards" ? "deck.search" : "tools.searchNotes")} aria-label={t(kind === "cards" ? "deck.search" : "tools.searchNotes")} className="col-span-2 sm:!w-auto sm:min-w-52 sm:flex-1" />
          {sems.length > 1 && <Select value={inSem} onChange={(e) => setSem(e.target.value)} aria-label={t("tools.semester")} className="min-w-0 sm:!w-auto"><option value="">{t("tools.allSemesters")}</option>{sems.filter(Boolean).map((s) => <option key={s} value={s}>{semName(s)}</option>)}</Select>}
          {places.length > 1 && <Select value={inPlace} onChange={(e) => setPlace(e.target.value)} aria-label={t("tools.institution")} className="min-w-0 sm:!w-auto sm:max-w-56"><option value="">{t("remind.allInstitutions")}</option>{places.map((p) => <option key={p} value={p}>{placeName(p)}</option>)}</Select>}
          <Select value={group} onChange={(e) => void setKV("tools.group", e.target.value)} aria-label={t("tools.groupBy")} className="min-w-0 sm:!w-auto">{GROUPS.filter((g) => g !== "degree" || lens.multi).map((g) => <option key={g} value={g}>{t(`tools.by.${g}`)}</option>)}</Select>
        </div>
      </div>}
      {kind === "notes" && <Suspense fallback={null}><FolderSummary /></Suspense>}
      {kind === "notes" && recent.length > 0 && (
        <Card className="space-y-2">
          <h2 className="text-sm font-semibold text-slate-700">{t(q.trim() ? "tools.foundNotes" : "tools.recentNotes")}</h2>
          <ul className="divide-y divide-slate-100">
            {recent.map((n) => (
              <li key={n.id}><a href={n.courseId === GENERAL ? `#/notes?note=${encodeURIComponent(n.id)}` : href(n.courseId, "notes", `&note=${encodeURIComponent(n.id)}`)} className="flex min-h-11 items-center gap-3 rounded-lg px-1 py-2 hover:bg-slate-50">
                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ ...(inScope.get(n.courseId) && courseLook(inScope.get(n.courseId)!).vars), background: "var(--course-accent)" }} />
                <span className="min-w-0 flex-1"><span className="block break-words text-sm font-medium text-slate-800">{n.title || t("tools.untitled")}</span>
                  <span className="block text-xs text-slate-500">{n.courseId === GENERAL ? t("notes.general") : courseName(inScope.get(n.courseId), prefs)}</span></span>
                <span className="shrink-0 text-xs text-slate-400">{fmt.format(n.updatedAt)}</span>
              </a></li>
            ))}
          </ul>
        </Card>
      )}
      {kind === "notes" && !q.trim() && (
        <a href="#/notes?general=1" data-general-notes className="card lift flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
          <IconBadge n="notebook" tone="mint" size={40} />
          <span className="min-w-0 flex-1"><span className="block font-semibold text-slate-800">{t("notes.general")}</span><span className="block text-xs text-slate-500">{t("tools.generalSub")}</span></span>
          <span className="shrink-0 text-xs text-slate-500">{t("tools.noteCount", { count: count.get(GENERAL)?.total ?? 0 })}</span>
        </a>
      )}
      {inCards.length > 0 && <Suspense fallback={null}><FoundCards cards={inCards} nameOf={(id) => courseName(inScope.get(id), prefs)} /></Suspense>}
      {rows.length === 0 ? (
        (!q.trim() || !(kind === "cards" ? inCards : recent).length) && <Card className="py-10 text-center"><IconBadge n={kind === "cards" ? "layers" : "notebook"} tone={kind === "cards" ? "violet" : "mint"} size={56} /><p className="mt-2 text-sm text-slate-600">{t(data.courses.length ? "tools.nothing" : "tools.noCourses")}</p></Card>
      ) : sections.length === 1 && group === "none" ? grid(rows) : (
        <div className="space-y-4">
          {sections.map((s, i) => {
            const n = s.items.reduce((a, r) => a + r.total, 0), due = s.items.reduce((a, r) => a + r.due, 0);
            return (
              // The newest group and every group with something in it start open; empty older ones are folded.
              <details key={`${group}:${s.key}:${!!q.trim()}`} data-tools-group={s.key} open={i === 0 || n > 0 || !!q.trim()} className="group/sec">
                <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg [&::-webkit-details-marker]:hidden">
                  <span aria-hidden className="text-slate-400 transition group-open/sec:rotate-180"><AppIcon n="chevron" /></span>
                  <h2 className="min-w-0 break-words font-bold text-slate-900">{title(s.key)}</h2>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 text-xs text-slate-600">{t("dash.courseCount", { count: s.items.length })}</span>
                  {due > 0 && <span className="shrink-0 rounded-full bg-amber-50 px-2 text-xs font-medium text-amber-800 ring-1 ring-amber-200">{t("tools.due", { count: due })}</span>}
                </summary>
                <div className="mt-2">{grid(s.items)}</div>
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
}
