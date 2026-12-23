/**
 * Owner panel (#/admin). Opens only with the private key whose public key is ADMIN_PUBKEY.
 * Everything here runs in this browser: reports are fetched from relays and decrypted locally,
 * the moderation list is signed locally and published to relays (and/or downloaded as moderation.json).
 * The key can be kept in this device's vault as "admin-nostr-sk": never backed up, exported or paired.
 */
import CampusHealth from "../campus/CampusHealth";
import { useEffect, useMemo, useState } from "react";
import { ShowMore, usePaged } from "../components/ShowMore";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import { generateSecretKey, getPublicKey, nip19, type Event } from "nostr-tools";
import { db, getKV, setKV } from "../db/db";
import { vault } from "../crypto/vault";
import { ADMIN_PUBKEY, CF_ANALYTICS_TOKEN } from "../config/owner";
import { notCountedHere, setCountedHere } from "../analytics";
import { USAGE_SITE } from "../usage";
import { fetchCommunityStats, type CommunityStats } from "../social/communityStats";
import {
  REASON_CODES, buildModerationEvent, emptyList, isActive, moderationList, privacyLint,
  type Announcement, type BlockedPubkey, type GlobalModerationListV1, type ReasonCode,
} from "../social/moderation";
import { openReport, type ReportV1 } from "../social/reports";
import { getPool, relays } from "../social/nostr";
import { validateManifest } from "../ads/validate";
import type { Campaign } from "../ads/manifest";
import { Alert, Button, Card, Input, Select, Textarea, formatDate, PageTitle } from "../components/ui";
import { downloadJSON } from "../backup/localFile";
import { AppIcon } from "../components/ui/AppIcons";

const ADMIN_SECRET = "admin-nostr-sk";
const short = (pk: string) => `${pk.slice(0, 8)}…${pk.slice(-4)}`;
const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

/** nsec… or 64-hex → bytes; null if not a key. */
export function parseSecret(input: string): Uint8Array | null {
  const v = input.trim();
  try {
    if (v.startsWith("nsec1")) { const d = nip19.decode(v); return d.type === "nsec" ? d.data : null; }
    if (/^[0-9a-f]{64}$/i.test(v)) return Uint8Array.from(v.match(/../g)!.map((h) => parseInt(h, 16)));
  } catch { /* not a key */ }
  return null;
}
/** The gate: only a key matching ADMIN_PUBKEY opens the panel. */
export function adminKeyMatches(sk: Uint8Array | null, adminPk: string | null = ADMIN_PUBKEY): boolean {
  if (!sk || !adminPk) return false;
  try { return getPublicKey(sk) === adminPk; } catch { return false; }
}

interface Audit { at: number; action: string; target: string; seq?: number }
async function audit(action: string, target: string, seq?: number) {
  const log = await getKV<Audit[]>("admin.audit", []);
  await setKV("admin.audit", [{ at: Date.now(), action, target, seq }, ...log].slice(0, 500));
}

type Tab = "reports" | "users" | "moderation" | "publish" | "ads" | "traffic";

/**
 * Shown at #/admin while the site has no VITE_ADMIN_PUBKEY: makes the owner's key pair here, in this
 * browser. Nothing is stored or sent. The owner keeps the nsec in a password manager and puts the npub
 * in the repository variable.
 */
