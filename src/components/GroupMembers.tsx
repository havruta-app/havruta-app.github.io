/** Who is in the group. Its creator can take people out: the group then moves to a new key that they do not get. */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLiveQuery } from "dexie-react-hooks";
import type { Group } from "../db/db";
import { groupMembers, removeMembers } from "../social/groupSync";
import { identity } from "../social/nostr";
import { Alert, Button } from "./ui";
import { AppIcon } from "./ui/AppIcons";
import { toast } from "./fx";

export default function GroupMembers({ g }: { g: Group }) {
  const { t } = useTranslation();
  const list = useLiveQuery(() => groupMembers(g), [g]) ?? [];
  const me = useLiveQuery(() => identity().then((i) => i.pk, () => ""), []);
  const [out, setOut] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const can = !!me && g.owner === me && !g.open;
  const nameOf = (m: { pk: string; name: string }) => m.name || t("group.members.noName", { id: m.pk.slice(0, 6) });
  const remove = async () => {
    const names = list.filter((m) => out.includes(m.pk)).map(nameOf).join(", ");
    if (!confirm(t("group.members.confirm", { names }))) return;
    setBusy(true); setErr("");
    try { await removeMembers(g, out); setOut([]); toast(t("group.members.done"), 6000); }
    catch { setErr(t("group.members.failed")); } finally { setBusy(false); }
  };
  return (
    <section data-group-members className="space-y-2 border-t border-slate-100 pt-3">
      <h3 className="text-sm font-semibold text-slate-900"><AppIcon n="users" /> {t("group.members.title")}</h3>
      <ul className="max-h-48 space-y-1 overflow-y-auto">
        {list.map((m) => (
          <li key={m.pk}>
            <label className="flex min-h-9 items-center gap-2 text-sm text-slate-700">
              {can && m.pk !== me && <input type="checkbox" checked={out.includes(m.pk)} onChange={(e) => setOut(e.target.checked ? [...out, m.pk] : out.filter((x) => x !== m.pk))} />}
              <span className="min-w-0 truncate" dir="auto">{nameOf(m)}</span>
              {m.pk === me && <span className="text-xs text-slate-500">{t("group.members.you")}</span>}
              {(m.devs?.length ?? 0) > 1 && <span className="text-xs text-slate-500">{t("group.members.devices", { count: m.devs!.length })}</span>}
              {m.pk === g.owner && <span className="text-xs text-slate-500">{t("group.members.owner")}</span>}
            </label>
          </li>
        ))}
      </ul>
      {(list.find((m) => m.pk === me)?.devs?.length ?? 0) > 1 && <p className="text-xs text-slate-500">{t("group.members.sameMe")}</p>}
      <p className="text-xs text-slate-500">{t(g.open ? "group.members.openNote" : can ? "group.members.note" : "group.members.onlyOwner")}</p>
      {out.length > 0 && <Button variant="danger" disabled={busy} onClick={() => void remove()}>{t("group.members.remove", { count: out.length })}</Button>}
      {err && <Alert tone="error">{err}</Alert>}
    </section>
  );
}
