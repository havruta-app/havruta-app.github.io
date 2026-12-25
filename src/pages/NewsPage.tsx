/**
 * "About us" (#/news): what Havruta can do and what is new, as posts and short videos, like our Instagram but inside the
 * app. Only for looking: there are no copy, share or publish buttons. The files are made by scripts/news/build.mjs, and are
 * loaded only on this screen. Open to visitors too, before a code is chosen.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import data from "../news/posts.json";
import { fmtDate } from "../news/date";
import { useFocusTrap } from "../components/useFocusTrap";
import { AnimatedLogo } from "../components/fx";
import { AppIcon } from "../components/ui/AppIcons";
import { Alert } from "../components/ui";

type Post = { id: string; date: string; he: string; en: string; hook: string; text: string[]; slides: string[]; fresh?: boolean };
const POSTS: Post[] = data.posts; // the fresh ones come first (scripts/social-v2/site.mjs)
type Video = (typeof data.videos)[number];
const file = (n: string) => `./news/${n}`;
/** The viewer's own layout, here rather than in the first load's CSS: pictures on top on a phone, beside the text on a computer. */
const CSS = `.nv{height:100dvh}.nv-m{flex-shrink:0}.nv-l{display:none}.nv-a:disabled{display:none}
@media(min-width:640px){.nv{height:auto;max-height:92dvh}}
@media(min-width:768px){.nv{flex-direction:row;overflow:hidden}.nv-m{width:min(56%,calc(92dvh*.8))}.nv-t{overflow-y:auto}.nv-s{display:none}.nv-l{display:block}}`;
/** Wide screens: the first post takes four tiles, the earlier ones are smaller. */
const GRID = "@media(min-width:640px){.news-lead{grid-column:span 2;grid-row:span 2}.news-old{grid-template-columns:repeat(5,minmax(0,1fr))}}";
/** The pictures' own background, the same in light and dark. */
const NAVY = "#17304f";
const INSTAGRAM = "https://www.instagram.com/havrutaapp/";