export function AdminSetup() {
  const { t } = useTranslation();
  const [keys, setKeys] = useState<{ npub: string; nsec: string } | null>(null);
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState("");
  const copy = async (what: string, text: string) => { await navigator.clipboard.writeText(text); setCopied(what); };
  return (
    <Card className="mx-auto max-w-lg space-y-3">
      <PageTitle n="shield" tone="slate">{t("admin.setup.title")}</PageTitle>
      <p className="text-sm text-slate-600">{t("admin.setup.intro")}</p>
      {!keys ? (
        <Button onClick={() => { const sk = generateSecretKey(); setKeys({ npub: nip19.npubEncode(getPublicKey(sk)), nsec: nip19.nsecEncode(sk) }); setShown(false); setCopied(""); }}>
          {t("admin.setup.make")}
        </Button>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1">
            <h2 className="font-semibold">1. {t("admin.setup.nsecTitle")}</h2>
            <Alert tone="warn">{t("admin.setup.nsecWarn")}</Alert>
            <code dir="ltr" className="block break-all rounded bg-slate-100 p-2 text-xs">{shown ? keys.nsec : "nsec1" + "•".repeat(24)}</code>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" onClick={() => setShown(!shown)}>{shown ? t("admin.setup.hide") : t("admin.setup.show")}</Button>
              <Button variant="ghost" onClick={() => copy("nsec", keys.nsec)}>{copied === "nsec" ? <><AppIcon n="check" /> {t("admin.setup.copied")}</> : t("admin.setup.copy")}</Button>
            </div>
          </div>
          <div className="space-y-1">
            <h2 className="font-semibold">2. {t("admin.setup.npubTitle")}</h2>
            <p className="text-sm text-slate-600">{t("admin.setup.npubHint")}</p>
            <code dir="ltr" className="block break-all rounded bg-slate-100 p-2 text-xs">{keys.npub}</code>
            <Button variant="ghost" onClick={() => copy("npub", keys.npub)}>{copied === "npub" ? <><AppIcon n="check" /> {t("admin.setup.copied")}</> : t("admin.setup.copy")}</Button>
          </div>
          <div className="space-y-1">
            <h2 className="font-semibold">3. {t("admin.setup.doneTitle")}</h2>
            <p className="text-sm text-slate-600">{t("admin.setup.doneHint")}</p>
          </div>
          <p className="text-xs text-slate-500">{t("admin.setup.nothingSaved")}</p>
        </div>
      )}
    </Card>
  );
}

export function AdminPage() {
  const { t } = useTranslation();
  const [sk, setSk] = useState<Uint8Array | null>(null);
  const [input, setInput] = useState("");
  const [remember, setRemember] = useState(false);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<Tab>("reports");

  useEffect(() => {
    void vault.get(ADMIN_SECRET).then((hex) => { const k = hex ? parseSecret(hex) : null; if (adminKeyMatches(k)) setSk(k); }).catch(() => {});
  }, []);

  if (!ADMIN_PUBKEY) return null;
  if (!sk) {
    return (
      <Card className="mx-auto max-w-md space-y-3">
        <PageTitle n="shield" tone="slate">{t("admin.title")}</PageTitle>
        <p className="text-sm text-slate-600">{t("admin.gate")}</p>
        <form className="space-y-2" onSubmit={async (e) => {
          e.preventDefault();
          const k = parseSecret(input);
          setInput("");
          if (!adminKeyMatches(k)) { setErr(t("admin.denied")); return; }
          setErr("");
          if (remember) await vault.set(ADMIN_SECRET, toHex(k!));
          setSk(k);
        }}>
          <Input type="password" autoComplete="off" dir="ltr" placeholder="nsec1… / hex" value={input} onChange={(e) => setInput(e.target.value)} />
          <label className="flex items-start gap-2 text-xs"><input type="checkbox" className="mt-0.5" checked={remember} onChange={(e) => setRemember(e.target.checked)} />{t("admin.remember")}</label>
          {err && <Alert tone="error">{err}</Alert>}
          <Button type="submit" className="w-full">{t("admin.open")}</Button>
        </form>
      </Card>
    );
  }

  const tabs: Tab[] = ["traffic", "reports", "users", "moderation", "publish", "ads"];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <PageTitle n="shield" tone="slate" className="me-auto">{t("admin.title")}</PageTitle>
        <Button variant="ghost" onClick={async () => { await vault.remove(ADMIN_SECRET).catch(() => {}); setSk(null); }}>{t("admin.close")}</Button>
      </div>
      <Alert tone="info">{t("admin.soft")}</Alert>
      <div className="flex flex-wrap gap-1.5" role="tablist">
        {tabs.map((x) => (
          <button key={x} role="tab" aria-selected={tab === x} onClick={() => setTab(x)} className={`rounded-full px-3 py-1 text-sm ${tab === x ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`}>{t(`admin.tab.${x}`)}</button>
        ))}
      </div>
      <DraftProvider>{(draft, save) => (
        <>
          {tab === "reports" && <Reports sk={sk} draft={draft} save={save} />}
          {tab === "users" && <Users draft={draft} save={save} />}
          {tab === "moderation" && <Moderation draft={draft} save={save} />}
          {tab === "publish" && <Publish sk={sk} draft={draft} save={save} />}
          {tab === "ads" && <Ads />}
          {tab === "traffic" && <div className="space-y-4"><Traffic /><Community /><CampusHealth /></div>}
        </>
      )}</DraftProvider>
    </div>
  );
}

