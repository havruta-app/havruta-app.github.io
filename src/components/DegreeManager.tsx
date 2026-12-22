/** "Manage degrees & assign courses": add, rename, set targets, choose the current degree, and move courses by semester or one by one. */
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV } from "../db/db";
import { courseName, useCoursePrefs } from "../courses/prefs";
import { DEGREE_TYPES, PRESETS, PRIMARY, degreeHomes, degreeOf, type DegreeTrack, type DegreeType } from "../grades/degrees";
import { useDegrees } from "../grades/degreeStore";
import { addDegree, assignDegree, assignSemester, deleteDegree, editDegree, setActiveDegree } from "../grades/degreeEdit";
import type { ManualCourse } from "../grades/overview";
import { semLabel } from "../util/semester";
import { toast } from "./fx";
import { Button, Input, Select } from "./ui";
import { useFocusTrap } from "./useFocusTrap";
import { AppIcon } from "./ui/AppIcons";

interface Item { id: string; name: string; semester: string; degree: string; teach?: boolean }

export default function DegreeManager({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  const { tracks, multi, ready } = useDegrees();
  const [adding, setAdding] = useState(false);
  const form = !multi || adding;
  if (!ready) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="deg-title" className="max-h-[90dvh] w-full max-w-2xl animate-pop overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl sm:p-5" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
        <div className="flex items-start gap-2">
          <h2 id="deg-title" className="flex-1 text-lg font-bold text-slate-900"><AppIcon n="cap" /> {t(multi ? "degrees.title" : "degrees.addTitle")}</h2>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="x" /></button>
        </div>
        {form ? <AddForm first={!multi} onCancel={multi ? () => setAdding(false) : onClose} onDone={() => setAdding(false)} /> : <>
          <ul className="mt-3 space-y-2">{tracks.map((d) => <TrackRow key={d.id} d={d} />)}</ul>
          <Button variant="subtle" className="mt-2" onClick={() => setAdding(true)}><AppIcon n="plus" /> {t("degrees.addAnother")}</Button>
          <Assign tracks={tracks} />
          <div className="mt-4 flex justify-end"><Button onClick={onClose}>{t("degrees.done")}</Button></div>
        </>}
      </div>
    </div>, document.body);
}

const num = (s: string) => (s.trim() === "" ? undefined : Math.max(0, Math.min(400, Number(s) || 0)));

function AddForm({ first, onCancel, onDone }: { first: boolean; onCancel: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const [type, setType] = useState<DegreeType>("master");
  const [name, setName] = useState(t("degrees.type.master"));
  const [target, setTarget] = useState(String(PRESETS.master.target ?? ""));
  const [thesis, setThesis] = useState("");
  const [active, setActive] = useState(true);
  const [was, setWas] = useState<DegreeType>("bachelor");
  const [wasName, setWasName] = useState(t("degrees.type.bachelor"));
  const pick = (x: DegreeType) => { setType(x); setName(x === "custom" ? "" : t(`degrees.type.${x}`)); setTarget(String(PRESETS[x].target ?? "")); };
  return (
    <form className="mt-3 space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      if (!name.trim()) return;
      await addDegree({ name: name.trim(), type, targetCredits: num(target), thesisCredits: num(thesis) }, { name: wasName.trim() || t(`degrees.type.${was}`), type: was }, active);
      toast(t("degrees.added", { name: name.trim() })); onDone();
    }}>
      {first && <p className="text-sm text-slate-600">{t("degrees.addIntro")}</p>}
      <div role="radiogroup" aria-label={t("degrees.kind")} className="flex flex-wrap gap-1.5">
        {DEGREE_TYPES.map((x) => <button key={x} type="button" role="radio" aria-checked={type === x} onClick={() => pick(x)}
          className={`min-h-9 rounded-full px-3 text-sm font-medium ring-1 transition ${type === x ? "bg-brand-700 text-white ring-brand-700" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`}>{t(`degrees.type.${x}`)}</button>)}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium text-slate-700">{t("degrees.name")}<Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required className="mt-1" /></label>
        <label className="text-sm font-medium text-slate-700">{t("degrees.target")}<Input type="number" min={0} max={400} value={target} onChange={(e) => setTarget(e.target.value)} className="mt-1" list="deg-targets" /></label>
        <datalist id="deg-targets">{(PRESETS[type].targets ?? []).map((n) => <option key={n} value={n} />)}</datalist>
        {type !== "bachelor" && type !== "preparatory" && <label className="text-sm font-medium text-slate-700">{t("degrees.thesis")}<Input type="number" min={0} max={400} value={thesis} onChange={(e) => setThesis(e.target.value)} placeholder={t("degrees.optional")} className="mt-1" /></label>}
      </div>
      {first && (
        <fieldset className="rounded-xl bg-slate-50 p-3">
          <legend className="sr-only">{t("degrees.soFar")}</legend>
          <p className="mb-2 text-sm text-slate-700">{t("degrees.soFar")}</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Select aria-label={t("degrees.kind")} value={was} onChange={(e) => { const x = e.target.value as DegreeType; setWas(x); setWasName(t(`degrees.type.${x}`)); }}>{DEGREE_TYPES.map((x) => <option key={x} value={x}>{t(`degrees.type.${x}`)}</option>)}</Select>
            <Input aria-label={t("degrees.name")} value={wasName} onChange={(e) => setWasName(e.target.value)} maxLength={40} />
          </div>
        </fieldset>
      )}
      <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" className="mt-1" checked={active} onChange={(e) => setActive(e.target.checked)} /><span>{t("degrees.activeNow")}<br /><span className="text-xs text-slate-500">{t("degrees.activeHint")}</span></span></label>
      <div className="flex justify-end gap-2"><Button type="button" variant="subtle" onClick={onCancel}>{t("common.cancel")}</Button><Button type="submit">{t("degrees.create")}</Button></div>
    </form>
  );
}

