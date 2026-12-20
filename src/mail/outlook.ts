/**
 * Outlook mail through Microsoft Graph, straight from the browser (MSAL, auth code + PKCE).
 * No server: the token stays in this browser. Message bodies are fetched as plain text, so no HTML is rendered.
 * In demo mode everything runs on local sample mail.
 */
import { msalApp, msalClientId } from "../cloud/onedrive";
import { isDemo } from "../demo/mode";
import { demoMail } from "./demo";

export const MAIL_SCOPES = ["Mail.ReadWrite", "Mail.Send", "User.Read"];
const GRAPH = "https://graph.microsoft.com/v1.0";

export interface Folder { id: string; name: string; unread: number; total: number; well?: string }
export interface Addr { name: string; address: string }
export interface MsgHead { id: string; subject: string; from: Addr; date: number; read: boolean; preview: string; attachments: boolean; flagged: boolean; to?: Addr[] }
export interface Msg extends MsgHead { to: Addr[]; cc: Addr[]; body: string; webLink?: string }

export class MailNotConfigured extends Error { constructor() { super("MAIL_NOT_CONFIGURED"); } }

export const mailAvailable = async () => isDemo() || !!(await msalClientId());

async function token(interactive: boolean): Promise<string> {
  const a = await msalApp().catch(() => { throw new MailNotConfigured(); });
  const account = a.getAllAccounts()[0];
  if (!account) throw new Error("NOT_SIGNED_IN");
  try { return (await a.acquireTokenSilent({ scopes: MAIL_SCOPES, account })).accessToken; }
  catch (e) {
    if (!interactive) throw e;
    return (await a.acquireTokenPopup({ scopes: MAIL_SCOPES, account })).accessToken;
  }
}

async function g(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(path.startsWith("http") ? path : `${GRAPH}${path}`, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${await token(true)}` } });
  if (!res.ok && res.status !== 404) throw new Error(`Graph ${res.status}`);
  return res;
}

const addr = (x?: { emailAddress?: { name?: string; address?: string } }): Addr => ({ name: x?.emailAddress?.name ?? "", address: x?.emailAddress?.address ?? "" });
type GMsg = { id: string; subject?: string; from?: Parameters<typeof addr>[0]; receivedDateTime: string; isRead: boolean; bodyPreview?: string; hasAttachments?: boolean; flag?: { flagStatus?: string }; toRecipients?: Parameters<typeof addr>[0][]; ccRecipients?: Parameters<typeof addr>[0][]; body?: { content?: string }; webLink?: string };
const head = (m: GMsg): MsgHead => ({ id: m.id, subject: m.subject ?? "", from: addr(m.from), date: Date.parse(m.receivedDateTime), read: m.isRead, preview: m.bodyPreview ?? "", attachments: !!m.hasAttachments, flagged: m.flag?.flagStatus === "flagged", to: (m.toRecipients ?? []).map(addr) });

/** Signed-in mailbox address, or null. */
export async function mailAccount(): Promise<string | null> {
  if (isDemo()) return "student@demo.ac.il";
  try {
    const a = await msalApp();
    const acc = a.getAllAccounts()[0];
    if (!acc) return null;
    await token(false);
    return acc.username || acc.name || "Outlook";
  } catch { return null; }
}

export async function mailSignIn(): Promise<string> {
  if (isDemo()) return "student@demo.ac.il";
  const a = await msalApp().catch(() => { throw new MailNotConfigured(); });
  const res = await a.loginPopup({ scopes: MAIL_SCOPES, prompt: "select_account" });
  return res.account.username || res.account.name || "Outlook";
}

const WELL = ["inbox", "sentitems", "drafts", "archive", "junkemail", "deleteditems"];

export async function folders(): Promise<Folder[]> {
  if (isDemo()) return demoMail.folders();
  const res = await g(`/me/mailFolders?$top=50&$select=id,displayName,unreadItemCount,totalItemCount`);
  const list = ((await res.json()).value ?? []) as { id: string; displayName: string; unreadItemCount: number; totalItemCount: number }[];
  // Graph does not say which folder is which in the list; ask for the well-known ones by name.
  const known = await Promise.all(WELL.map(async (w) => { const r = await g(`/me/mailFolders/${w}?$select=id`); return r.ok ? [(await r.json()).id as string, w] as const : null; }));
  const wellOf = new Map(known.filter(Boolean) as [string, string][]);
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
  if (!m.isRead) void setRead(id, true);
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
  await g(`/me/sendMail`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: { subject: p.subject, body: { contentType: "Text", content: p.body }, toRecipients: rec(p.to), ccRecipients: rec(p.cc) }, saveToSentItems: true }) });
}
export async function reply(id: string, comment: string, all = false) {
  if (isDemo()) return demoMail.replied(id, comment);
  await g(`/me/messages/${id}/${all ? "replyAll" : "reply"}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ comment }) });
}
export async function forward(id: string, to: Addr[], comment: string) {
  if (isDemo()) return demoMail.forwarded(id, to, comment);
  await g(`/me/messages/${id}/forward`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ comment, toRecipients: rec(to) }) });
}
