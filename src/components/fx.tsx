/** Small, dependency-free motion helpers. All of them respect "reduce motion" (see index.css and reducedMotion()). */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { IconBadge } from "./ui/AppIcons";

export const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The Havruta logo with its two heads swaying, as two people studying together. */
export function AnimatedLogo({ size = 64, animate = true, className = "" }: { size?: number; animate?: boolean; className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width={size} height={size} className={`${animate ? "logo-anim" : ""} ${className}`} aria-hidden>
      <rect width="64" height="64" rx="14" fill="#1e3a5f" />
      <circle className="head-a" cx="24" cy="26" r="8" fill="#fbbf24" />
      <circle className="head-b" cx="40" cy="26" r="8" fill="#7dd3fc" />
      <path d="M12 50c2-9 8-13 12-13s7 2 8 4c1-2 4-4 8-4s10 4 12 13" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

/** Cycles through words with a soft flip-in. Width follows the current word. */
export function RotatingWord({ words, every = 2200, className = "", wordClassName = "", wordStyle }: { words: string[]; every?: number; className?: string; wordClassName?: string; wordStyle?: CSSProperties }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (words.length < 2 || reducedMotion()) return;
    const id = setInterval(() => setI((x) => (x + 1) % words.length), every);
    return () => clearInterval(id);
  }, [words.length, every]);
  return (
    <span className={`relative inline-block [perspective:400px] ${className}`} aria-live="off">
      {/* The gradient sits on the moving element itself: background-clip text does not reach into transformed children. */}
      <span key={i} className={`inline-block animate-word-in ${wordClassName}`} style={wordStyle}>{words[i]}</span>
      <span className="sr-only">{words.join(", ")}</span>
    </span>
  );
}

/** Adds "shown" to every .reveal inside the container when it scrolls into view. */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = [...root.querySelectorAll<HTMLElement>(".reveal")];
    if (reducedMotion() || typeof IntersectionObserver === "undefined") { items.forEach((el) => el.classList.add("shown")); return; }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add("shown"); io.unobserve(e.target); }
    }, { threshold: 0.15, rootMargin: "0px 0px -40px 0px" });
    items.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return ref;
}

/** Soft brand-colored blobs and drifting study emoji, for behind a hero. */
export function HeroBackdrop() {
  // Few, small and faint: they drift at the edges so they never sit on the text.
  const icons = ["book", "pencil", "bulb", "cap"] as const;
  return (
    <div className="pointer-events-none absolute -inset-x-4 -inset-y-8 sm:-inset-x-16 -z-10 overflow-hidden [mask-image:radial-gradient(closest-side,#000_55%,transparent)]" aria-hidden>
      <div className="blob" style={{ width: 340, height: 340, background: "#7dd3fc", top: -60, insetInlineStart: "8%" }} />
      <div className="blob" style={{ width: 300, height: 300, background: "#fbbf24", top: 80, insetInlineEnd: "6%", animationDelay: "-6s", opacity: 0.3 }} />
      <div className="blob" style={{ width: 260, height: 260, background: "#a78bfa", top: 260, insetInlineStart: "40%", animationDelay: "-12s", opacity: 0.25 }} />
      {icons.map((e, i) => (
        <span key={e} className="drift hidden text-2xl opacity-40 sm:inline" style={{ insetInlineStart: `${[3, 12, 84, 93][i]}%`, animationDuration: `${16 + (i % 4) * 4}s`, animationDelay: `${-i * 2.7}s` }}><IconBadge n={e} tone={(["sky", "amber", "violet", "mint"] as const)[i]} size={40} /></span>
      ))}
    </div>
  );
}

/** A short burst of confetti in the brand colors, drawn on a throwaway canvas. */
export function confetti({ x = 0.5, y = 0.35, count = 120 }: { x?: number; y?: number; count?: number } = {}) {
  if (typeof document === "undefined" || reducedMotion()) return;
  const canvas = document.createElement("canvas");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  Object.assign(canvas.style, { position: "fixed", inset: "0", width: "100vw", height: "100vh", pointerEvents: "none", zIndex: "9999" });
  canvas.setAttribute("aria-hidden", "true");
  document.body.append(canvas);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);
  const colors = ["#fbbf24", "#7dd3fc", "#3b82f6", "#a78bfa", "#34d399", "#f472b6"];
  const parts = Array.from({ length: count }, () => {
    const angle = Math.random() * Math.PI * 2;
    const speed = 4 + Math.random() * 8;
    return {
      x: innerWidth * x, y: innerHeight * y,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 6,
      w: 6 + Math.random() * 6, h: 4 + Math.random() * 6,
      r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3,
      c: colors[Math.floor(Math.random() * colors.length)],
      round: Math.random() < 0.3,
    };
  });
  const start = performance.now();
  const frame = (now: number) => {
    const t = now - start;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) {
      p.vy += 0.25; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t / 1800);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill(); }
      else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (t < 1800) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}

/** How strong a code is, 0–4, for the sign-up meter. Length counts most; variety helps. */
/** A small burst from an element (a checkbox just ticked, a card moved to done). */
export function celebrateAt(el: Element | null, count = 36) {
  if (!el) return confetti({ count });
  const r = el.getBoundingClientRect();
  confetti({ x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight, count });
}

export function codeStrength(code: string): number {
  if (!code) return 0;
  let s = code.length >= 6 ? 1 : 0;
  if (code.length >= 10) s++;
  if (code.length >= 14) s++;
  const kinds = [/[a-z֐-׿]/, /[A-Z]/, /\d/, /[^\w֐-׿]/].filter((r) => r.test(code)).length;
  if (kinds >= 3 && code.length >= 8) s++;
  if (/^(\d)\1+$|^(012345|123456|111111|000000|abcdef|qwerty)/i.test(code)) s = Math.min(s, 1);
  return Math.min(4, s);
}

/** A friendly message that pops in at the top and fades away. Lives outside React, so it survives page changes. */
export function toast(text: string, ms = 2600, action?: { label: string; run: () => void }) {
  if (typeof document === "undefined") return;
  const el = document.createElement("div");
  el.setAttribute("role", "status");
  el.textContent = text;
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = action.label;
    Object.assign(b.style, { marginInlineStart: "12px", color: "#c4d2ee", fontWeight: "700", textDecoration: "underline", background: "none", border: "0", cursor: "pointer", font: "inherit" });
    b.onclick = () => { action.run(); el.remove(); };
    el.append(b);
  }
  Object.assign(el.style, {
    position: "fixed", top: "18px", left: "50%", transform: "translate(-50%, -20px)", opacity: "0", zIndex: "10000",
    background: "#1c3359", color: "#f6f7f9", padding: "10px 18px", borderRadius: "999px", fontWeight: "600",
    boxShadow: "0 12px 30px -10px rgb(30 58 95 / .5)", transition: "opacity .35s ease, transform .35s cubic-bezier(.34,1.56,.64,1)",
    fontFamily: "inherit", maxWidth: "90vw", textAlign: "center",
  });
  document.body.append(el);
  requestAnimationFrame(() => { el.style.opacity = "1"; el.style.transform = "translate(-50%, 0)"; });
  setTimeout(() => { el.style.opacity = "0"; el.style.transform = "translate(-50%, -20px)"; setTimeout(() => el.remove(), 400); }, ms);
}
