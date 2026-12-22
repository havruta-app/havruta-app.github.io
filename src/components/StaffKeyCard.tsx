import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV } from "../db/db";
import { Alert, Button, errMsg } from "./ui";
import { refreshStaffRoster } from "../moodle/sync";
import { AppIcon } from "./ui/AppIcons";

/**
 * For teaching staff: the personal line to paste once into their Moodle profile, so that students'
 * Havruta can tell their posts from someone who only copied their name.
 */
export function StaffKeyCard({ courseId, courseHash, moodleUserId, siteUrl }: { courseId: string; courseHash: string; moodleUserId: number; siteUrl: string }) {
  const { t } = useTranslation();
  const keys = useLiveQuery(() => getKV<Record<string, string>>(`roster.keys.${courseHash}`, {}), [courseHash]) ?? {};
  const [mine, setMine] = useState<{ pk: string; line: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "warn" | "error"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = async () => {
    if (mine) return mine;
    const [{ identity }, { makeStaffLine }] = await Promise.all([import("../social/nostr"), import("../social/staffKey")]);
    const { sk, pk } = await identity();
    const v = { pk, line: await makeStaffLine(sk, pk, courseHash, moodleUserId) };
    setMine(v);
    return v;
  };
  const myPk = useLiveQuery(async () => (await import("../social/nostr")).identity().then((i) => i.pk).catch(() => ""), []) ?? "";
  const verified = !!myPk && !!keys[myPk];

  const show = async () => { setOpen(true); try { await load(); } catch (e) { setMsg({ tone: "error", text: errMsg(e) }); } };
  const copy = async () => { const v = await load(); await navigator.clipboard.writeText(v.line); setCopied(true); setTimeout(() => setCopied(false), 2000); };
  const check = async () => {
    setBusy(true); setMsg(null);
    try {
      const v = await load();
      await refreshStaffRoster(courseId);
      const k = await getKV<Record<string, string>>(`roster.keys.${courseHash}`, {});
      setMsg(k[v.pk] ? { tone: "success", text: t("staffKey.ok") } : { tone: "warn", text: t("staffKey.notFound") });
    } catch (e) { setMsg({ tone: "error", text: errMsg(e) }); } finally { setBusy(false); }
  };

  return (
    <section className="rounded-2xl border border-violet-200 bg-violet-50/60 p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-violet-900"><AppIcon n="cap" /> {t("staffKey.title")}</h3>
        {verified
          ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800"><AppIcon n="check" /> {t("staffKey.active")}</span>
          : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">{t("staffKey.inactive")}</span>}
        {!open && <Button variant="ghost" className="ms-auto !px-2 !py-1 text-xs" onClick={show}>{verified ? t("staffKey.showAgain") : t("staffKey.setup")}</Button>}
      </div>
      <p className="mt-1 text-slate-700">{t("staffKey.why")}</p>
      {open && (
        <div className="mt-3 space-y-3">
          <ol className="list-decimal space-y-1 ps-5 text-slate-700">
            <li>{t("staffKey.step1")}</li>
            <li>{t("staffKey.step2")} <a className="text-brand-700 underline" href={`${siteUrl.replace(/\/+$/, "")}/user/edit.php`} target="_blank" rel="noopener noreferrer">{t("staffKey.openProfile")}</a></li>
            <li>{t("staffKey.step3")}</li>
          </ol>
          <div className="flex items-stretch gap-2">
            <code dir="ltr" className="min-w-0 flex-1 break-all rounded-lg bg-white p-2 font-mono text-[11px] text-slate-800 ring-1 ring-slate-200">{mine?.line ?? "…"}</code>
            <Button variant="subtle" onClick={copy} disabled={!mine}>{copied ? t("staffKey.copied") : t("staffKey.copy")}</Button>
          </div>
          <p className="text-xs text-slate-500">{t("staffKey.safe")}</p>
          <Button onClick={check} disabled={busy || !mine}>{busy ? t("staffKey.checking") : t("staffKey.check")}</Button>
        </div>
      )}
      {msg && <div className="mt-3"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
    </section>
  );
}
