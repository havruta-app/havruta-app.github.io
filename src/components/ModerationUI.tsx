import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { vault } from "../crypto/vault";
import { getKV, setKV } from "../db/db";
import { ADMIN_PUBKEY } from "../config/owner";
import { enforcement, isActive, moderationList, onModeration, type BlockedPubkey } from "../social/moderationStore";
import type { ReportCategory, ReportTarget } from "../social/reports";
import { Alert, Button, Select, Textarea, formatDate } from "./ui";
import { useUnlocked } from "./hooks";
import { AppIcon } from "./ui/AppIcons";

/** The owner's list, the rules it implies, and whether this device's Nostr key is locked. */
export function useModeration() {
  const [list, setList] = useState(moderationList);
  const unlocked = useUnlocked();
  const [myPk, setMyPk] = useState<string | null>(null);
  useEffect(() => onModeration(() => setList(moderationList())), []);
  useEffect(() => {
    if (!unlocked) { setMyPk(null); return; }
    // Only when the owner has a list with locks: the key check needs the crypto library, loaded on demand.
    if (!ADMIN_PUBKEY || !list.blockedPubkeys.some((b) => b.action === "app_lock")) { setMyPk(null); return; }
    void Promise.all([vault.get("nostr:sk"), import("nostr-tools")]).then(([hex, n]) => setMyPk(hex && /^[0-9a-f]{64}$/i.test(hex) ? n.getPublicKey(Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16)))) : null)).catch(() => setMyPk(null));
  }, [unlocked, list]);
  const enf = useMemo(() => enforcement(list), [list]);
  const myLock: BlockedPubkey | null = myPk ? enf.locked.get(myPk) ?? null : null;
  return { list, enf, myPk, myLock };
}

/** Owner's announcement, dismissable; the dismissal is remembered on this device. */
export function AnnouncementBanner() {
  const { t, i18n } = useTranslation();
  const { list } = useModeration();
  const a = list.announcement;
  const [dismissed, setDismissed] = useState<string[]>(() => { try { const v: unknown = JSON.parse(localStorage.getItem("havruta.dismissedAnnouncementIds") ?? "[]"); return Array.isArray(v) ? v as string[] : []; } catch { return []; } });
  if (!a || dismissed.includes(a.id) || !isActive({ expiresAt: a.expiresAt ?? null })) return null;
  const he = i18n.language === "he";
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-4">
      <Alert tone={a.level === "warning" ? "warn" : "info"}>
        <div className="flex items-start gap-2">
          <div className="flex-1"><b>{he ? a.titleHe : a.titleEn}</b> {he ? a.bodyHe : a.bodyEn}</div>
          <button type="button" aria-label={t("common.close")} className="rounded px-1.5 hover:bg-black/5" onClick={() => {
            const next = [...dismissed, a.id].slice(-20);
            localStorage.setItem("havruta.dismissedAnnouncementIds", JSON.stringify(next));
            setDismissed(next);
          }}><AppIcon n="x" /></button>
        </div>
      </Alert>
    </div>
  );
}

/** Shown when this device's key is suspended: posting is off, personal data stays fully available. */
export function LockNotice() {
  const { t, i18n } = useTranslation();
  const { myLock } = useModeration();
  if (!myLock) return null;
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pt-4">
      <Alert tone="error">
        <p className="font-semibold"><AppIcon n="ban" /> {t("mod.lockedTitle")}</p>
        <p>{t("mod.lockedBody", { reason: t(`mod.reason.${myLock.reasonCode}`) })}
          {myLock.expiresAt ? ` ${t("mod.lockedUntil", { date: formatDate(myLock.expiresAt, i18n.language) })}` : ""}</p>
        <p className="mt-1 text-xs">{t("mod.lockedData")} <a href="#/settings" onClick={() => sessionStorage.setItem("havruta.scrollTo", "set-localbackup")} className="underline">{t("mod.lockedExport")}</a></p>
      </Alert>
    </div>
  );
}

const CATEGORIES: ReportCategory[] = ["spam", "harassment", "impersonation", "copyright", "other"];

