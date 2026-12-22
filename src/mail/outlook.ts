/**
 * Outlook mail through Microsoft Graph, straight from the browser (MSAL, auth code + PKCE).
 * No server: the token stays in this browser. Message bodies are fetched as plain text, so no HTML is rendered.
 * In demo mode everything runs on local sample mail.
 */
import { CloudNotConfigured } from "../cloud/types";
import { msalApp, msalClientId } from "../cloud/onedrive";
import { isDemo } from "../demo/mode";
import { demoMail } from "./demo";
import { track } from "../usageLazy";

export const MAIL_SCOPES = ["Mail.ReadWrite", "Mail.Send", "User.Read"];
const GRAPH = "https://graph.microsoft.com/v1.0";

export interface Folder { id: string; name: string; unread: number; total: number; well?: string }
export interface Addr { name: string; address: string }
export interface MsgHead { id: string; subject: string; from: Addr; date: number; read: boolean; preview: string; attachments: boolean; flagged: boolean; to?: Addr[]; orig?: { from?: Addr; subject?: string } }

/**
 * A forwarded email (Fw:, or the university forwarding setting) starts with the original header block:
 * "From: Name <a@b>" / "מאת:" and "Subject:" / "נושא:". Returns the original sender and subject, if present.
 */
export function forwardedOrigin(text: string): { from?: Addr; subject?: string } | undefined {
  const t = text.slice(0, 1500);
  const f = t.match(/(?:^|\s)(?:From|מאת)\s*:\s*([^<\n]*?)\s*<\s*([^>\s]+@[^>\s]+)\s*>/i) ?? t.match(/(?:^|\s)(?:From|מאת)\s*:\s*()([^\s<>]+@[^\s<>]+)/i);
  const sj = t.match(/(?:^|\s)(?:Subject|נושא)\s*:\s*(.+?)(?:\r?\n|\s{2,}|$)/i);
  if (!f && !sj) return undefined;
  return { from: f ? { name: f[1].trim(), address: f[2] } : undefined, subject: sj?.[1].trim() };
}
export interface Msg extends MsgHead { to: Addr[]; cc: Addr[]; body: string; webLink?: string }

export class MailNotConfigured extends Error { constructor() { super("MAIL_NOT_CONFIGURED"); } }

export const mailAvailable = async () => isDemo() || !!(await msalClientId());

/** Which signed-in Microsoft account the mail page uses. "-" means the user signed out of mail. */
const ACC_KEY = "havruta.mail.account";
type App = Awaited<ReturnType<typeof msalApp>>;
type Acc = ReturnType<App["getAllAccounts"]>[number];
function pick(a: App): Acc | null {
  const want = localStorage.getItem(ACC_KEY);
  if (want === "-") return null;
  const all = a.getAllAccounts();
  return (want && all.find((x) => x.homeAccountId === want)) || (want ? null : all[0] ?? null);
}
const label = (x: { username?: string; name?: string }) => x.username || x.name || "Outlook";

async function token(interactive: boolean, forceRefresh = false): Promise<string> {
  const a = await msalApp().catch((e) => { throw e instanceof CloudNotConfigured ? new MailNotConfigured() : e; });
  const account = pick(a);
  if (!account) throw new Error("NOT_SIGNED_IN");
  try { return (await a.acquireTokenSilent({ scopes: MAIL_SCOPES, account, forceRefresh })).accessToken; }
  catch (e) {
    if (!interactive) throw e;
    return (await a.acquireTokenPopup({ scopes: MAIL_SCOPES, account })).accessToken;
  }
}

/**
 * Outlook allows only a few requests at a time per mailbox and answers 429 beyond that, so requests queue
 * here (3 at a time) and a throttled or briefly failing request waits and tries again.
 */
