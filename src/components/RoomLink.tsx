/** The way into a session's room. A Havruta room opens inside Havruta (beside the queue on a wide screen); Zoom, Teams and the like open outside. */
import type { ReactNode } from "react";
import { db } from "../db/db";
import { safeHref } from "../lib/safe";
import { linkBase } from "../share/codec";
import { parseInvite } from "../social/invite";
import { openBeside } from "../workspace/actions";

/** The invitation part of a link to a room here, or null. */
export const roomHere = (href: string) => (href.startsWith(`${linkBase()}#join=`) ? href.slice(href.indexOf("#")) : null);

export function RoomLink({ room, className, children, beside = false }: { room: string; className: string; children: ReactNode; beside?: boolean }) {
  const join = roomHere(room), href = safeHref(room);
  if (!join && !href) return null;
  if (!join) return <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>;
  return (
    <a href={join} className={className} onClick={(e) => {
      if (!beside) return;
      e.preventDefault();
      const id = parseInvite(join)?.id;
      void (id ? db.groups.get(id) : Promise.resolve(undefined)).then((g) => { if (g) openBeside(`#/groups/${g.id}?tab=room&enter=1`); else location.hash = join; });
    }}>{children}</a>
  );
}
