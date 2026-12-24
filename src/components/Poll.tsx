import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Post } from "../db/db";
import { castVote, identity } from "../social/nostr";
import { isClosed, MAX_OPTIONS, MIN_OPTIONS, tally, type PollMeta } from "../social/polls";
import { Button, Input } from "./ui";
import { AppIcon } from "./ui/AppIcons";

/** Shows a poll: choose and vote, then the results; you can change or withdraw your vote until it closes. */
export function PollView({ post }: { post: Post }) {
  const { t, i18n } = useTranslation();
  const poll = post.poll!;
  const [me, setMe] = useState("");
  const [pick, setPick] = useState<number[]>([]);
  const [editing, setEditing] = useState(false);
  useEffect(() => { identity().then((i) => setMe(i.pk)).catch(() => {}); }, []);
  const mine = me ? post.pollVotes?.[me]?.c ?? [] : [];
  const closed = isClosed(poll, Date.now() / 1000);
  const showResults = closed || (mine.length > 0 && !editing);
  const { counts, pct, voters } = tally(poll, post.pollVotes ?? {});
  const toggle = (i: number) => setPick(poll.multi ? (pick.includes(i) ? pick.filter((x) => x !== i) : [...pick, i]) : [i]);
  const name = `poll-${post.id}`;

  return (
    <fieldset className="space-y-2 rounded-xl border border-slate-200 p-3" aria-label={t("poll.label")}>
      <legend className="px-1 text-xs font-semibold text-slate-500"><AppIcon n="chart" /> {t("poll.label")}{poll.multi ? ` · ${t("poll.multi")}` : ""}</legend>
      {showResults ? (
        <ul className="space-y-1.5" aria-live="polite">
          {poll.options.map((o, i) => (
            <li key={i} className="relative overflow-hidden rounded-lg bg-slate-100 px-3 py-1.5 text-sm">
              <div className={`absolute inset-y-0 start-0 ${mine.includes(i) ? "bg-brand-100" : "bg-slate-200"} transition-all`} style={{ width: `${pct[i]}%` }} aria-hidden />
              <div className="relative flex justify-between gap-2">
                <span>{mine.includes(i) ? <><AppIcon n="check" />{" "}</> : ""}{o}</span>
                <span className="tabular-nums text-slate-600">{pct[i]}% <span className="text-xs">({counts[i]})</span></span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="space-y-1">
          {poll.options.map((o, i) => (
            <label key={i} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-2 hover:bg-slate-50">
              <input type={poll.multi ? "checkbox" : "radio"} name={name} checked={pick.includes(i)} onChange={() => toggle(i)} />
              <span className="text-sm">{o}</span>
            </label>
          ))}
          <div className="flex gap-2">
            <Button type="button" className="!py-1 text-xs" disabled={!pick.length || !me} onClick={() => { void castVote(post, pick); setEditing(false); }}>{t("poll.vote")}</Button>
            {editing && <Button type="button" variant="ghost" className="!py-1 text-xs" onClick={() => setEditing(false)}>{t("common.cancel")}</Button>}
          </div>
        </div>
      )}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
        <span>{t("poll.voters", { count: voters })}</span>
        {poll.closesAt && <span>{closed ? t("poll.closed") : t("poll.closes", { when: new Date(poll.closesAt * 1000).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" }) })}</span>}
        {!closed && mine.length > 0 && !editing && (
          <>
            <button type="button" className="text-brand-700 underline" onClick={() => { setPick(mine); setEditing(true); }}>{t("poll.change")}</button>
            <button type="button" className="text-slate-500 underline" onClick={() => void castVote(post, [])}>{t("poll.withdraw")}</button>
          </>
        )}
      </p>
    </fieldset>
  );
}

/** Poll fields in the composer. */
export function PollFields({ value, onChange }: { value: PollMeta; onChange: (p: PollMeta) => void }) {
  const { t } = useTranslation();
  const set = (i: number, v: string) => onChange({ ...value, options: value.options.map((o, j) => (j === i ? v : o)) });
  const local = (s: number | null) => (s ? new Date(s * 1000 - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "");
  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-3">
      {value.options.map((o, i) => (
        <div key={i} className="flex gap-2">
          <Input value={o} maxLength={120} onChange={(e) => set(i, e.target.value)} placeholder={t("poll.option", { n: i + 1 })} aria-label={t("poll.option", { n: i + 1 })} />
          {value.options.length > MIN_OPTIONS && <button type="button" className="min-w-10 rounded-lg text-slate-500 hover:bg-slate-200" aria-label={t("poll.removeOption")} onClick={() => onChange({ ...value, options: value.options.filter((_, j) => j !== i) })}><AppIcon n="x" /></button>}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {value.options.length < MAX_OPTIONS && <button type="button" className="text-brand-700 underline" onClick={() => onChange({ ...value, options: [...value.options, ""] })}>+ {t("poll.addOption")}</button>}
        <label className="flex items-center gap-1"><input type="checkbox" checked={value.multi} onChange={(e) => onChange({ ...value, multi: e.target.checked })} /> {t("poll.multi")}</label>
        <label className="flex items-center gap-1">{t("poll.closeAt")}
          <input type="datetime-local" className="rounded border border-slate-300 bg-white px-1 py-0.5" value={local(value.closesAt)} onChange={(e) => onChange({ ...value, closesAt: e.target.value ? Math.round(new Date(e.target.value).getTime() / 1000) : null })} />
        </label>
      </div>
    </div>
  );
}
