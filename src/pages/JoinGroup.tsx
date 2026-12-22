import { useTranslation } from "react-i18next";
import { db, type Group } from "../db/db";
import { joinGroup } from "../social/groups";
import { Alert, Button, Card } from "../components/ui";
import { go } from "../components/hooks";
import { toast } from "../components/fx";
import { isDemo } from "../demo/mode";

export function JoinGroup({ group, onDone }: { group: Group; onDone: () => void }) {
  const { t } = useTranslation();
  const clear = () => history.replaceState(history.state, "", location.pathname + location.search);
  return (
    <Card className="mx-auto max-w-md space-y-4 text-center">
      <h1 className="text-xl font-bold">{t(group.pair ? "partner.joinTitle" : "groups.joinTitle")}</h1>
      <p className="text-slate-600">{group.name}</p>
      {isDemo() && <Alert tone="warn">{t("groups.demoJoin")}</Alert>}
      <div className="flex justify-center gap-2">
        <Button onClick={async () => { await joinGroup(group); clear(); onDone();
          if (!group.pair) return;
          const c = await db.courses.where("courseHash").equals(group.courseHash).first();
          const has = c && (await db.assignments.where("courseId").equals(c.id).filter((x) => x.assignId === group.pair!.a).count()) > 0;
          if (c && !has) { toast(t("partner.noAssignment"), 7000); go("groups"); }
          else if (c) go(`course/${encodeURIComponent(c.id)}?tab=assignments&partner=${group.pair.a}`); else toast(t("partner.noCourse"), 6000);
        }}>{t("groups.join", { name: group.name })}</Button>
        <Button variant="ghost" onClick={() => { clear(); onDone(); }}>{t("common.cancel")}</Button>
      </div>
    </Card>
  );
}
