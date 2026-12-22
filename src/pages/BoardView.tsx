/**
 * Task board ("לוח משימות"): personal tasks and homework as cards in four columns.
 * Same items as the calendar and the dashboard agenda, so a card moved here is moved everywhere.
 * Drag a card between columns (mouse), or use its arrow buttons / the arrow keys (phones, keyboards).
 */
import { useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Course, type PlannerItem } from "../db/db";
import { COLUMNS, DONE_KEEP_DAYS, allTags, groupBoard, parseTags, setStatus, setTags, stepColumn, type Column } from "../planner/board";
import { itemFromDraft, newDraft } from "../planner/personal";
import { courseName } from "../courses/prefs";
import { courseLook } from "../components/look";
import { celebrateAt, toast } from "../components/fx";
import { Button, Input, Select } from "../components/ui";
import { AppIcon } from "../components/ui/AppIcons";
import type { Sees } from "../grades/degreeStore";

const TYPE = "application/x-havruta-card";
const COL_ICON: Record<Column, string> = { todo: "clipboard", doing: "sliders", review: "hourglass", done: "checkCircle" };
const COL_TONE: Record<Column, string> = {
  todo: "bg-slate-50",
  doing: "bg-sky-50",
  review: "bg-amber-50",
  done: "bg-emerald-50",
};

export default function BoardView({ courses, sees, onOpen, onAdd }: { sees: Sees; courses: Course[]; onOpen: (p: PlannerItem) => void; onAdd: () => void }) {
  const { t, i18n } = useTranslation();
  const rtl = i18n.dir() === "rtl";
  const every = useLiveQuery(() => db.plannerItems.toArray(), []);
  const items = useMemo(() => (every ?? []).filter((p) => sees(p.courseId)), [every, sees]);
  const [courseId, setCourseId] = useState("");
  const [tag, setTag] = useState("");
  const [q, setQ] = useState("");
  const [phoneCol, setPhoneCol] = useState<Column>("todo");
  const [over, setOver] = useState<Column | null>(null);
  const cols = useMemo(() => groupBoard(items, { courseId: courseId || undefined, tag: tag || undefined, q }), [items, courseId, tag, q]);
  const tags = useMemo(() => allTags(items), [items]);
  const usedCourses = courses.filter((c) => items.some((p) => !p.deleted && p.courseId === c.id));
  const colName = (c: Column) => t(`board.col.${c}`);

  const move = async (id: string, to: Column) => {
    const undo = await setStatus(id, to);
    if (to === "done") celebrateAt(document.querySelector(`[data-col="done"]`), 48);
    if (undo) toast(t("board.moved", { col: colName(to) }), 5000, { label: t("dnd.undo"), run: () => void undo() });
  };
  const drop = (c: Column) => ({
    onDragOver: (e: DragEvent) => { if (Array.from(e.dataTransfer.types).includes(TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== c) setOver(c); } },
    onDragLeave: (e: DragEvent) => { if (!(e.currentTarget as Node).contains(e.relatedTarget as Node)) setOver(null); },
    onDrop: (e: DragEvent) => { setOver(null); const id = e.dataTransfer.getData(TYPE); if (id) { e.preventDefault(); void move(id, c); } },
  });

  const column = (c: Column, phone = false) => (
    <section key={c} data-col={c} aria-label={colName(c)} {...drop(c)}
      className={`flex min-w-0 flex-col gap-2 rounded-2xl p-2.5 transition-colors duration-150 ${COL_TONE[c]} ${over === c ? "ring-2 ring-brand-400" : ""} ${phone ? "" : "min-h-48"}`}>
      {!phone && (
        <h3 className="flex items-center justify-between px-1 text-sm font-semibold text-slate-700">
          <span><AppIcon n={COL_ICON[c]} /> {colName(c)}</span>
          <span className="rounded-full bg-white/80 px-2 text-xs font-medium text-slate-500">{cols[c].length}</span>
        </h3>
      )}
      {c === "todo" && <QuickAdd />}
      {cols[c].length ? (
        <ul className="flex flex-col gap-2">
          {cols[c].map((p) => <Card key={p.id} p={p} col={c} course={courses.find((x) => x.id === p.courseId)} rtl={rtl} onOpen={onOpen} onMove={(to) => void move(p.id, to)} onTag={setTag} />)}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-slate-300 px-3 py-6 text-center text-xs text-slate-500">{t(c === "done" ? "board.emptyDone" : "board.empty", { days: DONE_KEEP_DAYS })}</p>
      )}
    </section>
  );

  return (
    <div className="space-y-3" data-tour="board">
      <div className="flex flex-wrap items-center gap-2">
        <Input className="!w-full sm:!w-auto" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("board.search")} aria-label={t("board.search")} />
        {usedCourses.length > 0 && (
          <Select className="!w-full sm:!w-auto" value={courseId} onChange={(e) => setCourseId(e.target.value)} aria-label={t("board.course")}>
            <option value="">{t("board.allCourses")}</option>
            {usedCourses.map((c) => <option key={c.id} value={c.id}>{courseName(c)}</option>)}
          </Select>
        )}
        <Button variant="subtle" onClick={onAdd}><AppIcon n="plus" /> {t("board.addFull")}</Button>
      </div>
      {tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("board.tags")}>
          <span className="text-xs text-slate-500">{t("board.tags")}:</span>
          {tags.map((x) => (
            <button key={x} type="button" aria-pressed={tag === x} onClick={() => setTag(tag === x ? "" : x)}
              className={`rounded-full border px-2.5 py-0.5 text-xs transition ${tag === x ? "border-brand-500 bg-brand-700 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-brand-300"}`}>#{x}</button>
          ))}
        </div>
      )}
      <p className="text-xs text-slate-500">{t("board.hint")}</p>

      {/* Phone: one column at a time */}
      <div className="sm:hidden">
        <div role="tablist" aria-label={t("board.columns")} className="mb-2 grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1">
          {COLUMNS.map((c) => (
            <button key={c} type="button" role="tab" aria-selected={phoneCol === c} onClick={() => setPhoneCol(c)} {...drop(c)}
              className={`min-h-11 rounded-lg px-1 text-xs leading-tight ${phoneCol === c ? "bg-white font-semibold text-brand-700 shadow-sm" : "text-slate-600"}`}>
              <span aria-hidden><AppIcon n={COL_ICON[c]} /></span> {colName(c)} <span className="text-slate-400">({cols[c].length})</span>
            </button>
          ))}
        </div>
        {column(phoneCol, true)}
      </div>
      <div className="hidden sm:block">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{COLUMNS.map((c) => column(c))}</div>
      </div>
    </div>
  );
}

