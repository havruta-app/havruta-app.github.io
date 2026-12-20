import { useTranslation } from "react-i18next";
import type { Group } from "../db/db";
import { joinGroup } from "../social/groups";
import { Alert, Button, Card } from "../components/ui";
import { isDemo } from "../demo/mode";

export function JoinGroup({ group, onDone }: { group: Group; onDone: () => void }) {
  const { t } = useTranslation();
  const clear = () => history.replaceState(null, "", location.pathname + location.search);
  return (
    <Card className="mx-auto max-w-md space-y-4 text-center">
      <h1 className="text-xl font-bold">{t("groups.joinTitle")}</h1>
      <p className="text-slate-600">{group.name}</p>
      {isDemo() && <Alert tone="warn">{t("groups.demoJoin")}</Alert>}
      <div className="flex justify-center gap-2">
        <Button onClick={async () => { await joinGroup(group); clear(); onDone(); }}>{t("groups.join", { name: group.name })}</Button>
        <Button variant="ghost" onClick={() => { clear(); onDone(); }}>{t("common.cancel")}</Button>
      </div>
    </Card>
  );
}
