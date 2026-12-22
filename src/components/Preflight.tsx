/** One tap before the semester opens: what in the course looks wrong, with a link to fix each thing in Moodle. Read-only. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { db, type Account, type Course } from "../db/db";
import { isDemo } from "../demo/mode";
import { clientFor } from "../moodle/sync";
import { audit, type AuditInput, type AuditItem, type Finding, type Severity } from "../moodle/preflightAudit";
import { safeHref } from "../lib/safe";
import { Alert, Button, Card, errMsg } from "./ui";
import { AppIcon } from "./ui/AppIcons";

const LOOK: Record<Severity, [string, string]> = { critical: ["xCircle", "bg-red-50"], warning: ["alert", "bg-amber-50"], info: ["info", "bg-slate-50"] };

async function gather(course: Course, account: Account, partial: () => void): Promise<AuditInput> {
  const now = Math.floor(Date.now() / 1000);
  if (isDemo()) {
    const [sections, works] = await Promise.all([db.sections.where("courseId").equals(course.id).toArray(), db.assignments.where("courseId").equals(course.id).toArray()]);
    return { site: account.siteUrl, courseId: course.moodleId, now, sections: sections.map((s) => ({ id: s.id, name: s.name, summary: s.summary, modules: s.modules })),
      assignments: [...works.map((a) => ({ name: a.name, cmid: a.cmid, duedate: a.duedate })), { name: works[0]?.name.replace(/\d+/, "1") ?? "HW 1", cmid: 599, duedate: now - 330 * 86_400 }],
      items: [0.3, 0.6].map((weight, i): AuditItem => ({ id: i, name: works[i]?.name ?? "—", type: "mod", category: 1, weight, graded: true })) };
  }
  const c = await clientFor(account);
  const [contents, works, grades, mine] = await Promise.all([
    c.contents(course.moodleId),
    c.assignments([course.moodleId]).catch(() => (partial(), null)),
    c.gradeItems(course.moodleId, 0).catch(() => (partial(), null)),
    c.courses(account.userId).catch(() => null),
  ]);
  // The student with the most weighted items shows the fullest gradebook.
  const best = (grades?.usergrades ?? []).map((u) => u.gradeitems ?? []).sort((a, b) => b.filter((x) => x.weightraw !== undefined).length - a.filter((x) => x.weightraw !== undefined).length)[0] ?? [];
  return {
    site: account.siteUrl, courseId: course.moodleId, now, start: mine?.find((x) => x.id === course.moodleId)?.startdate || undefined,
    sections: contents.map((s) => ({ id: s.id, name: s.name, summary: s.summary, hidden: s.visible === 0,
      modules: s.modules.map((m) => ({ id: m.id, name: m.name, modname: m.modname, url: m.url, description: m.description, hidden: m.visible === 0, files: m.contents?.map((f) => ({ filename: f.filename, fileurl: f.fileurl })), dates: m.dates?.map((d) => d.timestamp) })) })),
    assignments: (works?.courses ?? []).flatMap((x) => x.assignments).filter((a) => !contents.some((s) => s.visible === 0 ? s.modules.some((m) => m.id === a.cmid) : s.modules.some((m) => m.id === a.cmid && m.visible === 0))).map((a) => ({ name: a.name, cmid: a.cmid, duedate: a.duedate })),
    items: best.map((g) => ({ id: g.id, name: g.itemname || `#${g.id}`, type: g.itemtype, category: g.categoryid, weight: g.weightraw, hidden: g.gradeishidden, graded: (grades?.usergrades ?? []).some((u) => u.gradeitems?.some((x) => x.id === g.id && typeof x.graderaw === "number")) })),
  };
}

export default function Preflight({ course, account }: { course: Course; account?: Account }) {
  const { t } = useTranslation();
  const [list, setList] = useState<Finding[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [partial, setPartial] = useState(false);
  const [err, setErr] = useState("");
  async function run() {
    if (!account) return;
    setBusy(true); setErr(""); setPartial(false);
    try { setList(audit(await gather(course, account, () => setPartial(true)))); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  const n = (s: Severity) => (list ?? []).filter((f) => f.severity === s).length;
  return (
    <Card className="space-y-3">
      <h3 className="font-bold text-slate-900"><AppIcon n="send" /> {t("preflight.title")}</h3>
      <p className="text-sm text-slate-600">{t("preflight.intro")}</p>
      <Button onClick={() => void run()} disabled={busy || !account}>{busy ? t("common.loading") : list ? <><AppIcon n="refresh" /> {t("preflight.again")}</> : <><AppIcon n="play" /> {t("preflight.run")}</>}</Button>
      {err && <Alert tone="error">{err}</Alert>}
      {partial && <Alert tone="warn">{t("preflight.partial")}</Alert>}
      {list && (!list.length ? <Alert tone="success"><AppIcon n="checkCircle" /> {t("preflight.clean")}</Alert> : <>
        <p className="flex flex-wrap gap-2 text-xs" aria-live="polite">{(["critical", "warning", "info"] as const).filter((s) => n(s)).map((s) => <span key={s} className={`rounded-full px-2.5 py-1 text-slate-800 ${LOOK[s][1]}`}><AppIcon n={LOOK[s][0]} /> {t(`preflight.sev.${s}`)}: {n(s)}</span>)}</p>
        <ul className="space-y-2">{list.map((f, i) => (
          <li key={i} className={`rounded-xl p-3 ${LOOK[f.severity][1]}`}>
            <p className="text-sm font-semibold text-slate-900"><span aria-hidden><AppIcon n={LOOK[f.severity][0]} /></span> {t(`preflight.check.${f.check}`, { detail: f.detail ?? "" })}</p>
            <p className="break-words text-sm text-slate-700" dir="auto">{f.name}{f.section && f.section !== f.name && <span className="text-slate-500"> · {f.section}</span>}</p>
            {f.url && safeHref(f.url, { allowHttp: true }) && <a href={safeHref(f.url, { allowHttp: true })} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center text-xs text-brand-700 hover:underline">{t("preflight.fix")} <AppIcon n="external" /></a>}
          </li>))}</ul></>)}
      <p className="text-xs text-slate-500">{t("preflight.note")}</p>
    </Card>
  );
}