const MAX_INFLIGHT = 3;
let inflight = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (inflight >= MAX_INFLIGHT) await new Promise<void>((r) => waiting.push(r));
  inflight++;
  try { return await fn(); } finally { inflight--; waiting.shift()?.(); }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function g(path: string, init: RequestInit = {}): Promise<Response> {
  const url = path.startsWith("http") ? path : `${GRAPH}${path}`;
  let lastStatus = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    let res: Response;
    try {
      res = await slot(async () => fetch(url, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${await token(true, attempt > 0 && lastStatus === 401)}` } }));
    } catch (e) {
      if ((e as Error).message === "NOT_SIGNED_IN" || e instanceof MailNotConfigured || (e as { errorCode?: string }).errorCode) throw e;
      lastStatus = -1; await sleep(600 * (attempt + 1)); continue; // network hiccup
    }
    if (res.ok || res.status === 404) return res;
    lastStatus = res.status;
    if (res.status === 401 && attempt === 0) continue; // stale token: refresh once
    if (res.status === 429 || res.status === 503 || res.status === 504 || res.status === 502) {
      const after = Number(res.headers.get("retry-after"));
      await sleep(Math.min(8000, (after > 0 ? after * 1000 : 700 * 2 ** attempt)));
      continue;
    }
    break;
  }
  throw new Error(`Graph ${lastStatus}`);
}

const addr = (x?: { emailAddress?: { name?: string; address?: string } }): Addr => ({ name: x?.emailAddress?.name ?? "", address: x?.emailAddress?.address ?? "" });
type GMsg = { id: string; subject?: string; from?: Parameters<typeof addr>[0]; receivedDateTime: string; isRead: boolean; bodyPreview?: string; hasAttachments?: boolean; flag?: { flagStatus?: string }; toRecipients?: Parameters<typeof addr>[0][]; ccRecipients?: Parameters<typeof addr>[0][]; body?: { content?: string }; webLink?: string };
const head = (m: GMsg): MsgHead => ({ id: m.id, subject: m.subject ?? "", from: addr(m.from), date: Date.parse(m.receivedDateTime), read: m.isRead, preview: m.bodyPreview ?? "", attachments: !!m.hasAttachments, flagged: m.flag?.flagStatus === "flagged", to: (m.toRecipients ?? []).map(addr), orig: /^\s*(fw|fwd|הועבר)\s*:/i.test(m.subject ?? "") ? forwardedOrigin(m.bodyPreview ?? "") : undefined });

/** Signed-in mailbox address, or null. */
export async function mailAccount(): Promise<string | null> {
  if (isDemo()) return demoMail.current();
  try {
    const a = await msalApp();
    const acc = pick(a);
    if (!acc) return null;
    await token(false);
    return label(acc);
  } catch { return null; }
}

export async function mailSignIn(): Promise<string> {
  if (isDemo()) return demoMail.signIn();
  const a = await msalApp().catch((e) => { throw e instanceof CloudNotConfigured ? new MailNotConfigured() : e; });
  const res = await a.loginPopup({ scopes: MAIL_SCOPES, prompt: "select_account" });
  localStorage.setItem(ACC_KEY, res.account.homeAccountId);
  track("mail-connect");
  return label(res.account);
}

export interface MailAcc { id: string; label: string }

/** Every Microsoft account signed in on this browser, for the account switcher. */
export async function mailAccounts(): Promise<MailAcc[]> {
  if (isDemo()) return demoMail.accounts();
  try { return (await msalApp()).getAllAccounts().map((x) => ({ id: x.homeAccountId, label: label(x) })); } catch { return []; }
}

export async function mailUse(id: string): Promise<string | null> {
  if (isDemo()) { demoMail.use(id); return demoMail.current(); }
  localStorage.setItem(ACC_KEY, id);
  return mailAccount();
}

/** Signs this browser out of the current mailbox only (the token is removed here; the Microsoft session elsewhere is untouched). */
export async function mailSignOut(): Promise<void> {
  if (isDemo()) { demoMail.signOut(); return; }
  const a = await msalApp();
  const acc = pick(a);
  if (acc) await a.clearCache({ account: acc });
  const rest = a.getAllAccounts().filter((x) => x.homeAccountId !== acc?.homeAccountId);
  localStorage.setItem(ACC_KEY, rest[0]?.homeAccountId ?? "-");
}

const WELL = ["inbox", "sentitems", "drafts", "archive", "junkemail", "deleteditems"];

export async function folders(): Promise<Folder[]> {
  if (isDemo()) return demoMail.folders();
  const res = await g(`/me/mailFolders?$top=50&$select=id,displayName,unreadItemCount,totalItemCount`);
  const list = ((await res.json()).value ?? []) as { id: string; displayName: string; unreadItemCount: number; totalItemCount: number }[];
  // Graph does not say which folder is which in the list; ask for the well-known ones by name.
  // Cached per mailbox: these ids never change, and asking for six folders on every refresh hits Outlook's limit.
  const ck = `havruta.mail.well.${localStorage.getItem(ACC_KEY) ?? ""}`;
  let known: [string, string][] | null = null;
  try { const v: unknown = JSON.parse(sessionStorage.getItem(ck) ?? "null"); if (Array.isArray(v)) known = v as [string, string][]; } catch { /* ask again */ }
  if (!known) {
    known = [];
    for (const w of WELL) { const r = await g(`/me/mailFolders/${w}?$select=id`); if (r.ok) known.push([(await r.json()).id as string, w]); }
    sessionStorage.setItem(ck, JSON.stringify(known));
  }
  const wellOf = new Map(known);
  return list.map((f) => ({ id: f.id, name: f.displayName, unread: f.unreadItemCount, total: f.totalItemCount, well: wellOf.get(f.id) }))
    .sort((a, b) => (a.well ? WELL.indexOf(a.well) : 99) - (b.well ? WELL.indexOf(b.well) : 99));
}

export async function messages(folderId: string, opts: { search?: string; next?: string } = {}): Promise<{ items: MsgHead[]; next?: string }> {
  if (isDemo()) return { items: demoMail.list(folderId, opts.search) };
  const sel = "$select=id,subject,from,toRecipients,receivedDateTime,isRead,bodyPreview,hasAttachments,flag";
  const url = opts.next ?? (opts.search
    ? `/me/mailFolders/${folderId}/messages?$search=${encodeURIComponent(`"${opts.search.replace(/"/g, "")}"`)}&$top=25&${sel}`
    : `/me/mailFolders/${folderId}/messages?$top=25&$orderby=receivedDateTime desc&${sel}`);
  const j = await (await g(url)).json();
  return { items: (j.value ?? []).map(head), next: j["@odata.nextLink"] };
}

export async function message(id: string): Promise<Msg> {
  if (isDemo()) return demoMail.get(id);
  const res = await g(`/me/messages/${id}?$select=id,subject,from,toRecipients,ccRecipients,receivedDateTime,isRead,bodyPreview,hasAttachments,flag,body,webLink`, { headers: { prefer: 'outlook.body-content-type="text"' } });
  const m = (await res.json()) as GMsg;
  if (!m.isRead) void setRead(id, true).catch(() => {}); // a missed "read" mark is not worth an error
  return { ...head(m), read: true, to: (m.toRecipients ?? []).map(addr), cc: (m.ccRecipients ?? []).map(addr), body: m.body?.content ?? "", webLink: m.webLink };
}

export async function setRead(id: string, read: boolean) {
  if (isDemo()) return demoMail.patch(id, { read });
  await g(`/me/messages/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ isRead: read }) });
}
export async function setFlag(id: string, flagged: boolean) {
  if (isDemo()) return demoMail.patch(id, { flagged });
  await g(`/me/messages/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ flag: { flagStatus: flagged ? "flagged" : "notFlagged" } }) });
}
export async function move(id: string, destination: string) {
  if (isDemo()) return demoMail.move(id, destination);
  await g(`/me/messages/${id}/move`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ destinationId: destination }) });
}

/** "a@x.com, Name <b@y.com>" → recipients; throws on an address that is not an address. */
export function parseRecipients(s: string): Addr[] {
  return s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = x.match(/^(.*?)<\s*([^>]+)\s*>$/);
    const address = (m ? m[2] : x).trim(), name = (m ? m[1] : "").trim().replace(/^["']|["']$/g, "").trim();
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) throw new Error(`BAD_ADDRESS:${address}`);
    return { name, address };
  });
}

const rec = (a: Addr[]) => a.map((x) => ({ emailAddress: { address: x.address, ...(x.name ? { name: x.name } : {}) } }));

export async function send(p: { to: Addr[]; cc: Addr[]; subject: string; body: string }) {
  if (isDemo()) return demoMail.sent(p);
  track("mail-send");
  await g(`/me/sendMail`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: { subject: p.subject, body: { contentType: "Text", content: p.body }, toRecipients: rec(p.to), ccRecipients: rec(p.cc) }, saveToSentItems: true }) });
}
export async function reply(id: string, comment: string, all = false) {
  if (isDemo()) return demoMail.replied(id, comment);
  track("mail-send");
  await g(`/me/messages/${id}/${all ? "replyAll" : "reply"}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ comment }) });
}
export async function forward(id: string, to: Addr[], comment: string) {
  if (isDemo()) return demoMail.forwarded(id, to, comment);
  await g(`/me/messages/${id}/forward`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ comment, toRecipients: rec(to) }) });
}
