/**
 * The two study partners with a feeling: the same picture, and a ring, a small movement and a corner mark that say
 * how things stand. Decoration only (hidden from screen readers): the words beside it carry the meaning.
 *
 * A picture of its own for a mood is optional: drop `havruta-duo-<mood>.webp` into public/assets and the next build
 * uses it. The list (__DUO_ART__) is made at build time, so a missing file is never asked for and never logs an error.
 */
import { useState, type ReactNode } from "react";
import { AppIcon } from "./AppIcons";
import "./duo.css";

export type DuoMood = "welcome" | "celebrate" | "focus" | "thinking" | "sleepy" | "oops";
const SIZE = { sm: 36, md: 52, lg: 84 };
const art = (name: string) => `${import.meta.env.BASE_URL}assets/havruta-${name}.webp`, FACE = art("chat-duo");
const face = (mood: DuoMood) => (__DUO_ART__.includes(mood) ? art(`duo-${mood}`) : FACE);

const svg = (body: ReactNode) => <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{body}</svg>;
const MARK: Partial<Record<DuoMood, ReactNode>> = {
  celebrate: svg(<path d="M4 8.4l2.7 2.7L12 5.4" />),
  focus: svg(<><circle cx="8" cy="8.6" r="4.6" /><path d="M8 6v2.6l1.6 1M6.6 1.8h2.8" /></>),
  sleepy: svg(<path d="M4.4 5h4L4.4 10h4M10 2.6h2.6L10 5.8h2.6" />),
  oops: svg(<path d="M8 3.6v5M8 12.2v.1" />),
};

export default function DuoMoodAvatar({ mood = "welcome", size = "sm", className = "" }: { mood?: DuoMood; size?: keyof typeof SIZE | number; className?: string }) {
  const px = typeof size === "number" ? size : SIZE[size];
  const [src, setSrc] = useState<string | null>(() => face(mood)), [was, setWas] = useState(mood);
  if (was !== mood) { setWas(mood); setSrc(face(mood)); }
  return (
    <span aria-hidden data-duo data-mood={mood} className={`duo ${className}`} style={{ width: px, height: px, fontSize: px }}>
      <span className="duo-ring" />
      <span className="duo-face">
        {src ? <img src={src} alt="" width={px} height={px} loading="lazy" decoding="async" draggable={false} onError={() => setSrc(src === FACE ? null : FACE)} className="h-full w-full object-cover object-top" />
          : <span className="text-brand-700" style={{ fontSize: px / 2 }}><AppIcon n="sparkles" /></span>}
      </span>
      {mood === "celebrate" && <span className="duo-sparks">{[0, 1, 2, 3, 4, 5].map((n) => <i key={n} style={{ rotate: `${n * 60 + 15}deg` }} />)}</span>}
      {MARK[mood] && px >= 32 && <span className="duo-mark">{MARK[mood]}</span>}
    </span>
  );
}
