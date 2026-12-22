/**
 * The teacher's side of the live queue and the pulse. This tab is the "server": it holds the session (in
 * sessionStorage, gone when the tab closes) and sends students the current state. Students' names stay here.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import QRCode from "qrcode";
import type { Course } from "../db/db";
import { isDemo } from "../demo/mode";
import { courseName } from "../courses/prefs";
import { badLocation, safeHref } from "../lib/safe";
import { avgMinutes, callNext, endQueue, finishNow, liveUrl, newNonce, newPulse, newQueue, newSession, openChannel, paceCounts, PACES, pulseMsg, pulseView, queueMsg, queueView, removeFrom, type Channel, type LiveSecret, type LiveType, type PulseState, type QueueState } from "../staff/live";
import { useFocusTrap } from "./useFocusTrap";
import { toast } from "./fx";
import { Alert, Button, Card, Field, Input } from "./ui";
import { AppIcon, IconBadge } from "./ui/AppIcons";

const endPulse = (s: PulseState): PulseState => ({ ...s, ended: true });
type Live<S> = { secret: LiveSecret; state: S };
function useHost<S extends { ended: boolean }>(courseId: string, type: LiveType, onMsg: (s: S, m: Record<string, unknown>, pk: string, now: number) => S, view: (s: S) => object, finish: (s: S) => S) {
  const key = `havruta.live.${isDemo() ? "demo." : ""}${type}.${courseId}`;
  const [live, setLive] = useState<Live<S> | null>(() => { try { return JSON.parse(sessionStorage.getItem(key) ?? "null") as Live<S> | null; } catch { return null; } });
  const [ok, setOk] = useState<boolean | null>(null);
  const ref = useRef(live), ch = useRef<Channel | null>(null), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), last = useRef(0);
  const fns = useRef({ onMsg, view, finish });
  fns.current = { onMsg, view, finish };

  const put = useCallback((l: Live<S> | null) => {
    ref.current = l; setLive(l);
    try { if (l) sessionStorage.setItem(key, JSON.stringify(l)); else sessionStorage.removeItem(key); } catch { /* private mode: lives in memory */ }
  }, [key]);
  const send = useCallback(async () => {
    clearTimeout(timer.current); timer.current = undefined; last.current = Date.now();
    if (ref.current && ch.current) setOk(await ch.current.send({ ...fns.current.view(ref.current.state), n: Date.now() }).catch(() => false));
  }, []);
  // Several joins at once go out as one message: relays limit how often one key may write.
  const soon = useCallback(() => { timer.current ??= setTimeout(() => void send(), Math.max(250, 1500 - (Date.now() - last.current))); }, [send]);
  const change = useCallback((fn: (s: S) => S) => {
    const cur = ref.current;
    if (!cur) return;
    const state = fn(cur.state);
    if (state !== cur.state) { put({ ...cur, state }); soon(); }
  }, [put, soon]);

  const id = live?.secret.id;
  useEffect(() => {
    if (!id || !ref.current) return;
    let dead = false;
    void openChannel(ref.current.secret, ref.current.secret.sk, (m, pk) => { if (m.t !== "hello") change((s) => fns.current.onMsg(s, m, pk, Date.now())); soon(); /* also after a repeat: the student missed the last answer */ })
      .then((c) => { if (dead) c.close(); else { ch.current = c; void send(); } }, () => setOk(false));
    const beat = setInterval(() => void send(), 25_000);
    return () => { dead = true; clearInterval(beat); clearTimeout(timer.current); timer.current = undefined; ch.current?.close(); ch.current = null; };
  }, [id, change, send, soon]);

  return {
    live, ok, change,
    start: (state: S) => put({ secret: newSession(type, isDemo()), state }),
    end: async () => { const cur = ref.current; if (!cur) return; put({ ...cur, state: fns.current.finish(cur.state) }); await send(); },
    clear: () => put(null),
  };
}

