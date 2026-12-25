/**
 * "Find common free time": my week as a busy/free mask, plus up to 8 friends' masks from their links,
 * overlaid on one grid. Works in the app (#/free, my week comes from my calendar classes) and for a guest
 * who opened a friend's link (#/s/u/…, they tap their busy slots). Nothing leaves the device except the
 * link the person chooses to send, and by default it holds only a name and the mask.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Card, Input } from "../components/ui";
import { toast } from "../components/fx";
import { whatsappUrl } from "../social/share";
import { decodeItem, encodeItem, payloadFromHash, shareUrl } from "../share/codec";
import type { SharedFree } from "../share/payload";
import {
  DAY_START, DAYS, SLOT, SLOTS_PER_DAY, commonWindows, freeCounts, isBusy, maskFromB64, maskFromBusy, maskToB64, setBusy, type Busy,
} from "./freeWindows";
import { AppIcon } from "../components/ui/AppIcons";

const MAX_FRIENDS = 8;
const NAME_KEY = "havruta.free.name";
interface Person { name: string; mask: Uint8Array; key: string }

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export default function FreeWindows({ initial = [], mine = [], guest = false }: { initial?: SharedFree[]; mine?: Busy[]; guest?: boolean }) {
  const { t, i18n } = useTranslation();
  const dayName = (d: number) => new Intl.DateTimeFormat(i18n.language, { weekday: "long" }).format(new Date(2024, 0, 7 + d));
  const dayShort = (d: number) => new Intl.DateTimeFormat(i18n.language, { weekday: "short" }).format(new Date(2024, 0, 7 + d));
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? "");
  const [myMask, setMyMask] = useState<Uint8Array>(() => maskFromBusy(mine));
  const seeded = useRef(mine.length > 0);
  // My classes may arrive after the first render (live query): take them once.
  useEffect(() => { if (!seeded.current && mine.length) { seeded.current = true; setMyMask(maskFromBusy(mine)); } }, [mine]);
  const [friends, setFriends] = useState<Person[]>(() => initial.flatMap((f, i) => { const m = maskFromB64(f.mask); return m ? [{ name: f.name, mask: m, key: `i${i}` }] : []; }));
  const [editing, setEditing] = useState(guest);
  const [paste, setPaste] = useState("");
  const [err, setErr] = useState("");
  const [link, setLink] = useState("");
  // A link made before the last change would send old hours or an old name.
  useEffect(() => setLink(""), [myMask, name]);
  const painting = useRef<boolean | null>(null);

  const masks = useMemo(() => [myMask, ...friends.map((f) => f.mask)], [myMask, friends]);
  const total = masks.length;
  const counts = useMemo(() => freeCounts(masks), [masks]);
  const all = useMemo(() => commonWindows(masks), [masks]);
  const almost = useMemo(() => (total >= 3 ? commonWindows(masks, { almost: true }) : []), [masks, total]);

  const addLink = async () => {
    setErr("");
    try {
      const raw = paste.trim();
      const p = payloadFromHash(raw.includes("#") ? raw.slice(raw.indexOf("#")) : raw) ?? raw;
      const item = await decodeItem(p);
      if (item.t !== "free") throw new Error("KIND");
      const m = maskFromB64(item.mask);
      if (!m) throw new Error("BAD");
      if (friends.length >= MAX_FRIENDS) { setErr(t("free.tooMany", { n: MAX_FRIENDS })); return; }
      setFriends((f) => [...f, { name: item.name, mask: m, key: crypto.randomUUID() }]);
      setPaste("");
    } catch { setErr(t("free.badLink")); }
  };

  const makeLink = async () => {
    const n = name.trim().slice(0, 40) || t("free.someone");
    localStorage.setItem(NAME_KEY, name.trim().slice(0, 40));
    const item: SharedFree = { v: 1, t: "free", title: "", name: n, mask: maskToB64(myMask) };
    const url = shareUrl(await encodeItem(item));
    setLink(url);
    try { await navigator.clipboard.writeText(url); toast(t("free.copied")); } catch { /* the link itself is shown below */ }
  };

  const paint = (d: number, s: number, start: boolean) => {
    if (!editing) return;
    if (start) painting.current = !isBusy(myMask, d, s);
    if (painting.current === null) return;
    const on = painting.current;
    setMyMask((cur) => { if (!!isBusy(cur, d, s) === on) return cur; const m = new Uint8Array(cur); setBusy(m, d, s, on); return m; });
  };
  useEffect(() => { const up = () => { painting.current = null; }; addEventListener("pointerup", up); addEventListener("pointercancel", up); return () => { removeEventListener("pointerup", up); removeEventListener("pointercancel", up); }; }, []);

  const cellColor = (free: number) => {
    if (total === 1) return free ? "bg-emerald-50" : "bg-slate-200";
    if (free === total) return "bg-emerald-200";
    if (free === total - 1 && total >= 3) return "bg-amber-100";
    return free === 0 ? "bg-slate-300" : "bg-slate-100";
  };
  const fmtWin = (w: { day: number; start: number; end: number }) => <>{dayName(w.day)} <bdi dir="ltr">{hhmm(w.start)}–{hhmm(w.end)}</bdi></>;

  return (
    <div className="space-y-4">
      <Card>
        {guest && <h2 className="font-semibold"><AppIcon n="users" /> {t("free.title")}</h2>}
        <p className="mt-1 text-sm text-slate-600">{t(guest ? "free.introGuest" : "free.intro")}</p>
        <p className="mt-1 text-xs text-slate-500"><AppIcon n="lock" /> {t("free.privacy")}</p>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[22rem_1fr]">
        <Card className="min-w-0 lg:order-last">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">{t("free.people", { count: total })}</span>
            <span className="inline-flex items-center gap-1 text-xs text-slate-600"><i className="inline-block h-3 w-3 rounded bg-emerald-200" />{t("free.allFree")}</span>
            {total >= 3 && <span className="inline-flex items-center gap-1 text-xs text-slate-600"><i className="inline-block h-3 w-3 rounded bg-amber-100" />{t("free.almostFree")}</span>}
            <Button variant="subtle" className="ms-auto" aria-pressed={editing} onClick={() => setEditing(!editing)}><AppIcon n="pencil" /> {t(editing ? "free.doneEditing" : "free.editMine")}</Button>
          </div>
          {editing && <p className="mb-2 text-xs text-slate-500">{t("free.editHint")}</p>}
          <div className="overflow-x-auto">
            <div className="grid select-none" style={{ gridTemplateColumns: `2.5rem repeat(${DAYS}, minmax(2.75rem, 1fr))` }} role="grid" aria-label={t("free.grid")}
              onPointerMove={(e) => {
                // A finger keeps its first cell captured, so find the cell under it.
                if (painting.current === null) return;
                const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-slot]");
                if (el) paint(+el.dataset.day!, +el.dataset.slot!, false);
              }}
              onKeyDown={(e) => {
                const el = (e.target as HTMLElement).closest<HTMLElement>("[data-slot]"); if (!editing || !el) return;
                const d = +el.dataset.day!, s = +el.dataset.slot!, fwd = i18n.dir() === "rtl" ? "ArrowLeft" : "ArrowRight", back = i18n.dir() === "rtl" ? "ArrowRight" : "ArrowLeft";
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); paint(d, s, true); painting.current = null; return; }
                const to = e.key === "ArrowDown" ? [d, s + 1] : e.key === "ArrowUp" ? [d, s - 1] : e.key === fwd ? [d + 1, s] : e.key === back ? [d - 1, s] : null;
                if (!to) return;
                e.preventDefault(); e.currentTarget.querySelector<HTMLElement>(`[data-day="${to[0]}"][data-slot="${to[1]}"]`)?.focus();
              }}>
              <div className="contents" role="row">
                <div role="columnheader" aria-label={t("free.hour")} />
                {Array.from({ length: DAYS }, (_, d) => <div key={d} className="pb-1 text-center text-xs font-semibold text-slate-600" role="columnheader">{dayShort(d)}</div>)}
              </div>
              {Array.from({ length: SLOTS_PER_DAY }, (_, s) => (
                <div key={s} className="contents" role="row">
                  <div role="rowheader" aria-label={hhmm(DAY_START + s * SLOT)} className="pe-1 text-end text-slate-500" style={{ fontSize: 10, lineHeight: "14px" }}>{s % 2 === 0 ? hhmm(DAY_START + s * SLOT) : ""}</div>
                  {Array.from({ length: DAYS }, (_, d) => {
                    const free = counts[d][s], meBusy = isBusy(myMask, d, s);
                    return (
                      <div key={d} role="gridcell" data-day={d} data-slot={s}
                        aria-label={`${dayName(d)} ${hhmm(DAY_START + s * SLOT)}: ${t("free.cellFree", { n: free, total })}`}
                        tabIndex={editing ? (d === 0 && s === 0 ? 0 : -1) : undefined} style={{ height: 13, margin: "0 1px 1px 0", touchAction: editing ? "none" : undefined }}
                        className={`${cellColor(free)} ${editing ? "cursor-pointer" : ""} ${editing && meBusy ? "ring-1 ring-inset ring-slate-500" : ""}`}
                        onPointerDown={(e) => { if (editing) { e.preventDefault(); paint(d, s, true); } }} />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <h3 className="mb-2 text-sm font-semibold"><AppIcon n="sparkles" /> {t("free.best")}</h3>
            {total < 2 ? <p className="text-sm text-slate-500">{t("free.addFriendFirst")}</p>
              : all.length === 0 ? <p className="text-sm text-slate-500">{t("free.noneAll")}</p>
              : (
                <ul className="space-y-1.5 text-sm">
                  {all.slice(0, 6).map((w) => (
                    <li key={`${w.day}-${w.start}`} className="rounded-lg bg-emerald-50 px-2 py-1.5 text-emerald-900">
                      <span className="font-medium">{fmtWin(w)}</span> · {t("free.everyone", { n: w.free, total })}
                    </li>
                  ))}
                </ul>
              )}
            {almost.length > 0 && (
              <ul className="mt-2 space-y-1.5 text-sm">
                {almost.slice(0, 3).map((w) => (
                  <li key={`a${w.day}-${w.start}`} className="rounded-lg bg-amber-50 px-2 py-1.5 text-amber-900">
                    {fmtWin(w)} · {t("free.almost", { n: w.free, total })} · {t("free.without", { name: w.who ? friends[w.who - 1]?.name : t("free.me") })}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <h3 className="mb-2 text-sm font-semibold"><AppIcon n="users" /> {t("free.friends")}</h3>
            <ul className="mb-2 flex flex-wrap gap-1.5">
              <li className="rounded-full bg-brand-50 px-2.5 py-1 text-xs text-brand-800">{t("free.me")}</li>
              {friends.map((f) => (
                <li key={f.key} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">
                  <span dir="auto">{f.name}</span>
                  <button type="button" aria-label={t("free.remove", { name: f.name })} className="text-slate-400 hover:text-red-600" onClick={() => setFriends((x) => x.filter((y) => y.key !== f.key))}><AppIcon n="x" /></button>
                </li>
              ))}
            </ul>
            {friends.length < MAX_FRIENDS && (
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void addLink(); }}>
                <Input aria-label={t("free.pasteLabel")} placeholder={t("free.paste")} value={paste} onChange={(e) => setPaste(e.target.value)} dir="ltr" className="min-w-0 flex-1" />
                <Button type="submit" disabled={!paste.trim()}>{t("free.add")}</Button>
              </form>
            )}
            {err && <div className="mt-2"><Alert tone="warn">{err}</Alert></div>}
          </Card>

          <Card>
            <h3 className="mb-2 text-sm font-semibold"><AppIcon n="link" /> {t("free.myLink")}</h3>
            <label className="mb-2 block text-xs text-slate-500">{t("free.myName")}
              <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} dir="auto" className="mt-1" />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void makeLink()}>{t("free.makeLink")}</Button>
              {link && <a className="inline-flex items-center rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-100" href={whatsappUrl(`${t("free.waText")} ${link}`)} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
            </div>
            {link && <Input readOnly dir="ltr" value={link} aria-label={t("free.myLink")} onFocus={(e) => e.target.select()} className="mt-2 text-xs" />}
          </Card>
        </div>
      </div>
    </div>
  );
}
