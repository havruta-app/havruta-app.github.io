/**
 * The public calculators and guides (public/tools/, for people who come from a search) shown inside the app, as one of
 * its own screens and tabs. The pages hide their own way back and take the app's theme: public/tools/frame.js.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, PageTitle } from "../components/ui";

export function ToolsPage({ id }: { id?: string }) {
  const { t } = useTranslation(), frame = useRef<HTMLIFrameElement>(null), watch = useRef<ResizeObserver | null>(null);
  const [height, setHeight] = useState(700), [failed, setFailed] = useState(false);
  const look = () => { const d = frame.current?.contentDocument; if (d) d.documentElement.dataset.theme = document.documentElement.classList.contains("dark") ? "dark" : "light"; };
  useEffect(() => {
    const m = new MutationObserver(look); m.observe(document.documentElement, { attributeFilter: ["class"] });
    return () => { m.disconnect(); watch.current?.disconnect(); };
  }, []);
  const loaded = () => {
    const body = frame.current?.contentDocument?.body, ok = !!body?.querySelector("main h1");
    setFailed(!ok); watch.current?.disconnect();
    if (!ok) return;
    look(); watch.current = new ResizeObserver(() => setHeight(Math.ceil(body!.getBoundingClientRect().height))); watch.current.observe(body!);
    if (frame.current!.getBoundingClientRect().top < 0) frame.current!.scrollIntoView({ block: "center" }); // a link further down opened another page
  };
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageTitle n="ruler" tone="sky">{t("nav.guides")}</PageTitle>
      {failed && <Alert tone="info">{t("nav.guidesOffline")}</Alert>}
      <iframe ref={frame} title={t("nav.guides")} src={`./tools/${id && /^[a-z-]+$/.test(id) ? id : "index"}.html`} onLoad={loaded} hidden={failed} className="w-full border-0" style={{ height }} />
    </div>
  );
}
