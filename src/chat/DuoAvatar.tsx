/** The two study partners as the assistant's face. If the picture can't load (offline, first time), the AI mark is shown. */
import { useState } from "react";
import { AppIcon } from "../components/ui/AppIcons";

export function DuoAvatar({ size = 36, className = "" }: { size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <span aria-hidden data-duo style={{ width: size, height: size, fontSize: size / 2 }}
      className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-brand-50 text-brand-700 ring-1 ring-slate-200 ${className}`}>
      {broken ? <AppIcon n="sparkles" /> : <img src={`${import.meta.env.BASE_URL}assets/havruta-chat-duo.webp`} alt="" width={size} height={size} loading="lazy" decoding="async" draggable={false} onError={() => setBroken(true)} className="h-full w-full object-cover object-top" />}
    </span>
  );
}
