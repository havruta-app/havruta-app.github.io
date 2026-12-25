import type { CSSProperties } from "react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { IconBadge, type IconName } from "./ui/AppIcons";
import type { Tone } from "./ui/palette";

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" | "subtle" };
export function Button({ variant = "primary", className = "", ...p }: BtnProps) {
  const v = {
    primary: "bg-brand-700 text-white shadow-sm hover:bg-brand-800 disabled:bg-slate-300",
    ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
    subtle: "border border-slate-200 bg-white text-slate-700 shadow-sm hover:border-slate-300 hover:bg-slate-50",
    danger: "bg-red-600 text-white hover:bg-red-700",
  }[variant];
  // One height everywhere: 40px on a computer, 44px under a finger; small ones say so with text-xs or !py-1.
  const h = /text-xs|!py-1/.test(className) ? "min-h-9 md:min-h-8 rounded-lg" : "min-h-11 md:min-h-10 rounded-xl";
  return <button {...p} className={`inline-flex items-center justify-center gap-2 ${h} px-3.5 py-2 text-sm font-medium transition active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100 ${v} ${className}`} />;
}

/** The title of a screen, with its icon in the same color as in the menu. */
export function PageTitle({ n, tone = "sky", children, className = "" }: { n: IconName; tone?: Tone; children: ReactNode; className?: string }) {
  return <h1 className={`flex min-w-0 items-center gap-2.5 text-xl font-extrabold text-slate-900 sm:text-2xl ${className}`}><IconBadge n={n} tone={tone} size={32} /><span className="min-w-0">{children}</span></h1>;
}

export function Card({ children, className = "", style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <section className={`card rounded-2xl bg-white p-5 shadow-sm ${className}`} style={style}>{children}</section>;
}

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

const inputCls = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100";
/** Fields that save when you leave them also save on Enter. */
const enterSaves = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.currentTarget.form) e.currentTarget.blur(); };
export const Input = (p: InputHTMLAttributes<HTMLInputElement> & { ref?: React.Ref<HTMLInputElement> }) => <input {...(p.onBlur && !p.onKeyDown ? { onKeyDown: enterSaves } : {})} {...p} className={`${inputCls} ${p.className ?? ""}`} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: React.Ref<HTMLTextAreaElement> }) => <textarea {...p} className={`${inputCls} ${p.className ?? ""}`} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={`${inputCls} ${p.className ?? ""}`} />;

export function Alert({ tone = "info", children }: { tone?: "info" | "error" | "success" | "warn"; children: ReactNode }) {
  const c = { info: "bg-sky-50 text-sky-900 border-slate-200", error: "bg-red-50 text-red-800 border-red-200", success: "bg-emerald-50 text-emerald-800 border-emerald-200", warn: "bg-amber-50 text-amber-900 border-amber-200" }[tone];
  return <div role={tone === "error" ? "alert" : "status"} className={`rounded-lg border px-3 py-2 text-sm ${c}`}>{children}</div>;
}

export function formatDate(ms: number, lang: string) {
  return new Intl.DateTimeFormat(lang === "he" ? "he-IL" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(ms);
}

export function errMsg(e: unknown) { return e instanceof Error ? e.message : String(e); }