function QuickAdd() {
  const { t } = useTranslation();
  const [title, setTitle] = useState("");
  const add = async () => {
    const raw = title.trim();
    if (!raw) return;
    // "#tag" words in the title become tags.
    const tags = parseTags((raw.match(/#[^\s#,]+/g) ?? []).join(","));
    const clean = raw.replace(/#[^\s#,]+/g, "").replace(/\s+/g, " ").trim() || raw;
    const d = newDraft(new Date(), undefined, "task");
    await db.plannerItems.put({ ...itemFromDraft({ ...d, title: clean }), tags: tags.length ? tags : undefined });
    setTitle("");
  };
  return (
    <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <Input className="!py-1 text-sm" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("board.quick")} aria-label={t("board.quick")} maxLength={200} />
      <Button type="submit" className="!px-2.5" disabled={!title.trim()} aria-label={t("board.add")}><AppIcon n="plus" /></Button>
    </form>
  );
}

function Card({ p, col, course, rtl, onOpen, onMove, onTag }: { p: PlannerItem; col: Column; course?: Course; rtl: boolean; onOpen: (p: PlannerItem) => void; onMove: (to: Column) => void; onTag: (tag: string) => void }) {
  const { t, i18n } = useTranslation();
  const [editTags, setEditTags] = useState(false);
  const [tagText, setTagText] = useState("");
  const ref = useRef<HTMLLIElement>(null);
  const prev = stepColumn(col, -1);
  const next = stepColumn(col, 1);
  const late = col !== "done" && p.due * 1000 < Date.now();
  const steps = p.checklist.length ? `${p.checklist.filter((x) => x.done).length}/${p.checklist.length}` : "";
  const look = course ? courseLook(course) : null;
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== ref.current) return;
    // Visual direction: in Hebrew the next column is to the left.
    const fwd = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    if (e.key === fwd && next) { e.preventDefault(); onMove(next); }
    else if (e.key === back && prev) { e.preventDefault(); onMove(prev); }
    else if (e.key === "Enter") { e.preventDefault(); onOpen(p); }
  };
  const saveTags = async () => { await setTags(p.id, parseTags(tagText)); setEditTags(false); };

  return (
    <li ref={ref} tabIndex={0} draggable onKeyDown={onKey}
      onDragStart={(e) => { e.dataTransfer.setData(TYPE, p.id); e.dataTransfer.effectAllowed = "move"; }}
      aria-label={`${p.title}, ${t(`board.col.${col}`)}`}
      className="group cursor-grab rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition duration-150 hover:shadow-md active:cursor-grabbing">
      <button type="button" onClick={() => onOpen(p)} className={`block w-full text-start text-sm font-medium break-words text-slate-800 hover:text-brand-700 ${col === "done" ? "line-through opacity-70" : ""}`} dir="auto">
        {(p.kind ?? "homework") === "homework" ? <><AppIcon n="file" />{" "}</> : ""}{p.title}
      </button>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
        {course && look && <span className="max-w-full truncate rounded-md px-1.5 py-0.5" style={{ ...look.vars, background: "var(--course-bg)", color: "var(--course-text)" }} dir="auto">{courseName(course)}</span>}
        <span className={late ? "font-medium text-red-700" : "text-slate-500"}>
          {late ? `${t("board.late")} · ` : ""}{new Date(p.due * 1000).toLocaleDateString(i18n.language, { weekday: "short", day: "numeric", month: "numeric" })}
        </span>
        {steps && <span className="text-slate-500" title={t("board.steps")}><AppIcon n="checkSquare" /> <bdi dir="ltr">{steps}</bdi></span>}
      </div>
      {(p.tags?.length || editTags) ? (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {(p.tags ?? []).map((x) => <button key={x} type="button" onClick={() => onTag(x)} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600 hover:bg-brand-50">#{x}</button>)}
        </div>
      ) : null}
      {editTags && (
        <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); void saveTags(); }}>
          <Input autoFocus className="!py-1 text-xs" value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder={t("board.tagsPh")} aria-label={t("board.tags")} />
          <Button type="submit" className="!px-2 !py-1 text-xs">{t("board.save")}</Button>
        </form>
      )}
      <div className="mt-2 flex items-center justify-between gap-1">
        <button type="button" onClick={() => { setTagText((p.tags ?? []).join(", ")); setEditTags(!editTags); }} className="rounded-md px-1.5 py-1 text-xs text-slate-500 hover:bg-slate-100" aria-expanded={editTags}><AppIcon n="tag" /> {t("board.editTags")}</button>
        <div className="flex gap-1">
          {prev && <button type="button" onClick={() => onMove(prev)} aria-label={t("board.moveTo", { col: t(`board.col.${prev}`) })} title={t("board.moveTo", { col: t(`board.col.${prev}`) })} className="min-h-8 min-w-8 rounded-md border border-slate-200 text-sm text-slate-600 hover:bg-slate-50">{rtl ? "→" : "←"}</button>}
          {next && <button type="button" onClick={() => onMove(next)} aria-label={t("board.moveTo", { col: t(`board.col.${next}`) })} title={t("board.moveTo", { col: t(`board.col.${next}`) })} className="min-h-8 min-w-8 rounded-md border border-slate-200 text-sm text-slate-600 hover:bg-slate-50">{rtl ? "←" : "→"}</button>}
        </div>
      </div>
    </li>
  );
}