export function NewsPage() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "en" ? "en" : "he";
  const [open, setOpen] = useState<{ kind: "post" | "video"; i: number } | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const f = () => setOnline(navigator.onLine);
    addEventListener("online", f); addEventListener("offline", f);
    return () => { removeEventListener("online", f); removeEventListener("offline", f); };
  }, []);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-center gap-4">
        <AnimatedLogo size={76} animate={false} className="shrink-0" />
        <div className="min-w-0 space-y-1">
          <h1 className="text-2xl font-extrabold text-slate-900">{t("news.title")}</h1>
          <p className="text-sm leading-relaxed text-slate-600">{t("news.bio")}</p>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <a href="#/about" className="font-medium text-brand-700 hover:underline">{t("news.what")}</a>
            <a href={INSTAGRAM} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 hover:underline">{t("news.instagram")}</a>
          </p>
        </div>
      </header>
      <style>{GRID}</style>
      {!online && <Alert tone="info">{t("news.offline")}</Alert>}
      {lang === "en" && <p className="text-sm text-slate-500">{t("news.hebrewOnly")}</p>}

      <section aria-labelledby="news-videos" className="space-y-3">
        <h2 id="news-videos" className="font-bold text-slate-900">{t("news.videos")}</h2>
        <ul className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:thin]">
          {data.videos.map((v, i) => (
            <li key={v.id} className="w-20 shrink-0">
              <button type="button" data-news-video={v.id} onClick={() => setOpen({ kind: "video", i })} className="w-full space-y-1.5 text-center">
                <span className="mx-auto block rounded-full border-2 border-brand-600 p-0.5 transition hover:scale-105" style={{ width: 72, height: 72 }}>
                  <img src={file(`v${v.id}-s.webp`)} alt="" loading="lazy" draggable={false} className="h-full w-full rounded-full object-cover" />
                </span>
                <span className="block text-xs leading-tight text-slate-700">{v[lang]}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="news-fresh" className="space-y-3">
        <h2 id="news-fresh" className="font-bold text-slate-900">{t("news.fresh")}</h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {POSTS.map((p, i) => p.fresh && (
            <li key={p.id} className={i ? "" : "news-lead"}><Tile post={p} big={!i} label={p[lang]} onOpen={() => setOpen({ kind: "post", i })} /></li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="news-posts" className="space-y-3">
        <h2 id="news-posts" className="font-bold text-slate-900">{t("news.earlier")}</h2>
        <ul className="news-old grid grid-cols-3 gap-2">
          {POSTS.map((p, i) => !p.fresh && <li key={p.id}><Tile post={p} label={p[lang]} onOpen={() => setOpen({ kind: "post", i })} /></li>)}
        </ul>
      </section>

      {open && <Viewer key={open.kind} kind={open.kind} start={open.i} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Tile({ post, big, label, onOpen }: { post: Post; big?: boolean; label: string; onOpen: () => void }) {
  return (
    <button type="button" data-news-post={post.id} aria-label={label} onClick={onOpen}
      className="relative block h-full w-full overflow-hidden rounded-2xl shadow-sm transition hover:-translate-y-0.5 hover:shadow-md" style={{ aspectRatio: "4/5", background: NAVY }}>
      <img src={file(`p${post.id}-${big ? 1 : "s"}.webp`)} alt="" loading="lazy" draggable={false} className="h-full w-full object-cover" />
    </button>
  );
}

function Viewer({ kind, start, onClose }: { kind: "post" | "video"; start: number; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "en" ? "en" : "he";
  const [i, setI] = useState(start);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, true, onClose);
  useEffect(() => {
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = was; };
  }, []);
  const list: (Post | Video)[] = kind === "post" ? POSTS : data.videos;
  const item = list[i];
  const step = (d: number) => setI((x) => Math.min(list.length - 1, Math.max(0, x + d)));
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center sm:p-4" style={{ background: "rgb(15 23 42 / .72)" }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={item[lang]} tabIndex={-1} data-news-open={item.id}
        className="nv relative flex w-full max-w-4xl flex-col overflow-y-auto bg-white shadow-xl sm:rounded-2xl">
        <style>{CSS}</style>
        {/* One close button: the same corner in both layouts. */}
        <button type="button" onClick={onClose} aria-label={t("common.close")} className="absolute end-1.5 top-1.5 z-10 flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><AppIcon n="x" /></button>
        <h2 className="nv-s shrink-0 py-4 ps-4 pe-14 font-bold text-slate-900">{item[lang]}</h2>
        <div className="nv-m">
          {kind === "post" ? <Slides key={item.id} post={item as Post} /> : <Clip key={item.id} video={item as Video} onEnded={() => step(1)} />}
        </div>
        <div className="nv-t flex min-w-0 flex-1 flex-col gap-3 p-4">
          <h2 className="nv-l pe-10 text-lg font-bold text-slate-900">{item[lang]}</h2>
          <div dir="rtl" lang="he" className="space-y-3 text-sm leading-relaxed text-slate-700">
            <p className="font-medium text-slate-900">{item.hook}</p>
            <ul className="space-y-1.5">{item.text.map((x) => <li key={x} className="flex gap-2"><AppIcon n="check" className="mt-1 shrink-0 text-emerald-600" /><span>{x}</span></li>)}</ul>
          </div>
          <p className="text-xs text-slate-500">{fmtDate(item.date, i18n.language)}</p>
          <div className="mt-auto flex justify-between gap-2 border-t border-slate-100 pt-3" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
            <button type="button" disabled={!i} onClick={() => step(-1)} className="min-h-11 rounded-lg px-3 text-sm font-medium text-brand-700 hover:bg-slate-100 disabled:opacity-40">{t(`news.prev.${kind}`)}</button>
            <button type="button" disabled={i === list.length - 1} onClick={() => step(1)} className="min-h-11 rounded-lg px-3 text-sm font-medium text-brand-700 hover:bg-slate-100 disabled:opacity-40">{t(`news.next.${kind}`)}</button>
          </div>
        </div>
      </div>
    </div>, document.body);
}

/** The pictures of a post: swipe, arrows, the keyboard's arrows or the dots. They read right to left, being in Hebrew. */
function Slides({ post }: { post: Post }) {
  const { t } = useTranslation();
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const n = post.slides.length;
  const to = (x: number) => {
    const el = strip.current;
    if (el && x >= 0 && x < n) el.scrollTo({ left: -x * el.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const arrow = "nv-a absolute top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white text-slate-800 shadow-md";
  return (
    <div dir="rtl" className="relative" style={{ background: NAVY }} onKeyDown={(e) => { if (e.key === "ArrowLeft") to(at + 1); else if (e.key === "ArrowRight") to(at - 1); }}>
      <div ref={strip} tabIndex={0} role="group" aria-label={t("news.pictures")} className="flex snap-x snap-mandatory overflow-x-auto outline-none [scrollbar-width:none]"
        onScroll={(e) => setAt(Math.round(Math.abs(e.currentTarget.scrollLeft) / e.currentTarget.clientWidth))}>
        {post.slides.map((alt, i) => (
          <img key={i} src={file(`p${post.id}-${i + 1}.webp`)} alt={alt} lang="he" width={1080} height={1350} draggable={false}
            loading={Math.abs(i - at) < 2 ? "eager" : "lazy"} className="w-full shrink-0 snap-start" style={{ height: "auto" }} />
        ))}
      </div>
      <button type="button" disabled={!at} onClick={() => to(at - 1)} aria-label={t("news.prevPicture")} className={`${arrow} start-2`}><span className="flex" style={{ rotate: "-90deg" }}><AppIcon n="chevron" /></span></button>
      <button type="button" disabled={at === n - 1} onClick={() => to(at + 1)} aria-label={t("news.nextPicture")} className={`${arrow} end-2`}><span className="flex" style={{ rotate: "90deg" }}><AppIcon n="chevron" /></span></button>
      <p className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center gap-1.5" aria-hidden>
        {post.slides.map((_, i) => <span key={i} className="h-1.5 rounded-full transition-all" style={{ width: i === at ? 16 : 6, background: i === at ? "#fff" : "rgb(255 255 255 / .5)", boxShadow: "0 0 3px rgb(0 0 0 / .5)" }} />)}
      </p>
      <span className="sr-only" role="status">{t("news.pictureOf", { at: at + 1, n })}</span>
    </div>
  );
}

/** Opened by a tap, so it may start with sound; the words are also written in the picture. */
function Clip({ video, onEnded }: { video: Video; onEnded: () => void }) {
  return (
    <video src={file(`v${video.id}.mp4`)} poster={file(`v${video.id}-s.webp`)} aria-label={video.hook} controls autoPlay playsInline preload="metadata"
      controlsList="nodownload noremoteplayback" disablePictureInPicture onEnded={onEnded}
      className="mx-auto block w-full object-contain" style={{ background: NAVY, aspectRatio: "9/16", maxHeight: "min(92dvh, 100dvh - 11rem)" }} />
  );
}
