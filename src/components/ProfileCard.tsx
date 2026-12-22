/** Settings → profile: who you are in Havruta. */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { getKV, setKV } from "../db/db";
import { getProfile, PROFILE_ICONS, setProfile, squarePhoto, STATUS_MAX } from "../profile";
import { toast } from "./fx";
import { TONES } from "./ui/palette";
import { AppIcon } from "./ui/AppIcons";
import { Button, Field, Input } from "./ui";
import { ProfileAvatar } from "./ProfileAvatar";

const IDEAS = 12;

export function ProfileCard() {
  const { t } = useTranslation();
  const p = useLiveQuery(getProfile, []), saved = useLiveQuery(() => getKV<string>("settings.displayName", ""), []);
  const [name, setName] = useState(""), [nick, setNick] = useState(""), [status, setStatus] = useState("");
  const loaded = useRef(false), file = useRef<HTMLInputElement>(null), idea = useRef(Math.floor(Math.random() * IDEAS));
  useEffect(() => { if (p && saved !== undefined && !loaded.current) { loaded.current = true; setName(saved); setNick(p.nick ?? ""); setStatus(p.status ?? ""); } }, [p, saved]);
  if (!p) return null;
  const upload = async (f?: File) => { if (!f) return; try { await setProfile({ photo: await squarePhoto(f) }); } catch { toast(t("profile.photoFail"), 4500); } };
  const surprise = () => { idea.current = (idea.current + 1) % IDEAS; const s = t(`profile.ideas.${idea.current + 1}`); setStatus(s); void setProfile({ status: s }); };
  const small = "inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-brand-700 hover:bg-brand-50";
  return (
    <div data-profile className="space-y-4">
      <div className="flex items-center gap-4 rounded-2xl bg-slate-50 p-4">
        <button type="button" onClick={() => file.current?.click()} aria-label={t("profile.photoAdd")} title={t("profile.photoAdd")} className="relative shrink-0 rounded-full">
          <ProfileAvatar card={p} name={nick || name} size={72} />
          <span aria-hidden className="absolute -bottom-0.5 -end-0.5 grid h-7 w-7 place-items-center rounded-full border border-slate-200 bg-white text-sm text-slate-700 shadow-sm"><AppIcon n="pencil" /></span>
        </button>
        <div className="min-w-0 flex-1">
          <div className="break-words text-lg font-bold text-slate-900">{nick || name || t("profile.noName")}</div>
          <div className="break-words text-sm text-slate-600">{status || t("profile.noStatus")}</div>
        </div>
        <input ref={file} type="file" accept="image/*" data-profile-photo className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void upload(f); }} />
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" className={small} onClick={() => file.current?.click()}><AppIcon n="image" /> {t(p.photo ? "profile.photoChange" : "profile.photoAdd")}</button>
          {p.photo && <button type="button" className={small} onClick={() => void setProfile({ photo: undefined })}><AppIcon n="trash" /> {t("profile.photoRemove")}</button>}
        </div>
        {!p.photo && <>
          <div role="radiogroup" aria-label={t("profile.icon")} className="flex flex-wrap gap-1">
            {["", ...PROFILE_ICONS].map((x) => <button key={x} type="button" role="radio" aria-checked={(p.icon ?? "") === x} aria-label={t(`profile.icons.${x || "letters"}`)} title={t(`profile.icons.${x || "letters"}`)} onClick={() => void setProfile({ icon: x || undefined })}
              className={`grid h-11 w-11 place-items-center rounded-full ${(p.icon ?? "") === x ? "ring-2 ring-slate-800" : "hover:bg-slate-100"}`}><ProfileAvatar card={{ icon: x || undefined, tone: p.tone }} name={nick || name} size={36} /></button>)}
          </div>
          <div role="radiogroup" aria-label={t("profile.color")} className="flex flex-wrap gap-1">
            {TONES.map((x) => <button key={x} type="button" role="radio" aria-checked={(p.tone ?? "amber") === x} aria-label={t(`color.names.${x}`)} title={t(`color.names.${x}`)} onClick={() => void setProfile({ tone: x })}
              className={`grid h-9 w-9 place-items-center rounded-full ${(p.tone ?? "amber") === x ? "ring-2 ring-slate-800" : ""}`}><ProfileAvatar blank card={{ tone: x }} name="" size={28} /></button>)}
          </div>
        </>}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t("settings.displayName")} hint={t("profile.nameHint")}><Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onBlur={() => void setKV("settings.displayName", name.trim())} /></Field>
        <Field label={t("profile.nick")} hint={t("profile.nickHint")}><Input value={nick} maxLength={30} placeholder={t("profile.nickPh")} onChange={(e) => setNick(e.target.value)} onBlur={() => void setProfile({ nick: nick.trim() })} /></Field>
      </div>
      <Field label={t("profile.status")}><Input value={status} maxLength={STATUS_MAX} placeholder={t("profile.ideas.1")} onChange={(e) => setStatus(e.target.value)} onBlur={() => void setProfile({ status: status.trim() })} /></Field>
      <Button type="button" variant="subtle" data-profile-idea onClick={surprise}><AppIcon n="sparkles" /> {t("profile.surprise")}</Button>
      <div>
        <label className="flex min-h-9 items-center gap-2 text-sm font-medium text-slate-700"><input type="checkbox" className="h-4 w-4" checked={!!p.share} onChange={(e) => void setProfile({ share: e.target.checked })} />{t("profile.share")}</label>
        <p className="text-xs text-slate-500">{t("profile.shareHint")}</p>
      </div>
    </div>
  );
}
