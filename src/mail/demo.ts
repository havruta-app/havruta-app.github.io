/** Sample mailbox for demo mode: kept in memory, nothing is sent anywhere. */
import type { Addr, Folder, Msg, MsgHead } from "./outlook";

const H = 3600_000;
const me: Addr = { name: "סטודנט/ית לדוגמה", address: "student@demo.ac.il" };
type Box = Msg & { folder: string };
let box: Box[] | null = null;
let n = 0;

function seed(): Box[] {
  const now = Date.now();
  const m = (folder: string, from: Addr, subject: string, body: string, hoursAgo: number, extra: Partial<Box> = {}): Box => ({
    id: `demo-mail-${++n}`, folder, from, to: [me], cc: [], subject, body, preview: body.slice(0, 120), date: now - hoursAgo * H, read: false, attachments: false, flagged: false, ...extra,
  });
  const maya: Addr = { name: "ד\"ר מאיה כהן", address: "maya.cohen@demo.invalid" };
  const ta: Addr = { name: "יואב בר (מתרגל)", address: "yoav.bar@demo.invalid" };
  const office: Addr = { name: "מזכירות הפקולטה", address: "office@demo.ac.il" };
  return [
    m("inbox", maya, "שעת קבלה השבוע זזה ליום חמישי", "שלום לכולם,\nשעת הקבלה של השבוע תתקיים ביום חמישי בין 14:00 ל-15:00 בחדר 302, במקום ביום שלישי.\n\nבהצלחה,\nמאיה", 3),
    m("inbox", ta, "הערות על תרגיל בית 1", "היי,\nבדקתי את תרגיל 1. סעיף 3 היה חסר ניתוח זמן ריצה, ולכן הורדתי 8 נקודות. אפשר לבוא לשאול בשעת התרגול.\n\nיואב", 26, { attachments: true }),
    m("inbox", { name: "צוות הקורס", address: "signals.staff@demo.invalid" }, "044131 – הבוחן נדחה", "שלום,\nהבוחן באותות ומערכות נדחה ליום ראשון הבא בשעה 10:30, באולם 1. החומר לא השתנה.", 8),
    m("inbox", office, "תזכורת: הרשמה למועד ב׳", "ההרשמה למועד ב׳ נפתחת ביום ראשון ונסגרת כעבור שבוע. ההרשמה דרך מערכת הרישום של המוסד.", 50, { read: true }),
    m("inbox", { name: "רוני (קבוצת למידה)", address: "roni@demo.ac.il" }, "נפגשים לפני המבחן?", "מה דעתכם להיפגש ביום רביעי בערב בחדר של חברותא? אני מביא את הסיכום של פרק 4.", 72, { read: true, flagged: true }),
    m("sentitems", me, "שאלה על סעיף 2", "שלום, בסעיף 2 לא ברור אם מותר להניח שהגרף קשיר. תודה!", 30, { read: true, from: me, to: [ta] }),
  ];
}
const all = () => (box ??= seed());
const WELL: [string, string][] = [["inbox", "דואר נכנס"], ["sentitems", "פריטים שנשלחו"], ["drafts", "טיוטות"], ["archive", "ארכיון"], ["deleteditems", "פריטים שנמחקו"]];

// Demo accounts: one signed in at start, a second appears with "add account".
const DEMO_ACCS = [{ id: "demo-a", label: "student@demo.ac.il" }, { id: "demo-b", label: "student.private@demo.invalid" }];
let signedIn = ["demo-a"];
let cur: string | null = "demo-a";

export const demoMail = {
  accounts() { return DEMO_ACCS.filter((x) => signedIn.includes(x.id)); },
  current(): string | null { return DEMO_ACCS.find((x) => x.id === cur)?.label ?? null; },
  use(id: string) { if (signedIn.includes(id)) cur = id; },
  signIn(): string {
    const next = DEMO_ACCS.find((x) => !signedIn.includes(x.id)) ?? DEMO_ACCS[0];
    if (!signedIn.includes(next.id)) signedIn = [...signedIn, next.id];
    cur = next.id; return next.label;
  },
  signOut() { signedIn = signedIn.filter((x) => x !== cur); cur = signedIn[0] ?? null; },
  folders(): Folder[] {
    return WELL.map(([id, name]) => { const f = all().filter((x) => x.folder === id); return { id, name, well: id, unread: f.filter((x) => !x.read).length, total: f.length }; });
  },
  list(folder: string, q?: string): MsgHead[] {
    const s = q?.trim().toLowerCase();
    return all().filter((x) => x.folder === folder && (!s || `${x.subject} ${x.body} ${x.from.name}`.toLowerCase().includes(s))).sort((a, b) => b.date - a.date);
  },
  get(id: string): Msg { const x = all().find((y) => y.id === id); if (!x) throw new Error("Graph 404"); x.read = true; return { ...x }; },
  patch(id: string, p: Partial<Box>) { const x = all().find((y) => y.id === id); if (x) Object.assign(x, p); },
  move(id: string, folder: string) { const x = all().find((y) => y.id === id); if (x) x.folder = folder; },
  sent(p: { to: Addr[]; cc: Addr[]; subject: string; body: string }) {
    all().push({ id: `demo-mail-${++n}`, folder: "sentitems", from: me, to: p.to, cc: p.cc, subject: p.subject, body: p.body, preview: p.body.slice(0, 120), date: Date.now(), read: true, attachments: false, flagged: false });
  },
  replied(id: string, comment: string) { const x = all().find((y) => y.id === id); if (x) this.sent({ to: [x.from], cc: [], subject: `RE: ${x.subject}`, body: comment }); },
  forwarded(id: string, to: Addr[], comment: string) { const x = all().find((y) => y.id === id); if (x) this.sent({ to, cc: [], subject: `FW: ${x.subject}`, body: `${comment}\n\n---\n${x.body}` }); },
};
