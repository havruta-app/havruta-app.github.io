import { Component, type ErrorInfo, type ReactNode } from "react";
import i18n from "i18next";
import { scrub } from "../diag/debugLog";
import { heal, isLoadError } from "../pwa/heal";
import { AppIcon } from "./ui/AppIcons";
import { Duo } from "./ui/Duo";

interface State { error: Error | null; note: string; healing: boolean; /** Nothing is broken: this screen wasn't on the device yet, and there is no network to bring it. */ away?: boolean }

/**
 * Catches a crash in one page so the rest of the app stays usable, and offers a way out that never
 * loses data: reload, save an encrypted backup first, copy anonymous details, or clear only the cache.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, State> {
  state: State = { error: null, note: "", healing: false };

  static getDerivedStateFromError(error: Error): Partial<State> { const load = isLoadError(error), away = load && !navigator.onLine; return { error, healing: load && !away, away }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("page crashed", error, info.componentStack?.slice(0, 500));
    // A page file from before an update is gone: repair and load the new version once instead of showing this screen.
    if (this.state.away || (isLoadError(error) && !navigator.onLine)) { addEventListener("online", this.back); return; }
    if (isLoadError(error)) void heal().then((ok) => { if (!ok) this.setState({ healing: false }); });
  }

  private back = () => { if (this.state.away) location.reload(); };
  componentWillUnmount() { removeEventListener("online", this.back); }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) { removeEventListener("online", this.back); this.setState({ error: null, note: "", away: false }); }
  }

  private t = (k: string, o?: Record<string, unknown>) => i18n.t(`crash.${k}`, o ?? {}) as string;

  private async backup() {
    const pw = prompt(this.t("backupPrompt"));
    if (!pw) return;
    if (pw.length < 8) { this.setState({ note: this.t("backupWeak") }); return; }
    try {
      const { makeBackupFile, downloadJSON } = await import("../backup/localFile");
      downloadJSON(`havruta-emergency-${new Date().toISOString().slice(0, 10)}.havruta.json`, await makeBackupFile(pw, true));
      this.setState({ note: this.t("backupDone") });
    } catch (e) { this.setState({ note: `${this.t("backupFailed")} ${e instanceof Error ? e.message : String(e)}` }); }
  }

  private async copy() {
    const e = this.state.error;
    const details = [`Havruta crash · app ${__APP_VERSION__}`, `route: ${location.hash.split("?")[0].replace(/#\/(groups|join)\/[^/]+/, "#/$1/…").replace(/[#&](pair|join)=.*/, "")}`,
      `error: ${scrub(String(e?.message ?? e)).slice(0, 300)}`, `stack: ${scrub(String(e?.stack ?? "")).split("\n").slice(0, 6).join(" | ").slice(0, 600)}`].join("\n");
    try { await navigator.clipboard.writeText(details); this.setState({ note: this.t("copied") }); } catch { this.setState({ note: details }); }
  }

  private async clearCache() {
    if (!confirm(this.t("clearConfirm"))) return;
    try {
      if ("caches" in window) for (const k of await caches.keys()) await caches.delete(k);
      const regs = (await navigator.serviceWorker?.getRegistrations?.()) ?? [];
      for (const r of regs) await r.update().catch(() => {});
    } finally { location.reload(); }
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (this.state.healing) return <p role="status" className="p-10 text-center text-sm text-slate-600">{this.t("updating")}</p>;
    if (this.state.away) return (
      <div role="status" data-away className="mx-auto max-w-lg space-y-3 p-6 text-center">
        <h1 className="text-xl font-bold"><AppIcon n="cloud" /> {this.t("awayTitle")}</h1>
        <p className="text-sm text-slate-600">{this.t("awayBody")}</p>
        <a href="#/" onClick={() => this.setState({ error: null, note: "", away: false })} className="act block">{this.t("home")}</a>
      </div>
    );
    const btn = "min-h-11 rounded-xl px-4 py-2 text-sm font-medium";
    return (
      <div role="alert" className="mx-auto max-w-lg space-y-3 rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm">
        <Duo mood="oops" size={64} />
        <h1 className="text-xl font-bold">{this.t("title")}</h1>
        <p className="text-sm text-slate-600">{this.t("body")}</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button className={`${btn} bg-brand-700 text-white hover:bg-brand-800`} onClick={() => location.reload()}><AppIcon n="refresh" /> {this.t("reload")}</button>
          <button className={`${btn} bg-slate-100 hover:bg-slate-200`} onClick={() => void this.backup()}><AppIcon n="save" /> {this.t("backup")}</button>
          <button className={`${btn} bg-slate-100 hover:bg-slate-200`} onClick={() => void this.copy()}><AppIcon n="copy" /> {this.t("copy")}</button>
          <button className={`${btn} bg-slate-100 hover:bg-slate-200`} onClick={() => void this.clearCache()}><AppIcon n="eraser" /> {this.t("clearCache")}</button>
        </div>
        {this.state.note && <p className="break-words text-xs text-slate-600" aria-live="polite">{this.state.note}</p>}
        <a href="#/" onClick={() => this.setState({ error: null, note: "" })} className="act block">{this.t("home")}</a>
      </div>
    );
  }
}
