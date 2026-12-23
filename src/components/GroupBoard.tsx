import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { safeHref } from "../lib/safe";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, type Group } from "../db/db";
import { identity, publishKanban, subscribeCourse } from "../social/nostr";
import { COLUMNS, columnCards, newCard, orderBetween, setField, type Column, type EditableField, type KBoard, type KCard } from "../social/kanban";
import { Button, Input } from "./ui";
import { AppIcon, IconBadge } from "./ui/AppIcons";
import type { Tone } from "./ui/palette";
import { toneVars } from "./ui/palette";

const COL_TONE: Record<Column, Tone> = { todo: "sky", writing: "amber", review: "violet", done: "mint" };
const TYPE = "application/x-havruta-group-card";

/** The group's task board: add inside a column, drag a card or tap its next step. Everything is encrypted for the group. */
export function GroupBoard({ g }: { g: Group }) {
  const { t, i18n } = useTranslation();
  const saved = useLiveQuery(() => getKV<KBoard>(`kanban.${g.id}`, {}), [g.id]);
  const board = saved ?? {};
  const [me, setMe] = useState({ pk: "", name: "" });
  const [adding, setAdding] = useState<Column | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [over, setOver] = useState<{ col: Column; before?: string } | null>(null);

  useEffect(() => {
    let close: (() => void) | undefined;
    let dead = false;
    subscribeCourse(g.courseHash, undefined, { groupId: g.id }).then((c) => { if (dead) c(); else close = c; }).catch((e) => console.warn(e));
    (async () => setMe({ pk: (await identity()).pk, name: await getKV<string>("settings.displayName", "") }))();
    return () => { dead = true; close?.(); };
  }, [g.courseHash]);

  // Names seen in this group, for the "who" field.
  const people = useLiveQuery(async () => {
    const names = new Set<string>();
    (await db.posts.where("groupId").equals(g.id).toArray()).forEach((p) => p.authorName && names.add(p.authorName));
    Object.values(board).forEach((c) => c.assignee.v && names.add(c.assignee.v));
    return [...names].slice(0, 40);
  }, [g.id, board]) ?? [];

  const cols = useMemo(() => Object.fromEntries(COLUMNS.map((c) => [c, columnCards(board, c)])) as Record<Column, KCard[]>, [board]);
  const total = COLUMNS.reduce((n, c) => n + cols[c].length, 0);

  const send = (c: KCard) => publishKanban(g.id, [c]).catch((e) => console.warn(e));
  const edit = <K extends EditableField>(c: KCard, key: K, v: KCard[K]["v"]) => send(setField(c, key, v, me.pk, Date.now()));
  const add = (col: Column, title: string) => {
    if (!title.trim() || !me.pk) return;
    void send(newCard(crypto.randomUUID(), title.trim(), me.pk, Date.now(), col, orderBetween(cols[col].at(-1)?.order.v, undefined)));
  };
  /** Put a card in a column, before another card or at the end. */
  const place = (c: KCard, col: Column, before?: string) => {
    const list = cols[col].filter((x) => x.id !== c.id);
    const i = before ? list.findIndex((x) => x.id === before) : -1;
    const order = i < 0 ? orderBetween(list.at(-1)?.order.v, undefined) : orderBetween(list[i - 1]?.order.v, list[i].order.v);
    const now = Date.now();
    void send(setField(col === c.col.v ? c : setField(c, "col", col, me.pk, now), "order", order, me.pk, now));
  };
  const step = (c: KCard, dir: 1 | -1) => {
    const list = cols[c.col.v], i = list.findIndex((x) => x.id === c.id);
    if (dir < 0 ? i > 0 : i < list.length - 1) place(c, c.col.v, dir < 0 ? list[i - 1].id : list[i + 2]?.id);
  };
  const dropOn = (col: Column, before?: string) => ({
    onDragOver: (e: DragEvent) => { if (!e.dataTransfer.types.includes(TYPE)) return; e.preventDefault(); e.stopPropagation(); if (over?.col !== col || over.before !== before) setOver({ col, before }); },
    onDrop: (e: DragEvent) => { const c = board[e.dataTransfer.getData(TYPE)]; if (!c) return; e.preventDefault(); e.stopPropagation(); setOver(null); if (c.id !== before) place(c, col, before); },
  });

  if (saved && !total && !adding) return (
    <div className="flex min-h-80 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-300 px-6 py-12 text-center">
      <IconBadge n="checkSquare" tone="mint" size={56} />
      <p className="max-w-sm text-sm text-slate-600">{t("kanban.empty")}</p>
      <Button onClick={() => setAdding("todo")}><AppIcon n="plus" /> {t("kanban.addFirst")}</Button>
    </div>
  );

  return (
    <section aria-label={t("group.tab.tasks")}>
      {/* On a phone the columns slide sideways, one and a bit at a time. */}
      <div className="-mx-4 flex snap-x snap-mandatory scroll-px-4 items-start gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:snap-none sm:grid-cols-2 sm:overflow-visible sm:px-0 xl:grid-cols-4" onDragEnd={() => setOver(null)}>
        {COLUMNS.map((col) => (
          <section key={col} data-col={col} aria-label={t(`kanban.col.${col}`)} {...dropOn(col)} style={toneVars(COL_TONE[col])}
            className={`w-[80vw] shrink-0 min-w-0 snap-start rounded-2xl bg-slate-100 p-2 transition sm:w-auto ${over?.col === col ? "outline-2 outline-brand-400" : ""}`}>
            <h3 className="flex items-center gap-2 px-1.5 pb-2 pt-1 text-sm font-semibold text-slate-800">
              <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: "var(--course-accent)" }} />{t(`kanban.col.${col}`)}
              <span className="text-xs font-normal text-slate-500">{cols[col].length}</span>
            </h3>
            <ul className="space-y-2">
              {cols[col].map((c, i) => (
                <CardRow key={c.id} c={c} me={me.name} lang={i18n.language} open={open === c.id} listId={`ppl-${g.id}`} insert={over?.col === col && over.before === c.id}
                  onOpen={() => setOpen(open === c.id ? null : c.id)} onEdit={(k, v) => void edit(c, k, v as never)} onMove={(to) => place(c, to)} onStep={(d) => step(c, d)} first={i === 0} last={i === cols[col].length - 1} drop={dropOn(col, c.id)} />
              ))}
            </ul>
            {adding === col ? <QuickAdd onAdd={(x) => add(col, x)} onClose={() => setAdding(null)} />
              : <button type="button" onClick={() => setAdding(col)} className={`flex min-h-10 w-full items-center gap-1.5 rounded-xl px-2 text-sm text-slate-500 transition hover:bg-white hover:text-slate-800 ${cols[col].length ? "mt-2" : ""}`}><AppIcon n="plus" /> {t("kanban.addHere")}</button>}
          </section>
        ))}
      </div>
      <datalist id={`ppl-${g.id}`}>{people.map((p) => <option key={p} value={p} />)}</datalist>
    </section>
  );
}

