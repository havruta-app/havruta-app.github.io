import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, type Course } from "../db/db";
import { createGroup, joinGroup } from "../social/groups";
import { openGroupsKV, subscribeOpenGroups, type OpenGroup } from "../social/openGroups";
import { useModeration } from "./ModerationUI";
import { Button, Input } from "./ui";
import { go } from "./hooks";
import { AppIcon } from "./ui/AppIcons";

/** Study groups of one course: mine, the course's open groups (join with one tap), and a quick "new group". */
export function CourseGroups({ course }: { course: Course }) {
  const { t } = useTranslation();
  const mine = useLiveQuery(() => db.groups.where("courseHash").equals(course.courseHash).filter((g) => !g.pair).toArray(), [course.courseHash]) ?? [];
  const open = useLiveQuery(() => getKV<OpenGroup[]>(openGroupsKV(course.courseHash), []), [course.courseHash]) ?? [];
  const { myLock } = useModeration();
  const [name, setName] = useState("");
  const [isOpen, setIsOpen] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    let stop = () => {};
    let gone = false;
    subscribeOpenGroups(course.courseHash).then((s) => { if (gone) s(); else stop = s; }, () => {});
    return () => { gone = true; stop(); };
  }, [course.courseHash]);

  const mineIds = new Set(mine.map((g) => g.id));
  const others = open.filter((o) => !mineIds.has(o.id));
  const count = mine.length + others.length;

  return (
    <details className="group rounded-2xl border border-slate-200 bg-white shadow-sm" open={count > 0 && count <= 4}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
        <span aria-hidden><AppIcon n="users" /></span>
        <span className="flex-1">{t("courseGroups.title")} <span className="text-sm font-normal text-slate-500">({count})</span></span>
        <span aria-hidden className="text-slate-400 transition-transform group-open:rotate-180"><AppIcon n="chevron" /></span>
      </summary>
      <div className="space-y-3 border-t border-slate-100 p-4">
        {!count && <p className="text-sm text-slate-500">{t("courseGroups.empty")}</p>}
        {mine.length > 0 && (
          <ul className="space-y-1">
            {mine.map((g) => (
              <li key={g.id}>
                <a href={`#/groups/${g.id}`} className="flex min-h-11 items-center gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-slate-50">
                  <span aria-hidden>{g.open ? <AppIcon n="globe" /> : <AppIcon n="lock" />}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{g.name}</span>
                  <span className="text-xs text-slate-500">{g.open ? t("courseGroups.openBadge") : t("courseGroups.privateBadge")}</span>
                  <AppIcon n="next" className="text-slate-400" />
                </a>
              </li>
            ))}
          </ul>
        )}
        {others.length > 0 && (
          <div>
            <h3 className="mb-1 text-xs font-semibold text-slate-500">{t("courseGroups.openTitle")}</h3>
            <ul className="space-y-1">
              {others.map((o) => (
                <li key={`${o.owner}:${o.id}`} className="flex min-h-11 items-center gap-2 rounded-xl px-2 py-1.5 text-sm">
                  <span aria-hidden><AppIcon n="globe" /></span>
                  <span className="min-w-0 flex-1 truncate font-medium">{o.name}</span>
                  <Button variant="subtle" disabled={!!busy || !!myLock} onClick={async () => {
                    setBusy(o.id);
                    try {
                      await joinGroup({ id: o.id, name: o.name, courseHash: course.courseHash, key: o.key, createdAt: Date.now(), owner: o.owner, open: true });
                      go(`groups/${o.id}`);
                    } finally { setBusy(""); }
                  }}>{t("courseGroups.join")}</Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {myLock ? null : creating ? (
          <form className="space-y-2 rounded-xl bg-slate-50 p-3" onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) return;
            setBusy("new");
            try { const g = await createGroup(name.trim(), course.courseHash, isOpen); go(`groups/${g.id}`); } finally { setBusy(""); }
          }}>
            <Input required autoFocus aria-label={t("groups.name")} placeholder={t("groups.name")} value={name} onChange={(e) => setName(e.target.value)} />
            <OpenChoice value={isOpen} onChange={setIsOpen} />
            <div className="flex gap-2">
              <Button type="submit" disabled={!!busy}>{t("groups.create")}</Button>
              <Button type="button" variant="ghost" onClick={() => setCreating(false)}>{t("common.cancel")}</Button>
            </div>
          </form>
        ) : (
          <Button variant="subtle" onClick={() => setCreating(true)}><AppIcon n="plus" /> {t("courseGroups.new")}</Button>
        )}
      </div>
    </details>
  );
}

/** Open to the course, or private (invite link only). */
export function OpenChoice({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const { t } = useTranslation();
  const opt = (v: boolean, icon: string, title: string, sub: string) => (
    <label className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-sm ${value === v ? "border-brand-400 bg-brand-50" : "border-slate-200 bg-white"}`}>
      <input type="radio" className="mt-1" checked={value === v} onChange={() => onChange(v)} />
      <span><span className="font-medium"><AppIcon n={icon} /> {title}</span><span className="block text-xs text-slate-500">{sub}</span></span>
    </label>
  );
  return (
    <fieldset className="grid gap-2">
      <legend className="sr-only">{t("courseGroups.who")}</legend>
      {opt(true, "globe", t("courseGroups.openOpt"), t("courseGroups.openSub"))}
      {opt(false, "lock", t("courseGroups.privateOpt"), t("courseGroups.privateSub"))}
    </fieldset>
  );
}
