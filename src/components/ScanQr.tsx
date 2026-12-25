/**
 * The phone's side of "scan the code on the computer". The phone's own camera app always works. Where the browser can
 * read codes itself (Chrome on Android) there is a scanner right here, and a pairing link can be pasted too.
 * The picture never leaves the phone and is never kept.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { storePairLink } from "../moodle/pairLink";
import { Alert, Button, Input } from "./ui";
import { AppIcon } from "./ui/AppIcons";

interface Detector { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> }
type DetectorClass = { new (o: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> };
const Reader = () => (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;

export default function ScanQr() {
  const { t } = useTranslation();
  const [able, setAble] = useState(false), [live, setLive] = useState(false), [err, setErr] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (navigator.mediaDevices) void Reader()?.getSupportedFormats().then((f) => setAble(f.includes("qr_code")), () => {}); }, []);

  /** The page starts again with the link waiting, exactly as if the camera app had opened it. */
  const take = (text: string) => { if (!storePairLink(text)) return false; location.reload(); return true; };

  useEffect(() => {
    if (!live) return;
    let on = true, stream: MediaStream | undefined;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        const v = video.current;
        if (!on || !v) { stream.getTracks().forEach((x) => x.stop()); return; }
        v.srcObject = stream; await v.play();
        const reader = new (Reader()!)({ formats: ["qr_code"] });
        while (on) {
          for (const c of await reader.detect(v).catch(() => [])) { if (take(c.rawValue)) return; setErr(t("pair.pasteBad")); }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch { if (on) { setErr(t("bridge.noCamera")); setLive(false); } }
    })();
    return () => { on = false; stream?.getTracks().forEach((x) => x.stop()); };
  }, [live, t]);

  return (
    <div data-scan className="space-y-3 rounded-xl bg-slate-50 p-3.5 text-sm">
      <ol className="list-decimal space-y-1 ps-5 text-slate-700">
        <li>{t("bridge.scanSteps.show")}</li>
        <li>{t(able ? "bridge.scanSteps.here" : "bridge.scanSteps.camera")}</li>
        <li>{t("bridge.scanSteps.code")}</li>
      </ol>
      {able && !live && <Button type="button" className="w-full" onClick={() => { setErr(""); setLive(true); }}><AppIcon n="camera" /> {t("bridge.openCamera")}</Button>}
      {live && <video ref={video} muted playsInline aria-label={t("bridge.openCamera")} className="aspect-square w-full rounded-xl bg-black object-cover" />}
      {live && <Button type="button" variant="subtle" autoFocus className="w-full" onClick={() => setLive(false)}>{t("bridge.stopCamera")}</Button>}
      {err && <Alert tone="info">{err}</Alert>}
      <details className="text-xs text-slate-600">
        <summary className="flex min-h-10 cursor-pointer items-center">{t("pair.pasteLabel")}</summary>
        <Input dir="ltr" className="mt-1" placeholder="https://havruta-app.github.io/#pair=…" aria-label={t("pair.pasteLabel")}
          onChange={(e) => { const v = e.target.value; if (v.length > 30 && !take(v)) setErr(t("pair.pasteBad")); }} />
      </details>
    </div>
  );
}
