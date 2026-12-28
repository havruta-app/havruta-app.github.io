/** Servers of the student's own: feed relays, a proxy for Moodle and TURN for the study rooms. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ModerationStatus } from "../components/ModerationUI";
import { Button, Card, Field, Input, Textarea } from "../components/ui";
import { SecretInput } from "../components/secret";
import { AppIcon } from "../components/ui/AppIcons";
import { vault } from "../crypto/vault";
import { getKV, setKV } from "../db/db";
import { DEFAULT_RELAYS, relays } from "../social/nostr";

export function Advanced() {
  const { t } = useTranslation();
  return (
    <Card className="space-y-3">
      <p className="text-xs text-slate-500">{t("settings.advancedHint")}</p>
      <RelaysInput />
      <ProxyInput />
      <TurnInput />
      <KVInput k="settings.adManifestUrl" label={t("settings.ads")} ltr hint="./ads/manifest.json" />
      <ModerationStatus />
    </Card>
  );
}

function KVInput({ k, label, ltr, hint }: { k: string; label: string; ltr?: boolean; hint?: string }) {
  const [v, setV] = useState("");
  useEffect(() => { getKV<string>(k, "").then(setV); }, [k]);
  return <Field label={label} hint={hint}><Input dir={ltr ? "ltr" : undefined} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => setKV(k, v.trim())} /></Field>;
}

/** Personal CORS proxy: https only, with a plain warning about what a proxy can see. */
function ProxyInput() {
  const { t } = useTranslation();
  const [v, setV] = useState("");
  useEffect(() => { getKV<string>("settings.proxyUrl", "").then(setV); }, []);
  const bad = v.trim() !== "" && !/^https:\/\/[^/\s]+/i.test(v.trim());
  return (
    <div className="space-y-1.5">
      <Field label={t("settings.proxy")} hint={bad ? <><AppIcon n="alert" /> {t("settings.proxyHttps")}</> : t("common.optional")}>
        <Input dir="ltr" type="url" placeholder="https://my-proxy.example.workers.dev" value={v} aria-invalid={bad}
          onChange={(e) => setV(e.target.value)} onBlur={() => setKV("settings.proxyUrl", v.trim())} />
      </Field>
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200"><AppIcon n="shield" /> {t("settings.proxyWarn")}{" "}
        <a className="font-medium underline" href="https://github.com/havruta-app/havruta-app.github.io/blob/main/tools/moodle-proxy-worker.js" target="_blank" rel="noopener noreferrer">{t("settings.proxyTemplate")}</a>
      </p>
    </div>
  );
}

/** Optional TURN server for live study rooms on networks that block direct peer connections. */
function TurnInput() {
  const { t } = useTranslation();
  const [v, setV] = useState({ urls: "", username: "", credential: "" });
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; ms: number } | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { vault.get("turn").then((s) => { if (s) setV(JSON.parse(s)); }).catch(() => {}); }, []);
  return (
    <details className="rounded-lg border border-slate-200 p-3">
      <summary className="cursor-pointer text-sm font-medium">{t("room.turnTitle")}</summary>
      <p className="my-2 text-xs text-slate-500">{t("room.turnHint")}</p>
      <form className="grid grid-cols-1 gap-2 sm:grid-cols-3" onSubmit={async (e) => {
        e.preventDefault();
        if (v.urls.trim()) await vault.set("turn", JSON.stringify({ ...v, urls: v.urls.trim() }));
        else await vault.remove("turn");
        setSaved(true);
      }}>
        <Input dir="ltr" placeholder="turns:turn.example.com:443" value={v.urls} onChange={(e) => { setV({ ...v, urls: e.target.value }); setSaved(false); }} aria-label="TURN URL" />
        <Input dir="ltr" placeholder={t("room.turnUser")} value={v.username} onChange={(e) => { setV({ ...v, username: e.target.value }); setSaved(false); }} />
        <SecretInput dir="ltr" placeholder={t("room.turnPass")} value={v.credential} onChange={(e) => { setV({ ...v, credential: e.target.value }); setSaved(false); }} />
        <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
          <Button type="submit" variant="subtle">{saved ? t("common.saved") : t("cloud.save")}</Button>
          <Button type="button" variant="ghost" disabled={!v.urls || testing} onClick={async () => {
            setTesting(true); setTest(null);
            const { testTurn } = await import("../social/rtc");
            setTest(await testTurn(v)); setTesting(false);
          }}><AppIcon n="flask" /> {testing ? t("room.turnTesting") : t("room.turnTest")}</Button>
          {test && <span className={`text-xs ${test.ok ? "text-emerald-700" : "text-red-700"}`}>{test.ok ? t("room.turnOk", { ms: test.ms }) : t("room.turnFail")}</span>}
        </div>
        <p className="text-xs text-slate-500 sm:col-span-3">{t("room.turnGuide")}</p>
      </form>
    </details>
  );
}

function RelaysInput() {
  const { t } = useTranslation();
  const [v, setV] = useState("");
  useEffect(() => { relays().then((r) => setV(r.join("\n"))); }, []);
  return (
    <Field label={t("settings.relays")}>
      <Textarea dir="ltr" rows={4} value={v} onChange={(e) => setV(e.target.value)} onBlur={async () => {
        const list = v.split("\n").map((s) => s.trim()).filter((s) => s.startsWith("wss://"));
        // Save only a real change, so later default updates still reach users who never edited the list.
        if (list.join() !== (await relays()).join()) await setKV("settings.relays", list.length && list.join() !== DEFAULT_RELAYS.join() ? list : null);
      }} />
    </Field>
  );
}