/** Type, Enter, type the next one. Escape or an empty field closes it. */
function QuickAdd({ onAdd, onClose }: { onAdd: (title: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [v, setV] = useState("");
  const submit = () => { if (!v.trim()) { onClose(); return; } onAdd(v); setV(""); };
  return (
    <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); submit(); }} onBlur={(e) => { if (!v.trim() && !e.currentTarget.contains(e.relatedTarget as Node)) onClose(); }}>
      <Input autoFocus value={v} maxLength={200} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }} placeholder={t("kanban.addPh")} aria-label={t("kanban.addHere")} />
      <Button type="submit" className="!px-3" disabled={!v.trim()} aria-label={t("kanban.add")}><AppIcon n="plus" /></Button>
    </form>
  );
}

function CardRow({ c, me, lang, open, listId, insert, first, last, onOpen, onEdit, onMove, onStep, drop }: {
  c: KCard; me: string; lang: string; open: boolean; listId: string; insert: boolean; first: boolean; last: boolean;
  onOpen: () => void; onEdit: (k: EditableField, v: string | number | boolean | null) => void; onMove: (to: Column) => void; onStep: (d: 1 | -1) => void; drop: object;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLLIElement>(null);
  const col = c.col.v, next = COLUMNS[COLUMNS.indexOf(col) + 1];
  const late = !!c.due.v && c.due.v < Date.now() / 1000 && col !== "done";
  const href = safeHref(c.link.v);
  const dateIn = c.due.v ? new Date(c.due.v * 1000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : "";
  return (
    <li ref={ref} {...drop} draggable={!open} onDragStart={(e) => { e.dataTransfer.setData(TYPE, c.id); e.dataTransfer.effectAllowed = "move"; }}
      className={`rounded-xl bg-white p-2.5 text-sm shadow-sm ring-1 ring-slate-200 transition hover:shadow-md ${open ? "" : "cursor-grab active:cursor-grabbing"} ${insert ? "border-t-2 border-brand-500" : ""}`}>
      <button type="button" className={`w-full break-words text-start font-medium leading-snug hover:text-brand-700 ${col === "done" ? "text-slate-500 line-through" : "text-slate-900"}`} aria-expanded={open} onClick={onOpen}>{c.title.v}</button>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
        {c.assignee.v && <span className="inline-flex items-center gap-1"><AppIcon n="user" /> {c.assignee.v}</span>}
        {c.due.v && <span className={`inline-flex items-center gap-1 ${late ? "font-semibold text-red-700" : ""}`}><AppIcon n="calendar" /> {new Date(c.due.v * 1000).toLocaleDateString(lang, { day: "numeric", month: "short" })}</span>}
        {href && <a href={href} target={c.link.v.startsWith("#") ? undefined : "_blank"} rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-700 hover:underline"><AppIcon n="link" /> {t("kanban.link")}</a>}
        {next && !open && <button type="button" onClick={() => onMove(next)} title={t("kanban.moveTo", { col: t(`kanban.col.${next}`) })} aria-label={t("kanban.moveTo", { col: t(`kanban.col.${next}`) })}
          className="ms-auto inline-flex min-h-8 items-center gap-1 rounded-lg px-2 font-medium text-brand-700 hover:bg-brand-50">{t(`kanban.col.${next}`)} <AppIcon n={next === "done" ? "check" : "next"} /></button>}
      </div>
      {open && (
        <div className="mt-2.5 grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-2.5">
          <div role="radiogroup" aria-label={t("kanban.status")} className="grid grid-cols-2 gap-1">
            {COLUMNS.map((x) => <button key={x} type="button" role="radio" aria-checked={x === col} onClick={() => x !== col && onMove(x)} style={x === col ? { ...toneVars(COL_TONE[x]), background: "var(--course-bg)", color: "var(--course-text)" } : undefined}
              className={`min-h-9 rounded-lg px-2 text-xs ${x === col ? "font-semibold" : "text-slate-600 hover:bg-slate-100"}`}>{t(`kanban.col.${x}`)}</button>)}
          </div>
          <Input aria-label={t("kanban.cardTitle")} defaultValue={c.title.v} maxLength={200} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== c.title.v) onEdit("title", v); }} />
          <label className="grid grid-cols-1 gap-0.5 text-xs text-slate-600">{t("kanban.who")}
            <Input list={listId} defaultValue={c.assignee.v} key={c.assignee.v} maxLength={60} placeholder={me || t("kanban.whoPh")} onBlur={(e) => { const v = e.target.value.trim(); if (v !== c.assignee.v) onEdit("assignee", v); }} />
          </label>
          <label className="grid grid-cols-1 gap-0.5 text-xs text-slate-600">{t("kanban.due")}
            <Input type="date" defaultValue={dateIn} onChange={(e) => onEdit("due", e.target.value ? Math.round(new Date(`${e.target.value}T23:59`).getTime() / 1000) : null)} />
          </label>
          <label className="grid grid-cols-1 gap-0.5 text-xs text-slate-600">{t("kanban.linkLabel")}
            <Input type="url" dir="ltr" defaultValue={c.link.v} placeholder="https://…" onBlur={(e) => { const v = e.target.value.trim(); if (v !== c.link.v && (v === "" || /^https:\/\/\S+$/i.test(v))) onEdit("link", v); }} />
          </label>
          <div className="flex items-center gap-1">
            {!c.assignee.v && me && <Button variant="subtle" className="!px-2.5 text-xs" onClick={() => onEdit("assignee", me)}><AppIcon n="hand" /> {t("kanban.takeIt")}</Button>}
            <span className="flex-1" />
            <button type="button" disabled={first} onClick={() => onStep(-1)} aria-label={t("kanban.up")} title={t("kanban.up")} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"><span className="rotate-180"><AppIcon n="chevron" /></span></button>
            <button type="button" disabled={last} onClick={() => onStep(1)} aria-label={t("kanban.down")} title={t("kanban.down")} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"><AppIcon n="chevron" /></button>
            <button type="button" onClick={() => { if (confirm(t("kanban.deleteConfirm"))) onEdit("deleted", true); }} aria-label={t("kanban.delete")} title={t("kanban.delete")} className="flex h-9 w-9 items-center justify-center rounded-lg text-red-700 hover:bg-red-50"><AppIcon n="trash" /></button>
          </div>
        </div>
      )}
    </li>
  );
}
