import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type Account } from "../db/db";
import { clientFor } from "../moodle/sync";
import { accountLabel } from "../moodle/institutions";
import { calendarFeedUrl, googleSubscribeUrl, outlookSubscribeUrl, webcalUrl } from "../moodle/calendarFeed";
import { syncErrorText } from "./syncErrors";
import { Alert, Button, Card } from "./ui";
import { AppIcon } from "./ui/AppIcons";

/** Subscribe the phone's own calendar to Moodle, so reminders arrive even when Havruta is closed. */
export function LiveCalendar() {
  const { t } = useTranslation();
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.authMode).toArray(), []); // session mode can't make a feed
  if (!accounts?.length) return null;
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="calendar" /> {t("livecal.title")}</h2>
      <p className="text-sm text-slate-600">{t("livecal.intro")}</p>
      {accounts.map((a) => <AccountFeed key={a.id} account={a} multi={accounts.length > 1} />)}
    </Card>
  );
}

function AccountFeed({ account, multi }: { account: Account; multi: boolean }) {
  const { t, i18n } = useTranslation();
  const [feed, setFeed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const inst = accountLabel(account, i18n.language);
  const calName = `Havruta · ${inst}`;

  async function create() {
    setBusy(true); setErr("");
    try {
      const { token } = await (await clientFor(account)).calendarExportToken();
      setFeed(calendarFeedUrl(account.siteUrl, account.userId, token));
    } catch (e) {
      const text = syncErrorText(e, t);
      setErr(/calendar|export|disabled/i.test(String((e as Error).message)) ? t("livecal.disabled") : text);
    } finally { setBusy(false); }
  }

  const btn = "flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium transition hover:border-brand-600 hover:text-brand-700 active:scale-[0.98]";
  return (
    <div className="space-y-3 rounded-2xl bg-slate-50 p-4">
      {multi && <div className="text-sm font-semibold"><AppIcon n="building" /> {inst}</div>}
      {!feed ? (
        <Button onClick={create} disabled={busy}>{busy ? t("common.loading") : <><AppIcon n="calendar" /> {t("livecal.create")}</>}</Button>
      ) : (
        <div className="animate-fade-up space-y-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <a className={btn} href={googleSubscribeUrl(feed)} target="_blank" rel="noopener noreferrer"><span aria-hidden><AppIcon n="calendar" /></span>Google Calendar</a>
            <a className={btn} href={webcalUrl(feed)}><span aria-hidden><AppIcon n="book" /></span>{t("livecal.apple")}</a>
            <a className={btn} href={outlookSubscribeUrl(feed, calName)} target="_blank" rel="noopener noreferrer"><span aria-hidden><AppIcon n="send" /></span>Outlook</a>
          </div>
          <button className="text-sm font-medium text-brand-700 hover:underline" onClick={async () => { await navigator.clipboard.writeText(feed); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
            {copied ? <><AppIcon n="check" /> {t("common.copied")}</> : <><AppIcon n="link" /> {t("livecal.copy")}</>}
          </button>
          <ul className="space-y-1.5 text-xs text-slate-600">
            <li><AppIcon n="bell" /> {t("livecal.alertsGoogle")}</li>
            <li><AppIcon n="bell" /> {t("livecal.alertsApple")}</li>
            <li><AppIcon n="refresh" /> {t("livecal.refresh")}</li>
          </ul>
          <Alert tone="warn"><AppIcon n="lock" /> {t("livecal.privacy")}</Alert>
        </div>
      )}
      {err && <Alert tone="error">{err}</Alert>}
    </div>
  );
}