/** "Report to the owner" on a post, reply or group message. Encrypted to the owner; anonymous by default. */
export const canReport = !!ADMIN_PUBKEY;
/** `now`: opened from a menu, straight to the form. */
export function ReportButton({ targetType, targetPubkey, eventId, courseHash, excerpt, inGroup, className = "", now, onClosed }: {
  now?: boolean; onClosed?: () => void;
  targetType: ReportTarget; targetPubkey: string; eventId?: string; courseHash?: string; excerpt?: string; inGroup?: boolean; className?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpenState] = useState(!!now);
  const setOpen = (v: boolean) => { setOpenState(v); if (!v) onClosed?.(); };
  const [category, setCategory] = useState<ReportCategory>("spam");
  const [details, setDetails] = useState("");
  const [quote, setQuote] = useState(!inGroup);
  const [named, setNamed] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  if (!ADMIN_PUBKEY) return null;
  if (!open && now) return null;
  if (!open) return <Button variant="ghost" className={`!px-2 !py-1 text-xs ${className}`} onClick={() => { setOpen(true); setMsg(null); }}><AppIcon n="flag" /> {t("mod.report")}</Button>;
  return (
    <div className="mt-2 w-full space-y-2 rounded-lg border border-red-200 bg-red-50/50 p-3 text-xs">
      <p className="font-semibold"><AppIcon n="flag" /> {t("mod.reportTitle")}</p>
      <p className="text-slate-600">{t("mod.reportPrivacy")}</p>
      <Select value={category} onChange={(e) => setCategory(e.target.value as ReportCategory)} aria-label={t("mod.category")}>
        {CATEGORIES.map((c) => <option key={c} value={c}>{t(`mod.reason.${c}`)}</option>)}
      </Select>
      <Textarea rows={2} maxLength={500} placeholder={t("mod.details")} value={details} onChange={(e) => setDetails(e.target.value)} />
      {excerpt && (
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={quote} onChange={(e) => setQuote(e.target.checked)} />
          <span>{t("mod.includeExcerpt")}{inGroup && <span className="block font-medium text-amber-800"><AppIcon n="alert" /> {t("mod.groupWarn")}</span>}</span>
        </label>
      )}
      <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5" checked={named} onChange={(e) => setNamed(e.target.checked)} />{t("mod.named")}</label>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <div className="flex gap-1">
        <Button className="!px-2 !py-1 text-xs" onClick={async () => {
          const [{ identity }, { sendReport }] = await Promise.all([import("../social/nostr"), import("../social/reports")]);
          const own = named ? await identity() : null;
          const r = await sendReport({ targetType, targetPubkey, eventId, courseHash, category, details, excerpt: quote ? excerpt : undefined, includeReporterPubkey: named, reporterPubkey: own?.pk }, own?.sk);
          if (r === "sent") { setMsg({ tone: "success", text: t("mod.sent") }); setTimeout(() => setOpen(false), 1500); }
          else setMsg({ tone: "info", text: t(r === "cooldown" ? "mod.cooldown" : "mod.disabled") });
        }}>{t("mod.send")}</Button>
        <Button variant="ghost" className="!px-2 !py-1 text-xs" onClick={() => setOpen(false)}>{t("extend.cancel")}</Button>
      </div>
    </div>
  );
}

/** Settings line: which list is active, for transparency. */
export function ModerationStatus() {
  const { t } = useTranslation();
  const { list, enf } = useModeration();
  const [showHidden, setShowHidden] = useState(false);
  useEffect(() => { void getKV<boolean>("moderation.showHidden", false).then(setShowHidden); }, []);
  if (!ADMIN_PUBKEY) return null;
  return (
    <div className="space-y-1 text-sm">
      <p><AppIcon n="shield" /> {list.seq ? t("mod.statusOn", { seq: list.seq, authors: enf.hiddenAuthors.size, posts: enf.hiddenEvents.size }) : t("mod.statusNone")}</p>
      <p className="text-xs text-slate-500">{t("mod.statusHint")}</p>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={showHidden} onChange={async (e) => { setShowHidden(e.target.checked); await setKV("moderation.showHidden", e.target.checked); }} />{t("mod.showHidden")}</label>
    </div>
  );
}