type Save = (next: GlobalModerationListV1, action: string, target: string) => Promise<void>;

/** The list being edited: starts from the last published one; kept on this device until published. */
function DraftProvider({ children }: { children: (d: GlobalModerationListV1, save: Save) => React.ReactNode }) {
  const stored = useLiveQuery(() => getKV<GlobalModerationListV1 | null>("admin.draft", null), []);
  const base = moderationList();
  const draft = stored && stored.seq >= base.seq ? stored : { ...base, blockedPubkeys: [...base.blockedPubkeys], blockedEventIds: [...base.blockedEventIds] };
  const save: Save = async (next, action, target) => { await setKV("admin.draft", { ...next, updatedAt: Date.now() }); await audit(action, target); };
  if (stored === undefined) return null;
  return <>{children(draft.seq === 0 && !stored ? emptyList() : draft, save)}</>;
}

const DURATIONS: [string, number | null][] = [["24h", 86400e3], ["7d", 7 * 86400e3], ["30d", 30 * 86400e3], ["forever", null]];

function block(draft: GlobalModerationListV1, pubkey: string, action: BlockedPubkey["action"], reasonCode: ReasonCode, ms: number | null, publicNote?: string): GlobalModerationListV1 {
  const now = Date.now();
  return { ...draft, blockedPubkeys: [...draft.blockedPubkeys.filter((b) => b.pubkey !== pubkey), { pubkey, action, reasonCode, publicNote: publicNote?.slice(0, 160) || undefined, expiresAt: ms === null ? null : now + ms, addedAt: now }] };
}
const hideEvent = (draft: GlobalModerationListV1, eventId: string, reasonCode: ReasonCode): GlobalModerationListV1 =>
  ({ ...draft, blockedEventIds: [...draft.blockedEventIds.filter((b) => b.eventId !== eventId), { eventId, reasonCode, addedAt: Date.now() }] });

