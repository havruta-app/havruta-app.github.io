import { useEffect, useMemo, useState } from "react";
import { safeHref } from "../lib/safe";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, type Group } from "../db/db";
import { identity, publishKanban, subscribeCourse } from "../social/nostr";
import { COLUMNS, columnCards, newCard, orderBetween, setField, type Column, type EditableField, type KBoard, type KCard } from "../social/kanban";
import { Button, Input } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const COL_ICON: Record<Column, string> = { todo: "clipboard", writing: "write", review: "search", done: "checkCircle" };

/** Encrypted exam-prep board for one study group. */
export function GroupBoard({ g }: { g: Group }) {
  const { t, i18n } = useTranslation();
  const board = useLiveQuery(() => getKV<KBoard>(`kanban.${g.id}`, {}), [g.id]) ?? {};
  const [me, setMe] = useState({ pk: "", name: "" });
  const [adding, setAdding] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let close: (() => void) | undefined;
    let dead = false;
    subscribeCourse(g.courseHash).then((c) => { if (dead) c(); else close = c; }).catch((e) => console.warn(e));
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
  const total = Object.values(board).filter((c) => !c.deleted.v).length;

  const send = (c: KCard) => publishKanban(g.id, [c]).catch((e) => console.warn(e));
  const edit = <K extends EditableField>(c: KCard, key: K, v: KCard[K]["v"]) => send(setField(c, key, v, me.pk, Date.now()));
  const add = (col: Column, title: string) => {
    if (!title.trim() || !me.pk) return;
    const last = cols[col].at(-1)?.order.v;
    void send(newCard(crypto.randomUUID(), title, me.pk, Date.now(), col, orderBetween(last, undefined)));
  };
  const move = (c: KCard, dir: 1 | -1) => {
    const i = COLUMNS.indexOf(c.col.v) + dir;
    if (i < 0 || i >= COLUMNS.length) return;
    const to = COLUMNS[i];
    const moved = setField(c, "col", to, me.pk, Date.now());
    void send(setField(moved, "order", orderBetween(cols[to].at(-1)?.order.v, undefined), me.pk, Date.now()));
  };
  const shift = (c: KCard, dir: 1 | -1) => {
    const list = cols[c.col.v];
    const i = list.findIndex((x) => x.id === c.id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    const [a, b] = dir < 0 ? [list[j - 1]?.order.v, list[j].order.v] : [list[j].order.v, list[j + 1]?.order.v];
    void edit(c, "order", orderBetween(a, b));
  };
  const dateIn = (s: number | null) => (s ? new Date(s * 1000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : "");
  const nowS = Date.now() / 1000;

  return (
    <section aria-label={t("kanban.title")} className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold"><AppIcon n="layers" /> {t("kanban.title")}</h2>
        <p className="text-xs text-slate-500"><AppIcon n="lock" /> {t("kanban.private")} · {t("kanban.count", { count: total })}</p>
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); add("todo", adding); setAdding(""); }}>
        <Input value={adding} onChange={(e) => setAdding(e.target.value)} maxLength={200} placeholder={t("kanban.addPh")} aria-label={t("kanban.add")} />
        <Button type="submit" disabled={!adding.trim()}>{t("kanban.add")}</Button>
      </form>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((col) => (
          <div key={col} className="rounded-2xl bg-slate-100 p-2">
            <h3 className="mb-2 flex items-center justify-between px-1 text-sm font-semibold">
              <span><AppIcon n={COL_ICON[col]} /> {t(`kanban.col.${col}`)}</span>
              <span className="rounded-full bg-white px-2 text-xs text-slate-500">{cols[col].length}</span>
            </h3>
            <ul className="space-y-2">
              {cols[col].map((c, idx) => {
                const late = c.due.v && c.due.v < nowS && col !== "done";
                return (
                  <li key={c.id} className="rounded-xl bg-white p-2 text-sm shadow-sm ring-1 ring-slate-200">
                    <button className="w-full text-start font-medium hover:text-brand-700" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>{c.title.v}</button>
                    <div className="mt-1 flex flex-wrap gap-1 text-xs text-slate-500">
                      {c.assignee.v && <span><AppIcon n="user" /> {c.assignee.v}</span>}
                      {c.due.v && <span className={late ? "font-semibold text-red-600" : ""}><AppIcon n="calendar" /> {new Date(c.due.v * 1000).toLocaleDateString(i18n.language, { day: "numeric", month: "short" })}</span>}
                      {safeHref(c.link.v) && <a href={safeHref(c.link.v)} target={c.link.v.startsWith("#") ? undefined : "_blank"} rel="noopener noreferrer" className="text-brand-700 underline"><AppIcon n="link" /> {t("kanban.link")}</a>}
                    </div>
                    {open === c.id && (
                      <div className="mt-2 grid gap-2 border-t border-slate-100 pt-2">
                        <label className="grid gap-0.5 text-xs">{t("kanban.cardTitle")}
                          <Input defaultValue={c.title.v} maxLength={200} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== c.title.v && edit(c, "title", e.target.value.trim())} />
                        </label>
                        <label className="grid gap-0.5 text-xs">{t("kanban.who")}
                          <Input list={`ppl-${g.id}`} defaultValue={c.assignee.v} maxLength={60} placeholder={me.name || t("kanban.whoPh")} onBlur={(e) => e.target.value.trim() !== c.assignee.v && edit(c, "assignee", e.target.value.trim())} />
                        </label>
                        <label className="grid gap-0.5 text-xs">{t("kanban.due")}
                          <Input type="date" defaultValue={dateIn(c.due.v)} onChange={(e) => edit(c, "due", e.target.value ? Math.round(new Date(`${e.target.value}T23:59`).getTime() / 1000) : null)} />
                        </label>
                        <label className="grid gap-0.5 text-xs">{t("kanban.linkLabel")}
                          <Input type="url" dir="ltr" defaultValue={c.link.v} placeholder="https://…" onBlur={(e) => {
                            const v = e.target.value.trim();
                            if (v !== c.link.v && (v === "" || /^https:\/\/\S+$/i.test(v))) edit(c, "link", v);
                          }} />
                        </label>
                        {!c.assignee.v && me.name && <Button variant="subtle" onClick={() => edit(c, "assignee", me.name)}><AppIcon n="hand" /> {t("kanban.takeIt")}</Button>}
                        <Button variant="subtle" className="text-red-700" onClick={() => { if (confirm(t("kanban.deleteConfirm"))) void edit(c, "deleted", true); }}><AppIcon n="trash" /> {t("kanban.delete")}</Button>
                      </div>
                    )}
                    <div className="mt-2 flex items-center gap-1">
                      <button className="min-h-8 min-w-8 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30" disabled={col === COLUMNS[0]} onClick={() => move(c, -1)} aria-label={t("kanban.back")} title={t("kanban.back")}><span className="rtl:hidden">←</span><span className="ltr:hidden">→</span></button>
                      <button className="min-h-8 min-w-8 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30" disabled={idx === 0} onClick={() => shift(c, -1)} aria-label={t("kanban.up")} title={t("kanban.up")}>↑</button>
                      <button className="min-h-8 min-w-8 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30" disabled={idx === cols[col].length - 1} onClick={() => shift(c, 1)} aria-label={t("kanban.down")} title={t("kanban.down")}>↓</button>
                      <span className="flex-1" />
                      <button className="min-h-8 rounded-lg px-2 text-xs font-medium text-brand-700 hover:bg-brand-50 disabled:opacity-30" disabled={col === COLUMNS[COLUMNS.length - 1]} onClick={() => move(c, 1)}>
                        {col !== "done" && t(`kanban.col.${COLUMNS[COLUMNS.indexOf(col) + 1]}`)} <span className="rtl:hidden">→</span><span className="ltr:hidden">←</span>
                      </button>
                    </div>
                  </li>
                );
              })}
              {!cols[col].length && <li className="px-1 py-3 text-center text-xs text-slate-400">{t("kanban.emptyCol")}</li>}
            </ul>
          </div>
        ))}
      </div>
      <datalist id={`ppl-${g.id}`}>{people.map((p) => <option key={p} value={p} />)}</datalist>
    </section>
  );
}