function TrackRow({ d }: { d: DegreeTrack }) {
  const { t } = useTranslation();
  const field = "text-xs text-slate-500";
  return (
    <li data-degree={d.id} className="rounded-xl border border-slate-200 p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_7rem_7rem]">
        <label className={`${field} col-span-2 sm:col-span-1`}>{t(`degrees.type.${d.type}`)}<Input defaultValue={d.name} maxLength={40} aria-label={t("degrees.name")} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== d.name) void editDegree(d.id, { name: v }); else e.target.value = d.name; }} /></label>
        <label className={field}>{t("degrees.target")}<Input type="number" min={0} max={400} defaultValue={d.targetCredits ?? ""} onBlur={(e) => void editDegree(d.id, { targetCredits: num(e.target.value) })} /></label>
        <label className={field}>{t("degrees.thesis")}<Input type="number" min={0} max={400} defaultValue={d.thesisCredits ?? ""} onBlur={(e) => void editDegree(d.id, { thesisCredits: num(e.target.value) })} /></label>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <label className="flex min-h-9 items-center gap-1.5 text-slate-700"><input type="radio" name="deg-active" checked={!!d.isActive} onChange={() => void setActiveDegree(d.id)} />{t("degrees.current")}</label>
        {d.id === PRIMARY ? <span className="ms-auto text-xs text-slate-500">{t("degrees.firstNote")}</span>
          : <button type="button" className="ms-auto min-h-9 rounded-lg px-2 text-sm text-red-600 hover:bg-red-50" onClick={async () => { if (confirm(t("degrees.deleteConfirm", { name: d.name }))) { const count = await deleteDegree(d.id); toast(t("degrees.deleted", { count })); } }}><AppIcon n="trash" /> {t("degrees.delete")}</button>}
      </div>
    </li>
  );
}

function Assign({ tracks }: { tracks: DegreeTrack[] }) {
  const { t } = useTranslation();
  const prefs = useCoursePrefs();
  const found = useLiveQuery(async () => {
    const courses = await db.courses.toArray(), homes = degreeHomes(courses, tracks), manual = await getKV<ManualCourse[]>("grades.manual", []);
    return [...courses.map((c): Item => ({ id: c.id, name: courseName(c, prefs), semester: c.semester ?? "", degree: homes.get(c.id)!, teach: c.role === "staff" })), ...manual.map((m): Item => ({ id: `m:${m.id}`, name: m.name, semester: m.semester, degree: degreeOf(m, tracks) }))];
  }, [prefs, tracks]) ?? [];
  if (!found.length) return null;
  const items = found.filter((x) => !x.teach), teaching = found.filter((x) => x.teach);
  const groups = [...new Set(items.map((x) => x.semester))].sort().reverse();
  const options = tracks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>);
  const one = (x: Item) => (
    <li key={x.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 break-words">{x.name}</span>
      <Select className="!w-auto max-w-[9rem] !py-1 text-xs" aria-label={t("degrees.moveCourse", { name: x.name })} value={x.degree} onChange={(e) => void assignDegree([x.id], e.target.value)}>{options}</Select></li>
  );
  const move = async (sem: string, onwards: boolean, to: string) => {
    const count = sem ? await assignSemester(sem, onwards, to) : (await assignDegree(items.filter((x) => !x.semester).map((x) => x.id), to), items.filter((x) => !x.semester).length);
    toast(t("degrees.moved", { count, name: tracks.find((d) => d.id === to)?.name }));
  };
  return (
    <section className="mt-5">
      <h3 className="font-semibold text-slate-900">{t("degrees.assign")}</h3>
      <p className="text-xs text-slate-500">{t("degrees.assignHint")}</p>
      <ul className="mt-2 space-y-2">
        {groups.map((sem) => {
          const list = items.filter((x) => x.semester === sem), same = list.every((x) => x.degree === list[0].degree) ? list[0].degree : "";
          const label = sem ? semLabel(sem, t) : t("degrees.noSemester");
          return (
            <li key={sem || "-"} data-semester={sem} className="rounded-xl bg-slate-50 p-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 basis-32 text-sm font-medium text-slate-800">{label} <span className="text-xs font-normal text-slate-500">({list.length})</span></span>
                <Select className="!w-auto max-w-[11rem] !py-1.5 text-sm" aria-label={t("degrees.moveSemester", { semester: label })} value={same} onChange={(e) => e.target.value && void move(sem, false, e.target.value)}>{!same && <option value="">{t("degrees.mixed")}</option>}{options}</Select>
                {sem && sem !== groups[0] && same && <button type="button" onClick={() => void move(sem, true, same)} className="min-h-9 rounded-lg px-2 text-xs font-medium text-brand-700 hover:bg-brand-50">{t("degrees.onwards")}</button>}
              </div>
              <details className="mt-1 text-sm"><summary className="cursor-pointer text-xs text-slate-500">{t("degrees.oneByOne")}</summary>
                <ul className="mt-1 space-y-1">{list.map(one)}</ul>
              </details>
            </li>
          );
        })}
        {teaching.length > 0 && <li data-teaching className="rounded-xl bg-slate-50 p-2.5">
          <span className="text-sm font-medium text-slate-800"><AppIcon n="cap" /> {t("roles.teaching")}</span>
          <p className="text-xs text-slate-500">{t("degrees.teachHint")}</p>
          <ul className="mt-1 space-y-1 text-sm">{teaching.map(one)}</ul>
        </li>}
      </ul>
    </section>
  );
}