function Reports({ sk, draft, save }: { sk: Uint8Array; draft: GlobalModerationListV1; save: Save }) {
  const { t, i18n } = useTranslation();
  const [items, setItems] = useState<{ id: string; report: ReportV1; sealedBy: string; at: number }[]>([]);
  const [busy, setBusy] = useState(false);
  const status = useLiveQuery(() => getKV<Record<string, string>>("admin.reportStatus", {}), []) ?? {};
  const setStatus = async (id: string, s: string) => setKV("admin.reportStatus", { ...(await getKV<Record<string, string>>("admin.reportStatus", {})), [id]: s });

  async function load() {
    setBusy(true);
    try {
      const evs: Event[] = await getPool().querySync(await relays(), { kinds: [1059], "#p": [ADMIN_PUBKEY!] }, { maxWait: 5000 });
      const seen = new Set<string>();
      const out = [];
      for (const ev of evs) {
        if (seen.has(ev.id)) continue;
        seen.add(ev.id);
        const r = openReport(ev, sk);
        if (r) out.push({ id: ev.id, ...r });
      }
      setItems(out.sort((a, b) => b.at - a.at));
    } finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card className="space-y-3">
      <div className="flex items-center gap-2"><h2 className="me-auto font-semibold">{t("admin.tab.reports")} ({items.length})</h2><Button variant="subtle" disabled={busy} onClick={load} aria-label={t("update.reload")}><AppIcon n="refresh" /></Button></div>
      {!items.length && <p className="text-sm text-slate-500">{busy ? "…" : t("admin.noReports")}</p>}
      <ul className="space-y-2">
        {items.map(({ id, report: r, sealedBy, at }) => {
          const st = status[id] ?? "new";
          const reason = (REASON_CODES.includes(r.category as ReasonCode) ? r.category : "other") as ReasonCode;
          return (
            <li key={id} className={`rounded-lg border p-3 text-sm ${st === "new" ? "border-amber-300 bg-amber-50/60" : "border-slate-200"}`}>
              <div className="flex flex-wrap gap-2 text-xs text-slate-500">
                <span className="rounded bg-slate-100 px-1.5">{t(`admin.status.${st}`)}</span>
                <span>{t(`mod.reason.${reason}`)}</span><span>·</span><span>{r.targetType}</span><span>·</span>
                <span dir="ltr">{short(r.targetPubkey)}</span><span>·</span><time>{formatDate(at * 1000, i18n.language)}</time>
                <span>· {r.includeReporterPubkey ? <span dir="ltr">{t("admin.by")} {short(sealedBy)}</span> : t("admin.anonymous")}</span>
              </div>
              {r.excerpt && <blockquote className="mt-1 border-s-4 border-slate-200 ps-2 text-slate-700" dir="auto">{r.excerpt}</blockquote>}
              {r.details && <p className="mt-1" dir="auto">{r.details}</p>}
              <div className="mt-2 flex flex-wrap gap-1">
                {r.eventId && <Button variant="subtle" className="!px-2 !py-1 text-xs" onClick={async () => { await save(hideEvent(draft, r.eventId!, reason), "hide_event", r.eventId!); await setStatus(id, "actioned"); }}>{t("admin.hidePost")}</Button>}
                {DURATIONS.map(([label, ms]) => (
                  <Button key={label} variant="subtle" className="!px-2 !py-1 text-xs" onClick={async () => { await save(block(draft, r.targetPubkey, "hide_posts", reason, ms), `hide_user_${label}`, r.targetPubkey); await setStatus(id, "actioned"); }}>{t("admin.blockFor", { d: t(`admin.d.${label}`) })}</Button>
                ))}
                <Button variant="subtle" className="!px-2 !py-1 text-xs" onClick={async () => { await save(block(draft, r.targetPubkey, "app_lock", reason, null), "app_lock", r.targetPubkey); await setStatus(id, "actioned"); }}><AppIcon n="ban" /> {t("admin.lock")}</Button>
                <Button variant="ghost" className="!px-2 !py-1 text-xs" onClick={() => setStatus(id, "dismissed")}>{t("admin.dismiss")}</Button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-slate-500">{t("admin.draftHint")}</p>
    </Card>
  );
}

function Users({ draft, save }: { draft: GlobalModerationListV1; save: Save }) {
  const { t, i18n } = useTranslation();
  const [q, setQ] = useState("");
  const posts = useLiveQuery(() => db.posts.filter((p) => !p.groupId).toArray(), []) ?? [];
  const rows = useMemo(() => {
    const m = new Map<string, { pk: string; name?: string; count: number; courses: Set<string>; last: number }>();
    for (const p of posts) {
      const r = m.get(p.author) ?? { pk: p.author, name: p.authorName, count: 0, courses: new Set<string>(), last: 0 };
      r.count++; r.courses.add(p.courseHash); r.last = Math.max(r.last, p.createdAt); r.name ||= p.authorName;
      m.set(p.author, r);
    }
    return [...m.values()].sort((a, b) => b.last - a.last);
  }, [posts]);
  const state = (pk: string) => {
    const b = draft.blockedPubkeys.find((x) => x.pubkey === pk);
    if (!b) return "active";
    if (!isActive(b)) return "expired";
    return b.action === "app_lock" ? "locked" : "hidden";
  };
  const filtered = rows.filter((r) => !q || r.pk.includes(q.toLowerCase()) || (r.name ?? "").includes(q));
  const userPage = usePaged(filtered, 50, q);
  const shown = userPage.shown;
  return (
    <Card className="space-y-3">
      <Alert tone="info">{t("admin.usersCaption")}</Alert>
      <Input placeholder={t("admin.search")} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="overflow-x-auto"><table className="min-w-full text-xs">
        <thead><tr className="text-start text-slate-500"><th className="p-1 text-start">{t("admin.col.key")}</th><th className="p-1 text-start">{t("admin.col.posts")}</th><th className="p-1 text-start">{t("admin.col.courses")}</th><th className="p-1 text-start">{t("admin.col.last")}</th><th className="p-1 text-start">{t("admin.col.status")}</th><th /></tr></thead>
        <tbody>{shown.map((r) => (
          <tr key={r.pk} className="border-t border-slate-100">
            <td className="p-1"><button type="button" dir="ltr" title={r.pk} onClick={() => navigator.clipboard?.writeText(r.pk)} className="font-mono hover:underline">{short(r.pk)}</button> <bdi className="text-slate-500">{r.name}</bdi></td>
            <td className="p-1">{r.count}</td><td className="p-1">{r.courses.size}</td>
            <td className="p-1">{formatDate(r.last * 1000, i18n.language)}</td>
            <td className="p-1">{t(`admin.state.${state(r.pk)}`)}</td>
            <td className="p-1">{state(r.pk) === "active" || state(r.pk) === "expired"
              ? <Button variant="ghost" className="!px-2 !py-0.5 text-xs" onClick={() => save(block(draft, r.pk, "hide_posts", "spam", 7 * 86400e3), "hide_user_7d", r.pk)}>{t("admin.blockFor", { d: t("admin.d.7d") })}</Button>
              : <Button variant="ghost" className="!px-2 !py-0.5 text-xs" onClick={() => save({ ...draft, blockedPubkeys: draft.blockedPubkeys.filter((b) => b.pubkey !== r.pk) }, "unblock", r.pk)}>{t("admin.unblock")}</Button>}</td>
          </tr>
        ))}</tbody>
      </table>
      <ShowMore rest={userPage.rest} onMore={userPage.more} /></div>
    </Card>
  );
}

function Moderation({ draft, save }: { draft: GlobalModerationListV1; save: Save }) {
  const { t, i18n } = useTranslation();
  const [pk, setPk] = useState("");
  const [action, setAction] = useState<BlockedPubkey["action"]>("hide_posts");
  const [reason, setReason] = useState<ReasonCode>("spam");
  const [dur, setDur] = useState("7d");
  const [note, setNote] = useState("");
  const [evId, setEvId] = useState("");
  const [ann, setAnn] = useState<Announcement>(draft.announcement ?? { id: `a-${Date.now()}`, level: "info", titleHe: "", titleEn: "", bodyHe: "", bodyEn: "", expiresAt: null });
  const lint = privacyLint(note);
  const okPk = /^[0-9a-f]{64}$/.test(pk.trim().toLowerCase());
  return (
    <div className="space-y-4">
      <Card className="space-y-2">
        <h2 className="font-semibold">{t("admin.blocked")}</h2>
        <ul className="space-y-1 text-xs">
          {draft.blockedPubkeys.map((b) => (
            <li key={b.pubkey} className="flex flex-wrap items-center gap-2">
              <span dir="ltr" className="font-mono">{short(b.pubkey)}</span><span>{b.action}</span><span>{t(`mod.reason.${b.reasonCode}`)}</span>
              <span>{b.expiresAt ? formatDate(b.expiresAt, i18n.language) : t("admin.d.forever")}</span>{!isActive(b) && <span className="text-slate-400">({t("admin.state.expired")})</span>}
              <button type="button" className="text-red-600" aria-label={t("grades.remove")} onClick={() => save({ ...draft, blockedPubkeys: draft.blockedPubkeys.filter((x) => x.pubkey !== b.pubkey) }, "unblock", b.pubkey)}><AppIcon n="x" /></button>
            </li>
          ))}
          {draft.blockedEventIds.map((b) => (
            <li key={b.eventId} className="flex items-center gap-2"><span><AppIcon n="clipboard" /></span><span dir="ltr" className="font-mono">{short(b.eventId)}</span><span>{t(`mod.reason.${b.reasonCode}`)}</span>
              <button type="button" className="text-red-600" aria-label={t("grades.remove")} onClick={() => save({ ...draft, blockedEventIds: draft.blockedEventIds.filter((x) => x.eventId !== b.eventId) }, "unhide_event", b.eventId)}><AppIcon n="x" /></button></li>
          ))}
        </ul>
        <form className="grid grid-cols-1 gap-2 sm:grid-cols-2" onSubmit={async (e) => {
          e.preventDefault();
          if (!okPk) return;
          await save(block(draft, pk.trim().toLowerCase(), action, reason, DURATIONS.find(([l]) => l === dur)![1], note), `block_${action}`, pk);
          setPk(""); setNote("");
        }}>
          <Input dir="ltr" placeholder="pubkey (hex)" value={pk} onChange={(e) => setPk(e.target.value)} />
          <Select value={action} onChange={(e) => setAction(e.target.value as BlockedPubkey["action"])}><option value="hide_posts">{t("admin.hidePosts")}</option><option value="app_lock">{t("admin.lock")}</option></Select>
          <Select value={reason} onChange={(e) => setReason(e.target.value as ReasonCode)}>{REASON_CODES.map((r) => <option key={r} value={r}>{t(`mod.reason.${r}`)}</option>)}</Select>
          <Select value={dur} onChange={(e) => setDur(e.target.value)}>{DURATIONS.map(([l]) => <option key={l} value={l}>{t(`admin.d.${l}`)}</option>)}</Select>
          <Input className="sm:col-span-2" maxLength={160} placeholder={t("admin.publicNote")} value={note} onChange={(e) => setNote(e.target.value)} />
          {lint.length > 0 && <div className="sm:col-span-2"><Alert tone="warn">{t("admin.piiWarn")}</Alert></div>}
          <Button type="submit" disabled={!okPk}>{t("admin.add")}</Button>
        </form>
        <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (/^[0-9a-f]{64}$/.test(evId.trim())) { await save(hideEvent(draft, evId.trim(), "other"), "hide_event", evId); setEvId(""); } }}>
          <Input dir="ltr" placeholder="event id (hex)" value={evId} onChange={(e) => setEvId(e.target.value)} /><Button type="submit" variant="subtle">{t("admin.hidePost")}</Button>
        </form>
      </Card>
      <Card className="space-y-2">
        <h2 className="font-semibold">{t("admin.announcement")}</h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Input placeholder="כותרת" value={ann.titleHe} onChange={(e) => setAnn({ ...ann, titleHe: e.target.value })} dir="rtl" />
          <Input placeholder="Title" value={ann.titleEn} onChange={(e) => setAnn({ ...ann, titleEn: e.target.value })} dir="ltr" />
          <Textarea rows={2} placeholder="תוכן" value={ann.bodyHe} onChange={(e) => setAnn({ ...ann, bodyHe: e.target.value })} dir="rtl" />
          <Textarea rows={2} placeholder="Body" value={ann.bodyEn} onChange={(e) => setAnn({ ...ann, bodyEn: e.target.value })} dir="ltr" />
          <Select value={ann.level} onChange={(e) => setAnn({ ...ann, level: e.target.value as Announcement["level"] })}><option value="info">info</option><option value="warning">warning</option></Select>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Alert tone={ann.level === "warning" ? "warn" : "info"}><b>{ann.titleHe}</b> {ann.bodyHe}</Alert>
          <div dir="ltr"><Alert tone={ann.level === "warning" ? "warn" : "info"}><b>{ann.titleEn}</b> {ann.bodyEn}</Alert></div>
        </div>
        <div className="flex gap-2">
          <Button disabled={!ann.titleHe || !ann.titleEn} onClick={() => save({ ...draft, announcement: { ...ann, id: `a-${Date.now()}` } }, "announce", ann.titleEn)}>{t("admin.setAnnouncement")}</Button>
          {draft.announcement && <Button variant="ghost" onClick={() => save({ ...draft, announcement: null }, "announce_clear", "")}>{t("admin.clearAnnouncement")}</Button>}
        </div>
      </Card>
    </div>
  );
}

function Publish({ sk, draft, save }: { sk: Uint8Array; draft: GlobalModerationListV1; save: Save }) {
  const { t, i18n } = useTranslation();
  const [results, setResults] = useState<{ relay: string; ok: boolean; ms: number; err?: string }[]>([]);
  const [signed, setSigned] = useState<Event | null>(null);
  const log = useLiveQuery(() => getKV<Audit[]>("admin.audit", []), []) ?? [];
  const live = moderationList();
  const sign = async () => {
    const next = { ...draft, seq: Math.max(draft.seq, live.seq) + 1, updatedAt: Date.now() };
    const ev = buildModerationEvent(next, sk);
    await save(next, "sign", `seq ${next.seq}`);
    await audit("signed", "", next.seq);
    setSigned(ev);
    return ev;
  };
  return (
    <div className="space-y-4">
      <Card className="space-y-2">
        <p className="text-sm">{t("admin.seqInfo", { live: live.seq, draft: draft.seq, users: draft.blockedPubkeys.length, posts: draft.blockedEventIds.length })}</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={async () => {
            const ev = await sign();
            const rs = await relays();
            setResults(await Promise.all(getPool().publish(rs, ev).map(async (p, i) => {
              const t0 = performance.now();
              try { await p; return { relay: rs[i], ok: true, ms: Math.round(performance.now() - t0) }; }
              catch (e) { return { relay: rs[i], ok: false, ms: Math.round(performance.now() - t0), err: String(e).slice(0, 80) }; }
            })));
          }}><AppIcon n="write" /> {t("admin.signPublish")}</Button>
          <Button variant="subtle" onClick={async () => downloadJSON("moderation.json", signed ?? (await sign()))}><AppIcon n="download" /> {t("admin.downloadJson")}</Button>
        </div>
        <p className="text-xs text-slate-500">{t("admin.jsonHint")}</p>
        {results.length > 0 && <ul className="text-xs" dir="ltr">{results.map((r) => <li key={r.relay}>{r.ok ? <AppIcon n="checkCircle" /> : <AppIcon n="xCircle" />} {r.relay} ({r.ms} ms){r.err ? ` — ${r.err}` : ""}</li>)}</ul>}
      </Card>
      <Card className="space-y-2">
        <h2 className="font-semibold">{t("admin.audit")}</h2>
        <ul className="max-h-64 overflow-y-auto text-xs">{log.map((a, i) => <li key={i}>{formatDate(a.at, i18n.language)} · {a.action} <span dir="ltr">{a.target ? short(a.target) : ""}</span>{a.seq ? ` · seq ${a.seq}` : ""}</li>)}</ul>
      </Card>
    </div>
  );
}

function Ads() {
  const { t, i18n } = useTranslation();
  const [text, setText] = useState("");
  useEffect(() => { void fetch("./ads/manifest.json", { cache: "no-cache" }).then((r) => r.text()).then(setText).catch(() => {}); }, []);
  let parsed: { version: number; campaigns: Campaign[] } | null = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  const v = parsed ? validateManifest(parsed) : { ok: false, errors: { json: ["parse"] } };
  const lang = i18n.language === "en" ? "en" : "he";
  return (
    <Card className="space-y-2">
      <h2 className="font-semibold">{t("admin.tab.ads")}</h2>
      <Textarea rows={14} dir="ltr" className="font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} />
      {v.ok ? <Alert tone="success"><AppIcon n="check" /> {t("admin.adsOk")}</Alert> : <Alert tone="error"><ul className="text-xs" dir="ltr">{Object.entries(v.errors).map(([k, e]) => <li key={k}>{k}: {e.join(", ")}</li>)}</ul></Alert>}
      {parsed?.campaigns?.length ? (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {parsed.campaigns.slice(0, 4).map((c) => (
            <div key={c.id} className="rounded-xl border border-slate-200 p-3 text-sm">
              <span className="text-[10px] uppercase text-slate-400">{c.kind === "sponsored" ? t("ads.sponsored") : t("ads.tip")}</span>
              <p className="font-semibold">{c.title?.[lang]}</p><p className="text-slate-600">{c.body?.[lang]}</p><p className="text-brand-700">{c.cta?.[lang]} →</p>
            </div>
          ))}
        </div>
      ) : null}
      <Button variant="subtle" disabled={!v.ok} onClick={() => parsed && downloadJSON("manifest.json", parsed)}><AppIcon n="download" /> {t("admin.downloadJson")}</Button>
    </Card>
  );
}

/**
 * Visits: counted by Cloudflare Web Analytics (no cookies, no IDs, one count per visit that starts on the
 * home screen). The numbers live in the owner's Cloudflare account: the site holds no key that could read them.
 */
function Traffic() {
  const { t } = useTranslation();
  const [excluded, setExcluded] = useState(notCountedHere());
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="trend" /> {t("admin.traffic.title")}</h2>
      {CF_ANALYTICS_TOKEN
        ? <Alert tone="success"><AppIcon n="check" /> {t("admin.traffic.on")}</Alert>
        : <Alert tone="warn">{t("admin.traffic.off")}</Alert>}
      <p className="text-sm text-slate-600">{t("admin.traffic.how")}</p>
      <a className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-brand-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-800"
        href="https://dash.cloudflare.com/?to=/:account/web-analytics" target="_blank" rel="noopener noreferrer"><AppIcon n="chart" /> {t("admin.traffic.open")}</a>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={excluded} onChange={(e) => { setCountedHere(!e.target.checked); setExcluded(e.target.checked); }} />
        <span>{t("admin.traffic.excludeMe")}</span>
      </label>
      <p className="text-xs text-slate-500">{t("admin.traffic.privacy")}</p>
      <div className="border-t border-slate-100 pt-3">
        <h3 className="font-semibold"><AppIcon n="puzzle" /> {t("admin.traffic.featuresTitle")}</h3>
        <p className="mt-1 text-sm text-slate-600">{USAGE_SITE ? t("admin.traffic.featuresOn") : t("admin.traffic.featuresOff")}</p>
        {USAGE_SITE && <a className="mt-2 inline-flex min-h-10 items-center gap-1 rounded-lg bg-white px-3.5 py-2 text-sm font-medium text-brand-700 ring-1 ring-slate-200 hover:bg-brand-50"
          href={`https://${USAGE_SITE}.goatcounter.com`} target="_blank" rel="noopener noreferrer"><AppIcon n="puzzle" /> {t("admin.traffic.featuresOpen")}</a>}
      </div>
    </Card>
  );
}

/** Community activity from the public relays: people who wrote, posts, groups and links (counts only). */
function Community() {
  const { t } = useTranslation();
  const [days, setDays] = useState(30);
  const [s, setS] = useState<CommunityStats | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async (d = days) => { setBusy(true); try { setS(await fetchCommunityStats(d)); } finally { setBusy(false); } };
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const max = Math.max(1, ...(s?.daily.map((x) => x.posts) ?? [1]));
  const tile = (icon: string, label: string, v: number | undefined) => (
    <div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500"><AppIcon n={icon} /> {label}</div><div className="mt-1 text-2xl font-bold tabular-nums">{v ?? "…"}</div></div>
  );
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 font-semibold"><AppIcon n="globe" /> {t("admin.community.title")}</h2>
        <Select value={String(days)} onChange={(e) => { const d = +e.target.value; setDays(d); void load(d); }} aria-label={t("admin.community.range")}>
          {[1, 7, 30].map((d) => <option key={d} value={d}>{t("admin.community.days", { count: d })}</option>)}
        </Select>
        <Button variant="subtle" disabled={busy} onClick={() => load()} aria-label={t("update.reload")}><AppIcon n="refresh" /></Button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tile("user", t("admin.community.authors"), s?.authors)}
        {tile("clipboard", t("admin.community.posts"), s?.posts)}
        {tile("chat", t("admin.community.groupMessages"), s?.groupMessages)}
        {tile("thumb", t("admin.community.reactions"), s?.reactions)}
        {tile("book", t("admin.community.courses"), s?.courses)}
        {tile("globe", t("admin.community.openGroups"), s?.openGroups)}
        {tile("link", t("admin.community.sharedLinks"), s?.sharedLinks)}
      </div>
      {!!s?.daily.length && (
        <div className="flex h-24 items-end gap-0.5" aria-label={t("admin.community.chart")}>
          {s.daily.map((d) => <div key={d.day} title={`${d.day}: ${d.posts} · ${d.authors}`} className="flex-1 rounded-t bg-brand-500" style={{ height: `${Math.max(4, (d.posts / max) * 100)}%` }} />)}
        </div>
      )}
      <p className="text-xs text-slate-500">{t("admin.community.note")}</p>
    </Card>
  );
}
