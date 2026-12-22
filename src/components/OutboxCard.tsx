import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type OutboxItem } from "../db/db";
import { describeItem, outboxState } from "../sync/backoff";
import { dropItem, retryNow } from "../sync/outbox";
import { Button, Card } from "./ui";
import { AppIcon } from "./ui/AppIcons";

/** What is waiting to be sent, with retry, copy and delete. */
export function OutboxCard() {
  const { t, i18n } = useTranslation();
  const items = useLiveQuery(() => db.outbox.orderBy("createdAt").toArray(), []) ?? [];
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState<number | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);

  async function copy(item: OutboxItem) {
    const ev = item.payload as { id?: string };
    // Prefer the readable text of a post kept on this device; group events themselves are encrypted.
    const post = ev.id ? await db.posts.get(ev.id) : undefined;
    const text = post ? [post.title, post.body].filter(Boolean).join("\n\n") : JSON.stringify(item.payload, null, 2);
    await navigator.clipboard.writeText(text);
    setCopied(item.id!); setTimeout(() => setCopied(null), 1500);
  }

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="upload" /> {t("outbox.title")}</h2>
      <p className="text-xs text-slate-500">{t("outbox.intro")}</p>
      {!items.length ? <p className="text-sm text-emerald-700"><AppIcon n="check" /> {t("outbox.empty")}</p> : (
        <ul className="divide-y divide-slate-100" aria-live="polite">
          {items.map((it) => {
            const st = outboxState(it, now);
            const secs = Math.max(0, Math.ceil(((it.nextAt ?? 0) - now) / 1000));
            return (
              <li key={it.id} className="space-y-1 py-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{t(`outbox.kind.${describeItem(it)}`, { defaultValue: describeItem(it) })}</span>
                  <span className={`rounded-full px-2 text-xs ${st === "failed" ? "bg-red-100 text-red-800" : st === "retrying" ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"}`}>
                    {st === "retrying" ? t("outbox.retryIn", { s: secs }) : t(`outbox.state.${st}`)}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  {new Date(it.createdAt).toLocaleString(i18n.language, { dateStyle: "short", timeStyle: "short" })}
                  {it.attempts > 0 && ` · ${t("outbox.attempts", { count: it.attempts })}`}
                </p>
                {it.lastError && <p className="break-words text-xs text-red-700" dir="auto">{it.lastError}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button variant="subtle" className="!py-1 text-xs" disabled={busy === it.id || !navigator.onLine} onClick={async () => { setBusy(it.id!); try { await retryNow(it.id!); } finally { setBusy(null); } }}>
                    {busy === it.id ? "…" : <><AppIcon n="refresh" /> {t("outbox.retry")}</>}
                  </Button>
                  <Button variant="subtle" className="!py-1 text-xs" onClick={() => copy(it)}>{copied === it.id ? <><AppIcon n="check" /> {t("common.copied")}</> : <><AppIcon n="copy" /> {t("outbox.copy")}</>}</Button>
                  <Button variant="ghost" className="!py-1 text-xs text-red-700" onClick={() => { if (confirm(t("outbox.deleteConfirm"))) void dropItem(it.id!); }}><AppIcon n="trash" /> {t("outbox.delete")}</Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
