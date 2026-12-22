/** Builds one Moodle announcement out of answered questions in the course feed. Names are removed. */
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Post } from "../db/db";
import { collectQA, digest } from "../staff/clarify";
import { Modal } from "./Modal";
import { toast } from "./fx";
import { Alert, Button, Select, Textarea } from "./ui";
import { AppIcon, StaffSeal } from "./ui/AppIcons";

export default function Clarify({ posts, isVerified, names, onClose }: { posts: Post[]; isVerified: (p: Post) => boolean; names: string[]; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const [days, setDays] = useState(7);
  const [topic, setTopic] = useState("");
  const [lang, setLang] = useState<"he" | "en">(i18n.language.startsWith("en") ? "en" : "he");
  const [picks, setPicks] = useState<Record<string, boolean>>({});
  const [edited, setEdited] = useState<string | null>(null);
  const all = useMemo(() => collectQA(posts, isVerified, days), [posts, days]); // eslint-disable-line react-hooks/exhaustive-deps
  const topics = [...new Set(all.map((x) => x.topic).filter(Boolean))];
  const shown = topic ? all.filter((x) => x.topic === topic) : all;
  // Answers the staff confirmed are in; others only when picked.
  const chosen = shown.filter((x) => picks[x.id] ?? x.verified);
  const out = useMemo(() => digest(chosen, names, lang), [JSON.stringify(chosen), names, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = () => setEdited(null);
  async function copy() {
    const text = edited ?? out.text;
    try {
      // Moodle's editor takes the formatted version; anything else gets plain text.
      if (edited === null && typeof ClipboardItem !== "undefined") await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([out.html], { type: "text/html" }) })]);
      else await navigator.clipboard.writeText(text);
      toast(t("clarify.copied"));
    } catch { toast(t("factor.copyFailed")); }
  }
  return (
    <Modal title={<><AppIcon n="megaphone" /> {t("clarify.title")}</>} onClose={onClose} wide>
      <p className="text-sm text-slate-600">{t("clarify.intro")}</p>
      <div className="flex flex-wrap gap-2">
        <Select value={days} onChange={(e) => { setDays(Number(e.target.value)); fresh(); }} aria-label={t("clarify.period")} className="!w-auto">{[7, 14, 60].map((d) => <option key={d} value={d}>{t("clarify.days", { count: d })}</option>)}</Select>
        {topics.length > 0 && <Select value={topic} onChange={(e) => { setTopic(e.target.value); fresh(); }} aria-label={t("clarify.topic")} className="!w-auto max-w-full"><option value="">{t("clarify.allTopics")}</option>{topics.map((x) => <option key={x}>{x}</option>)}</Select>}
        <Select value={lang} onChange={(e) => { setLang(e.target.value as "he" | "en"); fresh(); }} aria-label={t("clarify.lang")} className="!w-auto"><option value="he" lang="he">עברית</option><option value="en" lang="en">English</option></Select>
      </div>
      {!shown.length ? <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">{t("clarify.none")}</p> : <>
        <ul className="max-h-48 space-y-1 overflow-y-auto">{shown.map((x) => (
          <li key={x.id}><label className="flex min-h-9 items-start gap-2 rounded-lg px-1 py-1.5 text-sm hover:bg-slate-50"><input type="checkbox" className="mt-1" checked={picks[x.id] ?? x.verified} onChange={(e) => { setPicks({ ...picks, [x.id]: e.target.checked }); fresh(); }} />
            <span className="min-w-0 break-words" dir="auto">{x.q.split("\n")[0].slice(0, 160)} {x.verified ? <span className="text-xs text-emerald-700"><StaffSeal label={t("staffKey.verifiedHint")} /></span> : <span className="text-xs text-amber-800">{t("clarify.unverified")}</span>}</span></label></li>))}</ul>
        {chosen.length > 0 && <><Textarea rows={10} dir="auto" value={edited ?? out.text} onChange={(e) => setEdited(e.target.value)} aria-label={t("clarify.text")} />
          <Alert tone="info">{t("clarify.check")}</Alert>
          <div className="flex flex-wrap gap-2"><Button onClick={() => void copy()}><AppIcon n="copy" /> {t("clarify.copy")}</Button><Button variant="subtle" onClick={() => void navigator.clipboard.writeText(out.subject).then(() => toast(t("clarify.copied")), () => {})}>{t("clarify.copySubject")}</Button></div></>}
      </>}
    </Modal>
  );
}
