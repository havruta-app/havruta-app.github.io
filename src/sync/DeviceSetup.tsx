/** On a device that joins the others: what to call it, and whether other people use it too. Saved as it is typed. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { SaveAs, typed } from "../components/secret";
import { Field, Input } from "../components/ui";
import { describe } from "./device";
import { thisDevice } from "./run";

export default function DeviceSetup() {
  const { t } = useTranslation(), [name, setName] = useState(""), [mine, setMine] = useState(false), [office, setOffice] = useState(false);
  useEffect(() => { let up = true; void thisDevice().then((d) => { if (up) { setName(d.name); setOffice(d.officeMode); } }); return () => { up = false; }; }, []);
  const turn = async (on: boolean) => { setOffice(on); await describe({ officeMode: on }); if (!mine) setName((await thisDevice()).name); }; // "home computer" is now "office computer", unless it was named
  return (
    <div data-device-setup className="space-y-3">
      <SaveAs />
      <Field label={t("devices.name")} hint={t("devices.nameHint")}>
        <Input dir="auto" maxLength={60} autoComplete="off" value={name} onChange={(e) => { if (!typed(e)) return; setName(e.target.value); setMine(true); void describe({ name: e.target.value }); }} />
      </Field>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 shrink-0" checked={office} onChange={(e) => void turn(e.target.checked)} />{t("devices.officeAsk")}</label>
      {office && <p className="text-xs text-slate-500">{t("devices.officeHint")}</p>}
    </div>
  );
}
