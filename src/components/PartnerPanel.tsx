/** Working on one assignment in a pair: shared checklist, links, and who handed it in. Encrypted between the partners. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV, type Assignment } from "../db/db";
import { isDone } from "../moodle/submission";
import { createGroup, inviteLink, leaveGroup } from "../social/groups";
import { identity, publishPartner, subscribeCourse } from "../social/nostr";
import { whatsappUrl } from "../social/share";
import { setField, type EditableField, type KBoard, type KCard } from "../social/kanban";
import { linksOf, markSubmitted, newLink, newTask, partnerKey, submittedBy, tasksOf } from "../social/partner";
import { celebrateAt, toast } from "./fx";
import { Alert, Button, Input, Select, formatDate } from "./ui";
import { AppIcon } from "./ui/AppIcons";

export default function PartnerPanel({ a, courseHash }: { a: Assignment; courseHash: string }) {
  const { t, i18n } = useTranslation();
  const groups = useLiveQuery(() => db.groups.where("courseHash").equals(courseHash).toArray(), [courseHash]);
  const chosen = useLiveQuery(() => getKV<string>(`partner.group.${a.id}`, ""), [a.id]);
  const g = groups?.filter((x) => x.pair?.a === a.assignId).sort((x, y) => (y.joinedAt ?? y.createdAt) - (x.joinedAt ?? x.createdAt))[0] ?? groups?.find((x) => x.id === chosen);
  const board = useLiveQuery(async () => (g ? getKV<KBoard>(partnerKey(g.id, a.assignId), {}) : {} as KBoard), [g?.id, a.assignId]) ?? {};
  const [me, setMe] = useState({ pk: "", name: "" });
  const [title, setTitle] = useState("");
  const [link, setLink] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const gid = g?.id;
  useEffect(() => {
    void (async () => setMe({ pk: (await identity()).pk, name: await getKV<string>("settings.displayName", "") }))().catch(() => {});
  }, []);
  useEffect(() => {
    if (!gid) return;
    let close: (() => void) | undefined, dead = false;
    subscribeCourse(courseHash, undefined, { groupId: gid }).then((c) => { if (dead) c(); else close = c; }).catch(() => {});
    return () => { dead = true; close?.(); };
  }, [gid, courseHash]);

  if (!groups) return null;
  const share = (id: string, key: string, name: string) => inviteLink({ id, key, name, courseHash, createdAt: 0, pair: { a: a.assignId } });
  async function create() {
    setBusy(true);
    try { await createGroup(t("partner.roomName", { name: a.name }).slice(0, 100), courseHash, false, { a: a.assignId }); } catch { setErr(t("partner.fail")); } finally { setBusy(false); }
  }
  if (!g) {
    const study = groups.filter((x) => !x.pair);
    return (
      <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-4 text-sm">
        <p className="text-slate-700">{t("partner.intro")}</p>
        <Button onClick={() => void create()} disabled={busy}><AppIcon n="link" /> {t("partner.create")}</Button>
        {study.length > 0 && <label className="flex flex-wrap items-center gap-2 text-xs text-slate-600">{t("partner.orGroup")}
          <Select value="" className="!w-auto !py-1" onChange={(e) => void setKV(`partner.group.${a.id}`, e.target.value)}><option value="">{t("partner.pick")}</option>{study.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></label>}
        {err && <Alert tone="error">{err}</Alert>}
      </div>
    );
  }
  const send = (c: KCard) => { setErr(""); void publishPartner(g.id, a.assignId, [c]).catch(() => setErr(t("partner.fail"))); };
  const edit = <K extends EditableField>(c: KCard, k: K, v: KCard[K]["v"]) => send(setField(c, k, v, me.pk, Date.now()));
  const tasks = tasksOf(board), links = linksOf(board), done = submittedBy(board);
  const people = [...new Set([me.name, ...tasks.map((c) => c.assignee.v)].filter(Boolean))];
  const url = g.pair ? share(g.id, g.key, g.name) : "";
  return (
    <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-4 text-sm" data-testid="partner">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="min-w-0 flex-1 font-semibold"><AppIcon n="users" /> {t("partner.title")} <span className="text-xs font-normal text-slate-500"><AppIcon n="lock" /> {g.pair ? t("partner.private") : g.name}</span></h4>
        {g.pair ? <button type="button" className="text-xs text-red-700 hover:underline" onClick={() => { if (confirm(t("partner.leaveConfirm"))) void leaveGroup(g.id); }}>{t("partner.leave")}</button>
          : <button type="button" className="text-xs text-slate-600 hover:underline" onClick={() => void setKV(`partner.group.${a.id}`, "")}>{t("partner.change")}</button>}
      </div>
      {url && <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-slate-600">{t("partner.invite")}</span>
        <Button variant="subtle" className="!py-1 text-xs" onClick={async () => { try { await navigator.clipboard.writeText(url); toast(t("common.copied")); } catch { setErr(url); } }}><AppIcon n="copy" /> {t("partner.copy")}</Button>
        <a className="rounded-lg bg-emerald-50 px-2.5 py-1.5 font-medium text-emerald-800 hover:bg-emerald-100" href={whatsappUrl(`${t("partner.msg", { name: a.name })} ${url}`)} target="_blank" rel="noopener noreferrer"><AppIcon n="chat" /> WhatsApp</a>
      </div>}
      {done ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-emerald-50 p-3 text-emerald-900 ring-1 ring-emerald-200" role="status">
          <span className="min-w-0 flex-1 font-medium"><AppIcon n="checkCircle" /> {t("partner.submittedBy", { name: done.name || t("partner.someone"), when: formatDate(done.at * 1000, i18n.language) })}</span>
          <button type="button" className="text-xs underline" onClick={() => send(markSubmitted(board, "", me.pk, Date.now(), false))}>{t("partner.undo")}</button>
        </div>
      ) : (
        <div className="space-y-1 rounded-xl bg-amber-50 p-3 text-amber-900 ring-1 ring-amber-200">
          <p>{isDone(a.submissionStatus) ? t("partner.moodleSays") : t("partner.notYet")}</p>
          <Button className="!py-1" disabled={!me.pk} onClick={(e) => { celebrateAt(e.currentTarget); send(markSubmitted(board, me.name, me.pk, Date.now())); }}>{t("partner.mark")}</Button>
          <p className="text-xs">{t("partner.markHint")}</p>
        </div>
      )}
      <ul className="space-y-1">
        {tasks.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-2 py-1 ring-1 ring-slate-200">
            <label className="flex min-h-8 min-w-0 flex-1 items-center gap-2"><input type="checkbox" checked={c.col.v === "done"} onChange={(e) => edit(c, "col", e.target.checked ? "done" : "todo")} />
              <span dir="auto" className={`min-w-0 break-words ${c.col.v === "done" ? "text-slate-500 line-through" : ""}`}>{c.title.v}</span></label>
            <input key={c.assignee.v} defaultValue={c.assignee.v} list={`partner-${a.assignId}`} maxLength={60} placeholder={t("partner.who")} aria-label={`${t("partner.who")}: ${c.title.v}`} className="w-24 rounded-full bg-violet-100 px-2 py-0.5 text-center text-xs text-violet-800"
              onBlur={(e) => { const v = e.target.value.trim(); if (v !== c.assignee.v) edit(c, "assignee", v); }} />
            <button type="button" aria-label={`${t("partner.remove")}: ${c.title.v}`} className="min-h-8 min-w-8 rounded-lg text-slate-400 hover:bg-slate-100" onClick={() => edit(c, "deleted", true)}><AppIcon n="x" /></button>
          </li>
        ))}
      </ul>
      <datalist id={`partner-${a.assignId}`}>{people.map((p) => <option key={p} value={p} />)}</datalist>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!title.trim() || !me.pk) return; send(newTask(title, me.pk, Date.now())); setTitle(""); }}>
        <Input value={title} maxLength={200} dir="auto" onChange={(e) => setTitle(e.target.value)} placeholder={t("partner.taskPh")} aria-label={t("partner.addTask")} className="!py-1" />
        <Button type="submit" variant="subtle" className="shrink-0 !py-1"><AppIcon n="plus" /> {t("partner.add")}</Button>
      </form>
      {links.length > 0 && <ul className="flex flex-wrap gap-2">{links.map((c) => <li key={c.id} className="flex items-center rounded-full bg-white ps-3 ring-1 ring-slate-200">
        <a href={c.link.v} target="_blank" rel="noopener noreferrer" title={c.link.v} className="text-brand-700 hover:underline"><AppIcon n="link" /> <bdi>{c.title.v}</bdi></a>
        <button type="button" aria-label={`${t("partner.remove")}: ${c.title.v}`} className="min-h-8 min-w-8 text-slate-400" onClick={() => edit(c, "deleted", true)}><AppIcon n="x" /></button></li>)}</ul>}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!me.pk) return; const c = newLink(link, me.pk, Date.now()); if (!c) { setErr(t("partner.badLink")); return; } send(c); setLink(""); }}>
        <Input value={link} dir="ltr" onChange={(e) => setLink(e.target.value)} placeholder="Overleaf / GitHub / Google Docs" aria-label={t("partner.addLink")} className="!py-1" />
        <Button type="submit" variant="subtle" className="shrink-0 !py-1" disabled={!link.trim()}><AppIcon n="link" /> {t("partner.add")}</Button>
      </form>
      {err && <Alert tone="error"><span className="break-all">{err}</span></Alert>}
    </div>
  );
}