function Share({ url, title }: { url: string; title: string }) {
  const { t } = useTranslation();
  const [qr, setQr] = useState("");
  const [big, setBig] = useState(false);
  useEffect(() => { void QRCode.toDataURL(url, { margin: 1, width: 900, errorCorrectionLevel: "M" }).then(setQr, () => {}); }, [url]);
  return (
    <div className="flex flex-col items-center gap-2 self-start rounded-xl bg-slate-50 p-3">
      {qr && <img src={qr} alt={t("live.qrAlt")} className="w-44 rounded-lg" />}
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={() => setBig(true)}><AppIcon n="monitor" /> {t("live.project")}</Button>
        <Button variant="subtle" onClick={() => void navigator.clipboard.writeText(url).then(() => toast(t("live.copied")), () => {})}><AppIcon n="link" /> {t("live.copyLink")}</Button>
      </div>
      <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs text-brand-700 hover:underline">{t("live.openStudent")}</a>
      {big && <Projector qr={qr} title={title} onClose={() => setBig(false)} />}
    </div>
  );
}
function Projector({ qr, title, onClose }: { qr: string; title: string; onClose: () => void }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  return createPortal(
    <div ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-white p-4 text-center">
      <h2 className="text-2xl font-extrabold text-slate-900" dir="auto">{title}</h2>
      <img src={qr} alt={t("live.qrAlt")} style={{ width: "min(80vw, 62dvh)" }} className="rounded-xl" />
      <p className="text-lg text-slate-600">{t("live.scan")}</p>
      <Button variant="subtle" onClick={onClose}><AppIcon n="x" /> {t("common.close")}</Button>
    </div>, document.body);
}
function Status({ ok, demo }: { ok: boolean | null; demo: boolean }) {
  const { t } = useTranslation();
  return demo ? <Alert tone="info">{t("live.demo")}</Alert> : ok === false ? <Alert tone="warn">{t("live.offline")}</Alert> : null;
}

const fakePk = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");

