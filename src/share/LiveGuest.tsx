/** #/s/q/… and #/s/p/…: a student joins the office-hours queue or answers the pulse. No account, no PIN; a throwaway key per session. */
import { useEffect, useRef, useState } from "react";
import { generateSecretKey } from "nostr-tools";
import { useTranslation } from "react-i18next";
import { b64url } from "./codec";
import { cleanPulseView, cleanQueueView, newNonce, openChannel, PACES, parseLiveRef, tokenOf, type Channel, type LiveRef, type Pace, type PulseView, type QueueView } from "../staff/live";
import { safeHref } from "../lib/safe";
import { Alert, Button, Card, Field, Input } from "../components/ui";
import { go } from "../components/hooks";
import { RoomLink } from "../components/RoomLink";
import { AppIcon, IconBadge, type IconName } from "../components/ui/AppIcons";

const read = <T,>(s: Storage, k: string): T | null => { try { return JSON.parse(s.getItem(k) ?? "null") as T | null; } catch { return null; } };
const write = (s: Storage, k: string, v: unknown) => { try { s.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

/** The teacher's latest state, and a way to answer. Only messages signed with the key in the link count, newest first. */
function useLive<V>(live: LiveRef, clean: (m: Record<string, unknown>) => V | null) {
  const [view, setView] = useState<V | null>(null);
  const [me, setMe] = useState("");
  const [fail, setFail] = useState(false);
  const [away, setAway] = useState(false);
  const ch = useRef<Channel | null>(null), last = useRef(0), heard = useRef(0);
  useEffect(() => {
    let dead = false;
    const k = `havruta.guest.${live.id}`;
    // The pulse keeps its key with the "voted" mark, so a second tab is the same person.
    const store = live.type === "pulse" ? localStorage : sessionStorage;
    const sk = read<string>(store, k) ?? b64url.encode(generateSecretKey());
    write(store, k, sk);
    void openChannel(live, sk, (m, from) => {
      const n = Number(m.n) || 0;
      if (from !== live.host || n < last.current) return;
      const v = clean(m);
      if (v) { last.current = n; heard.current = Date.now(); setAway(false); setView(v); }
    }).then((c) => { if (dead) { c.close(); return; } ch.current = c; setMe(c.me); void c.send({ t: "hello" }).then((ok) => !dead && setFail(!ok)); }, () => !dead && setFail(true));
    // The teacher's tab speaks at least once a minute, even in the background.
    const watch = setInterval(() => setAway(heard.current > 0 && Date.now() - heard.current > 150_000), 10_000);
    const back = () => { if (document.visibilityState === "visible") void ch.current?.send({ t: "hello" }); };
    document.addEventListener("visibilitychange", back);
    addEventListener("online", back);
    return () => { dead = true; clearInterval(watch); document.removeEventListener("visibilitychange", back); removeEventListener("online", back); ch.current?.close(); ch.current = null; };
  }, [live, clean]);
  return { view, me, fail, away, send: (m: unknown) => ch.current?.send(m) ?? Promise.resolve(false) };
}

export default function LiveGuest({ kind, refStr }: { kind: string; refStr: string }) {
  const { t } = useTranslation();
  const [live] = useState(() => parseLiveRef(kind, refStr));
  if (!live) return <div className="mx-auto max-w-md space-y-3"><Alert tone="error">{t("shared.errBad")}</Alert><Button variant="subtle" onClick={() => go("about")}>{t("shared.whatIs")}</Button></div>;
  return <div className="mx-auto max-w-md space-y-4 pb-10">{live.type === "queue" ? <QueueGuest live={live} /> : <PulseGuest live={live} />}
    <p className="text-center text-xs text-slate-500">{t("liveGuest.privacy")}</p></div>;
}

let audio: AudioContext | null = null;
/** Browsers allow sound only after a tap, so it is prepared when the student joins. */
const armSound = () => { try { audio ??= new AudioContext(); void audio.resume(); } catch { /* no sound */ } };
function chime() {
  navigator.vibrate?.([200, 100, 200]);
  if (!audio) return;
  for (const [i, f] of [660, 880, 1100].entries()) {
    const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + i * 0.18;
    o.frequency.value = f; g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.2, at + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
    o.connect(g).connect(audio.destination); o.start(at); o.stop(at + 0.45);
  }
}

type Mine = { name: string; q: string; j: string; joined: boolean; seen: boolean; done: boolean; leaving?: string };
function QueueGuest({ live }: { live: LiveRef }) {
  const { t } = useTranslation();
  const { view, me, fail, away, send } = useLive<QueueView>(live, cleanQueueView);
  const key = `havruta.guest.q.${live.id}`;
  const [mine, setMine] = useState<Mine>(() => read<Mine>(sessionStorage, key) ?? { name: "", q: "", j: "", joined: false, seen: false, done: false });
  useEffect(() => write(sessionStorage, key, mine), [key, mine]);
  const tok = me && mine.joined ? tokenOf(me, mine.j) : "";
  const place = view && tok ? view.order.indexOf(tok) + 1 : 0, called = !!view && !!tok && view.now === tok;
  const active = mine.joined && !mine.done && !view?.ended;
  const full = active && !place && !called && !!view?.full.includes(tok);
  const leaving = !!mine.leaving && !!view?.order.includes(tokenOf(me, mine.leaving));

  // Seen in the queue and no longer there: the turn is over (or the teacher removed them). Never rejoin by itself.
  useEffect(() => {
    if (!mine.joined || mine.done || !view) return;
    if (place || called) { if (!mine.seen) setMine((m) => ({ ...m, seen: true })); }
    else if (mine.seen) setMine((m) => ({ ...m, done: true }));
  }, [view, place, called, mine]);
  // Messages can get lost, so ask again until the queue answers; afterwards just check that the teacher is still there.
  const asking = active && !place && !called && !mine.seen;
  useEffect(() => {
    if (view?.ended || !me) return;
    const say = () => void send(leaving ? { t: "leave", j: mine.leaving } : asking ? { t: "join", j: mine.j, name: mine.name, q: mine.q } : { t: "hello" });
    if (asking || leaving) say();
    const i = setInterval(say, !view ? 8000 : leaving ? 5000 : asking ? (full || view.paused ? 15_000 : 6000) : 45_000);
    return () => clearInterval(i);
  }, [asking, leaving, full, mine.j, me, !!view, view?.ended, view?.paused]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!called) return;
    chime();
    const old = document.title; document.title = `(!) ${t("liveGuest.yourTurn")}`;
    return () => { document.title = old; };
  }, [called]); // eslint-disable-line react-hooks/exhaustive-deps

  const room = view?.room ? safeHref(view.room) : undefined;
  if (view?.ended && !called) return <Card className="space-y-2 text-center"><IconBadge n="flag" tone="mint" size={56} /><p className="font-semibold">{t("liveGuest.ended")}</p></Card>;
  return (
    <>
      <h1 className="break-words text-center text-2xl font-extrabold text-brand-800" dir="auto"><AppIcon n="hand" /> {view?.title || t("live.queue")}</h1>
      {!view && <Alert tone={fail ? "warn" : "info"}>{t(fail ? "liveGuest.noNet" : "liveGuest.connecting")}</Alert>}
      {view && away && <Alert tone="warn">{t("liveGuest.away")}</Alert>}
      {called ? (
        <Card className="space-y-3 text-center ring-2 ring-emerald-600"><IconBadge n="bell" tone="mint" size={56} className="animate-float" />
          <p className="text-2xl font-extrabold text-emerald-800" role="alert">{t("liveGuest.yourTurn")}</p>
          {room ? <RoomLink room={room} className="inline-flex min-h-11 items-center rounded-lg bg-brand-700 px-4 font-semibold text-white hover:bg-brand-800"><AppIcon n="video" /> {t("live.enterRoom")}</RoomLink> : view.room ? <p className="break-words font-medium" dir="auto"><AppIcon n="place" /> {view.room}</p> : <p className="text-sm text-slate-600">{t("liveGuest.goIn")}</p>}
        </Card>
      ) : active ? (
        <Card className="space-y-3 text-center" >{place ? <div aria-live="polite" data-testid="queue-place">
          <p className="text-sm text-slate-600">{t("liveGuest.place")}</p><p className="text-6xl font-extrabold tabular-nums text-brand-800">{place}</p>
          <p className="text-sm text-slate-600">{t("liveGuest.eta", { count: Math.max(1, (place - (view!.now ? 0 : 1)) * view!.avg) })}</p></div> : <p aria-live="polite">{t(view?.paused ? "liveGuest.pausedWait" : full ? "liveGuest.fullWait" : "liveGuest.joining")}</p>}
          <p className="text-xs text-slate-500">{t("liveGuest.stay")}</p>
          <Button variant="subtle" onClick={() => { void send({ t: "leave", j: mine.j }); setMine((m) => ({ ...m, joined: false, seen: false, leaving: m.j })); }}>{t("liveGuest.leave")}</Button></Card>
      ) : (
        <Card className="space-y-3">
          {mine.done && <Alert tone="success">{t("liveGuest.finished")}</Alert>}
          {view && <p className="text-center text-sm text-slate-600">{t("live.waiting", { count: view.order.length })}</p>}
          {view?.paused ? <p className="text-center font-medium"><AppIcon n="pause" /> {t("liveGuest.paused")}</p> : (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!mine.name.trim()) return; armSound(); setMine((m) => ({ name: m.name.trim(), q: m.q.trim(), j: newNonce(), joined: true, seen: false, done: false })); }}>
              <Field label={t("liveGuest.name")}><Input required maxLength={40} dir="auto" value={mine.name} autoComplete="given-name" onChange={(e) => setMine({ ...mine, name: e.target.value })} /></Field>
              <Field label={t("liveGuest.question")}><Input maxLength={200} dir="auto" value={mine.q} onChange={(e) => setMine({ ...mine, q: e.target.value })} /></Field>
              <Button type="submit" className="w-full" disabled={!view || !mine.name.trim()}>{t("liveGuest.join")}</Button></form>)}
        </Card>
      )}
    </>
  );
}

