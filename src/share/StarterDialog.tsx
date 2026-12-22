/** Choose what goes into a course starter pack, then share it. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, getKV, setKV, type Course } from "../db/db";
import { institutionById } from "../moodle/institutions";
import { Modal } from "../components/Modal";
import { Alert, Button, Input, Textarea } from "../components/ui";
import { go } from "../components/hooks";
import ShareDialog from "./ShareDialog";
import StarterCard, { LinkList } from "./StarterCard";
import { packUrl, validateShared, type PackLink, type SharedStarter } from "./payload";
import { addLinks, buildStarter, linksKey } from "./starter";
import { AppIcon } from "../components/ui/AppIcons";

type Part = "weights" | "quotas" | "exams" | "topics" | "links";
export default function StarterDialog({ course, onClose }: { course: Course; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [base, setBase] = useState<SharedStarter | null>(null);
  const [off, setOff] = useState<Part[]>([]);
  const [topics, setTopics] = useState("");
  const [name, setName] = useState(""), [url, setUrl] = useState(""), [bad, setBad] = useState(false);
  const [item, setItem] = useState<SharedStarter | null>(null);
  const links = useLiveQuery(() => getKV<PackLink[]>(linksKey(course.id), []), [course.id]) ?? [];
  useEffect(() => {
    void (async () => {
      const acc = await db.accounts.get(course.accountId), inst = acc && institutionById(acc.institutionId);
      const p = await buildStarter(course, inst ? inst.name[i18n.language === "he" ? "he" : "en"] : undefined);
      setBase(p); setTopics(p.topics.join("\n"));
    })();
  }, [course.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!base) return null;
  const has = (p: Part) => !off.includes(p);
  const raw = { ...base, weights: has("weights") ? base.weights : [], magen: has("weights") && base.magen, minExam: has("weights") ? base.minExam : undefined, quotas: has("quotas") ? base.quotas : [], exams: has("exams") ? base.exams : [], topics: has("topics") ? topics.split("\n") : [], links: has("links") ? links : [] };
  const pack = validateShared(raw) as SharedStarter | null;
  if (item) return <ShareDialog item={item} onClose={onClose} />;
  const box = (p: Part, label: string, n: number | boolean) => <label key={p} className={`flex min-h-9 items-center gap-2 text-sm ${n ? "" : "text-slate-400"}`}><input type="checkbox" className="h-4 w-4" disabled={!n} checked={!!n && has(p)} onChange={() => setOff((o) => (o.includes(p) ? o.filter((x) => x !== p) : [...o, p]))} />{label}{typeof n === "number" && n > 0 && <span className="text-xs text-slate-500">({n})</span>}</label>;
  return (
    <Modal wide title={<><AppIcon n="box" /> {t("starter.title")}</>} onClose={onClose}>
      <p className="text-sm text-slate-600">{t("starter.intro")}</p>
      <p className="text-xs text-slate-500"><AppIcon n="lock" /> {t("starter.privacy")}</p>
      <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
        {box("weights", t("scan.weights"), base.weights.length || base.magen || base.minExam !== undefined)}
        {box("quotas", t("starter.rules"), base.quotas.length)}
        {box("exams", t("starter.exams"), base.exams.length)}
        {box("topics", t("starter.topicsShort"), true)}
        {box("links", t("starter.links"), links.length)}
      </div>
      {!base.weights.length && <Alert tone="info">{t("starter.noWeights")} <button type="button" className="font-semibold underline" onClick={() => { onClose(); go(`course/${encodeURIComponent(course.id)}?tab=notes&view=syllabus&scan=1`); }}>{t("scan.open")}</button></Alert>}
      {has("topics") && <label className="block text-sm">{t("starter.topicsEdit")}<Textarea rows={4} dir="auto" value={topics} onChange={(e) => setTopics(e.target.value)} className="mt-1" /></label>}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold"><AppIcon n="link" /> {t("starter.links")}</h3>
        <LinkList links={links} onRemove={(u) => void setKV(linksKey(course.id), links.filter((l) => l.url !== u))} />
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); const u = packUrl(url.trim()); setBad(!u); if (u) { void addLinks(course.id, [{ title: name.trim(), url: u }]); setName(""); setUrl(""); } }}>
          <Input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder={t("starter.linkName")} aria-label={t("starter.linkName")} className="!w-40 flex-1" />
          <Input value={url} dir="ltr" inputMode="url" onChange={(e) => { setUrl(e.target.value); setBad(false); }} placeholder="https://" aria-label={t("starter.linkUrl")} className="!w-40 flex-1" />
          <Button type="submit" variant="subtle" disabled={!url.trim()}><AppIcon n="plus" /> {t("starter.addLink")}</Button>
        </form>
        {bad && <p role="alert" className="text-xs text-red-700">{t("starter.badLink")}</p>}
      </div>
      {pack ? <details><summary className="cursor-pointer text-sm font-medium text-brand-700">{t("starter.preview")}</summary><div className="mt-2"><StarterCard item={pack} /></div></details> : <Alert tone="warn">{t("starter.empty")}</Alert>}
      <Button disabled={!pack} onClick={() => setItem(pack)}><AppIcon n="upload" /> {t("starter.share")}</Button>
    </Modal>
  );
}