export function QueueHost({ course }: { course: Course }) {
  const { t } = useTranslation();
  const h = useHost<QueueState>(course.id, "queue", queueMsg, queueView, endQueue);
  const [title, setTitle] = useState(() => t("live.queueName", { course: courseName(course) }));
  const [room, setRoom] = useState("");
  const [max, setMax] = useState(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 10_000); return () => clearInterval(i); }, []);
  const s = h.live?.state;
  const badRoom = badLocation(room);

  if (!h.live || !s) return (
    <Card className="space-y-3">
      <h3 className="font-bold text-slate-900"><AppIcon n="hand" /> {t("live.queue")}</h3>
      <p className="text-sm text-slate-600">{t("live.queueIntro")}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t("live.sessionTitle")}><Input value={title} maxLength={100} dir="auto" onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label={t("live.room")} hint={badRoom ? <span className="text-red-700">{t("live.badRoom")}</span> : t("live.roomHint")}><Input value={room} maxLength={500} dir="auto" placeholder="https://zoom.us/j/…" onChange={(e) => setRoom(e.target.value)} /></Field>
        <Field label={t("live.max")}><Input type="number" min={0} max={200} dir="ltr" value={max} onChange={(e) => setMax(Math.max(0, Math.min(200, Math.round(e.target.valueAsNumber) || 0)))} /></Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={!title.trim() || badRoom} onClick={() => {
          let q = newQueue(title.trim(), room.trim(), max);
          if (isDemo()) for (const [i, x] of (t("live.demoStudents", { returnObjects: true }) as { name: string; q: string }[]).entries()) q = queueMsg(q, { t: "join", j: newNonce(), ...x }, fakePk(), Date.now() - (3 - i) * 120_000);
          h.start(q);
        }}><AppIcon n="play" /> {t("live.open")}</Button>
        <Button variant="subtle" onClick={async () => {
          const { createGroup, inviteLink } = await import("../social/groups");
          setRoom(inviteLink(await createGroup(title.trim() || courseName(course), course.courseHash)));
        }}><AppIcon n="video" /> {t("live.makeRoom")}</Button>
      </div>
      <p className="text-xs text-slate-500">{t("live.keepOpen")}</p>
    </Card>
  );
  const url = liveUrl(h.live.secret);
  if (s.ended) return (
    <Card className="space-y-3 text-center"><IconBadge n="flag" tone="mint" size={56} /><p className="font-semibold">{t("live.endedHost", { count: s.served })}</p><Button onClick={h.clear}>{t("live.newOne")}</Button></Card>);
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center gap-2"><h3 className="min-w-0 break-words font-bold text-slate-900" dir="auto"><AppIcon n="hand" /> {s.title}</h3>
        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs text-emerald-800">{t("live.waiting", { count: s.list.length })}</span>
        <span className="text-xs text-slate-500">{t("live.served", { count: s.served })} · {t("live.avg", { count: avgMinutes(s) })}</span></div>
      <Status ok={h.ok} demo={h.live.secret.demo} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-3">
          {s.now && <div className="space-y-2 rounded-xl bg-brand-50 p-3" data-testid="queue-now">
            <p className="text-xs text-slate-600">{t("live.nowWith", { count: Math.max(0, Math.floor((now - s.now.calledAt) / 60_000)) })}</p>
            <p className="break-words text-lg font-bold text-slate-900" dir="auto">{s.now.name}</p>{s.now.q && <p className="break-words text-sm text-slate-700" dir="auto">{s.now.q}</p>}
            <Button variant="subtle" onClick={() => h.change((x) => finishNow(x, Date.now()))}><AppIcon n="check" /> {t("live.done")}</Button></div>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!s.list.length} onClick={() => h.change((x) => callNext(x, Date.now()))}><AppIcon n="megaphone" /> {t("live.next")}</Button>
            <Button variant="subtle" aria-pressed={s.paused} onClick={() => h.change((x) => ({ ...x, paused: !x.paused }))}>{s.paused ? <><AppIcon n="play" /> {t("live.resume")}</> : <><AppIcon n="pause" /> {t("live.pause")}</>}</Button>
            {safeHref(s.room) && <a href={safeHref(s.room)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center px-2 text-sm text-brand-700 hover:underline"><AppIcon n="video" /> {t("live.enterRoom")}</a>}
            {h.live.secret.demo && <Button variant="ghost" onClick={() => h.change((x) => queueMsg(x, { t: "join", j: newNonce(), name: t("live.demoName", { n: x.served + x.list.length + 1 }), q: "" }, fakePk(), Date.now()))}><AppIcon n="plus" /> {t("live.demoAdd")}</Button>}
          </div>
          {!s.list.length ? <p className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">{t("live.emptyQueue")}</p> : (
            <ol className="divide-y divide-slate-100" aria-label={t("live.queue")}>{s.list.map((w, i) => (
              <li key={w.tok} className="flex items-center gap-3 py-2"><span className="w-6 shrink-0 text-center text-sm font-bold text-slate-500">{i + 1}</span>
                <span className="min-w-0 flex-1 break-words"><b className="block text-sm text-slate-900" dir="auto">{w.name}</b>{w.q && <span className="block text-sm text-slate-600" dir="auto">{w.q}</span>}</span>
                <button type="button" aria-label={t("live.removeOne", { name: w.name })} className="min-h-9 min-w-9 text-slate-500 hover:text-red-700" onClick={() => h.change((x) => removeFrom(x, w.tok))}><AppIcon n="x" /></button></li>))}</ol>)}
          <button type="button" className="min-h-9 text-sm text-red-700 hover:underline" onClick={() => { if (confirm(t("live.confirmEnd"))) void h.end(); }}><AppIcon n="stop" /> {t("live.end")}</button>
        </div>
        <Share url={url} title={s.title} />
      </div>
    </Card>
  );
}