const LOOK: Record<Pace, IconName> = { fast: "fast", ok: "thumb", slow: "hourglass" };
function PulseGuest({ live }: { live: LiveRef }) {
  const { t } = useTranslation();
  const { view, me, fail, away, send } = useLive<PulseView>(live, cleanPulseView);
  const key = `havruta.pulse.${live.id}`;
  const [vote, setVote] = useState<{ pace: Pace; topic: string; ok?: boolean } | null>(() => read(localStorage, key));
  const [pace, setPace] = useState<Pace | null>(null);
  const [topic, setTopic] = useState("");
  const got = !!vote && (!!vote.ok || (!!me && !!view?.got.includes(me.slice(0, 10))));
  useEffect(() => { if (vote) write(localStorage, key, { ...vote, ok: got }); }, [vote, got, key]);
  const ended = !!view?.ended;
  useEffect(() => {
    if (got || ended || !me) return;
    const say = () => void send(vote ? { t: "vote", pace: vote.pace, topic: vote.topic } : { t: "hello" });
    if (vote) say();
    const i = setInterval(say, vote ? 6000 : view ? 45_000 : 8000);
    return () => clearInterval(i);
  }, [vote, got, ended, me, !!view]); // eslint-disable-line react-hooks/exhaustive-deps

  if (vote) return <Card className="space-y-2 text-center"><p className="text-5xl" aria-hidden>{got ? <AppIcon n="heart" /> : ended ? <AppIcon n="hourglass" /> : <AppIcon n="send" />}</p><p className="text-lg font-bold" aria-live="polite">{t(got ? "liveGuest.thanks" : ended ? "liveGuest.pulseEnded" : "liveGuest.sending")}</p></Card>;
  if (ended) return <Card className="space-y-2 text-center"><IconBadge n="hourglass" tone="slate" size={56} /><p className="font-semibold">{t("liveGuest.pulseEnded")}</p></Card>;
  return (
    <>
      {view?.title && <p className="text-center text-sm text-slate-600" dir="auto">{view.title}</p>}
      <h1 className="text-center text-2xl font-extrabold text-brand-800">{t("live.pulseQuestion")}</h1>
      {!view && <Alert tone={fail ? "warn" : "info"}>{t(fail ? "liveGuest.noNet" : "liveGuest.connecting")}</Alert>}
      {view && away && <Alert tone="warn">{t("liveGuest.away")}</Alert>}
      <Card className="space-y-4">
        <div className="grid grid-cols-3 gap-2" role="group" aria-label={t("live.pulseQuestion")}>{PACES.map((p) => (
          <button key={p} type="button" aria-pressed={pace === p} onClick={() => setPace(p)} className={`flex min-h-24 flex-col items-center justify-center gap-1 rounded-xl border-2 p-2 text-sm font-semibold ${pace === p ? "border-brand-700 bg-brand-50 text-brand-800" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}><span className="text-3xl" aria-hidden><AppIcon n={LOOK[p]} /></span>{t(`live.pace.${p}`)}</button>))}</div>
        <Field label={t("liveGuest.unclear")}><Input maxLength={120} dir="auto" value={topic} onChange={(e) => setTopic(e.target.value)} /></Field>
        <Button className="w-full" disabled={!pace || !view} onClick={() => pace && setVote({ pace, topic: topic.trim() })}>{t("liveGuest.send")}</Button>
      </Card>
    </>
  );
}
