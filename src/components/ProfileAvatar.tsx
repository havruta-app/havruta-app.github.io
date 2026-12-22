import type { ProfileCard } from "../profile";
import { toneVars } from "./ui/palette";
import { AppIcon } from "./ui/AppIcons";

export const initialsOf = (name: string) => (name.replace(/\(.*?\)/g, "").match(/\p{L}[\p{L}\p{M}'׳״-]*/gu) ?? []).slice(0, 2).map((w) => w[0].toUpperCase()).join("");

/** A photo, a drawing or initials, in the color the student chose. */
export function ProfileAvatar({ card, name, size = 36, blank }: { card?: ProfileCard | null; name: string; size?: number; blank?: boolean }) {
  if (card?.photo) return <img src={card.photo} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
  return <span aria-hidden className="grid shrink-0 place-items-center rounded-full font-bold" style={{ ...toneVars(card?.tone ?? "amber"), width: size, height: size, fontSize: size * (card?.icon ? 0.46 : 0.38), background: "var(--course-bg)", color: "var(--course-text)", boxShadow: "inset 0 0 0 1px var(--course-border)" }}>
    {blank ? null : card?.icon ? <AppIcon n={card.icon} /> : initialsOf(name) || <AppIcon n="user" />}</span>;
}