const PACE_LOOK = { fast: "fill-amber-500", ok: "fill-emerald-600", slow: "fill-sky-600" } as const;
export function PulseHost({ course }: { course: Course }) {
  const { t } = useTranslation();
  const h = useHost<PulseState>(course.id, "pulse", pulseMsg, pulseView, endPulse);
  const s = h.live?.state, demo = isDemo();
  // Demo mode: an invented class answers over a few seconds.
  const change = h.change, running = !!s && !s.ended;
  useEffect(() => {
    if (!demo || !running) return;
    const topics = t("live.demoTopics", { returnObjects: true }) as string[];
    let i = 0;
    const iv = setInterval(() => {
      if (i >= 14) { clearInterval(iv); return; }
      const k = i++;
      change((x) => (Object.keys(x.votes).length >= 14 ? x : pulseMsg(x, { t: "vote", pace: (["ok", "fast", "ok", "ok", "slow", "fast", "ok"] as const)[k % 7], topic: k % 3 === 0 ? topics[(k / 3) % topics.length] : "" }, fakePk(), Date.now())));
    }, 600);
    return () => clearInterval(iv);
  }, [demo, running, change, t]);

  if (!h.live || !s) return (
    <Card className="space-y-3"><h3 className="font-bold text-slate-900"><AppIcon n="pulse" /> {t("live.pulse")}</h3><p className="text-sm text-slate-600">{t("live.pulseIntro")}</p>
      <Button onClick={() => h.start(newPulse(courseName(course)))}><AppIcon n="play" /> {t("live.startPulse")}</Button><p className="text-xs text-slate-500">{t("live.keepOpen")}</p></Card>);
  const c = paceCounts(s), n = c.fast + c.ok + c.slow, peak = Math.max(1, c.fast, c.ok, c.slow);
  const topics = Object.values(s.votes).filter((v) => v.topic).sort((a, b) => b.at - a.at);
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center gap-2"><h3 className="min-w-0 break-words font-bold text-slate-900" dir="auto"><AppIcon n="pulse" /> {s.title}</h3>
        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs text-emerald-800" aria-live="polite" data-testid="pulse-count">{t("live.votes", { count: n })}</span></div>
      <Status ok={h.ok} demo={h.live.secret.demo} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <svg viewBox="0 0 330 170" className="mx-auto w-full max-w-lg" role="img" direction="ltr" aria-label={PACES.map((p) => `${t(`live.pace.${p}`)}: ${c[p]}`).join(", ")}>
            {PACES.map((p, i) => { const bar = (c[p] / peak) * 105; return (
              <g key={p}><rect x={i * 110 + 20} y={130 - bar} width={70} height={Math.max(2, bar)} rx={6} className={PACE_LOOK[p]} style={{ transition: "y .4s, height .4s" }} />
                <text x={i * 110 + 55} y={122 - bar} textAnchor="middle" className="fill-slate-700 text-sm font-bold">{c[p]}{n ? ` · ${Math.round((c[p] / n) * 100)}%` : ""}</text>
                <text x={i * 110 + 55} y={152} textAnchor="middle" className="fill-slate-700 text-xs">{t(`live.pace.${p}`)}</text></g>); })}
          </svg>
          <div className="space-y-2"><p className="text-sm font-semibold text-slate-700">{t("live.unclear")}</p>
            {!topics.length ? <p className="text-sm text-slate-500">{t("live.noTopics")}</p> : <ul className="flex max-h-56 flex-wrap gap-2 overflow-y-auto">{topics.map((v, i) => <li key={`${v.at}-${i}`} className="max-w-full break-words rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-800" dir="auto">{v.topic}</li>)}</ul>}</div>
          {s.ended ? <Button onClick={h.clear}>{t("live.newPulse")}</Button> : <Button variant="subtle" onClick={() => void h.end()}><AppIcon n="stop" /> {t("live.endPulse")}</Button>}
        </div>
        {!s.ended && <Share url={liveUrl(h.live.secret)} title={t("live.pulseQuestion")} />}
      </div>
    </Card>
  );
}
