import { Component, type ErrorInfo, type ReactNode } from "react";
import i18n from "i18next";
import { scrub } from "../diag/debugLog";
import { AppIcon } from "./ui/AppIcons";
import { Duo } from "./ui/Duo";

interface State { error: Error | null; note: string }

/**
 * Catches a crash in one page so the rest of the app stays usable, and offers a way out that never
 * loses data: reload, save an encrypted backup first, copy anonymous details, or clear only the cache.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, State> {
  state: State = { error: null, note: "" };

  static getDerivedStateFromError(error: Error): Partial<State> { return { error }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("page crashed", error, info.componentStack?.slice(0, 500));
    // A page file from before an update is gone: load the new version once instead of showing this screen.
    if (/dynamically imported module|Importing a module script failed|error loading dynamically imported/i.test(String(error?.message))) {
      const last = +(sessionStorage.getItem("havruta.reloadedForChunk") ?? 0);
      if (Date.now() - last > 60_000) { sessionStorage.setItem("havruta.reloadedForChunk", String(Date.now())); location.reload(); }
    }
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null, note: "" });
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
        <a href="#/" onClick={() => this.setState({ error: null, note: "" })} className="block text-sm text-brand-700 underline">{this.t("home")}</a>
      </div>
    );
  }
}
