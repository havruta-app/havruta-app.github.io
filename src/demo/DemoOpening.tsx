/**
 * Shown in demo mode instead of the lock screen, whatever left the demo locked: opens the demo by itself, and starts its
 * sample data over if it can't be opened. The demo never asks for a password.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Card } from "../components/ui";
import { exitDemo, resetDemo } from "./mode";
import { startDemo } from "./seed";

const TRIED = "havruta.demo.retry";
let running: Promise<void> | null = null;

export default function DemoOpening() {
  const { t, i18n } = useTranslation();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    running ??= startDemo(i18n.language).finally(() => { running = null; });
    running.then(() => sessionStorage.removeItem(TRIED), (e) => {
      console.error("demo", e);
      if (sessionStorage.getItem(TRIED)) { setFailed(true); return; }
      sessionStorage.setItem(TRIED, "1");
      void resetDemo(); // deletes the demo database only, then reloads
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card className="mx-auto mt-10 max-w-md space-y-3 text-center">
      <p role="status" className="font-medium text-slate-800">{t(failed ? "demo.openFailed" : "demo.opening")}</p>
      {failed && <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={() => { sessionStorage.removeItem(TRIED); void resetDemo(); }}>{t("demo.reset")}</Button>
        <Button variant="subtle" onClick={() => void exitDemo()}>{t("demo.exit")}</Button>
      </div>}
    </Card>
  );
}
