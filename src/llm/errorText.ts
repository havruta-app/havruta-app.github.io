import type { TFunction } from "i18next";
import { LlmError } from "./client";

/** One clear sentence for every way a request to an AI provider can fail. */
export function llmErrorText(e: unknown, t: TFunction): string {
  if (e instanceof LlmError) {
    const k = ({ NO_KEY: "ai.noKey", BUDGET: "ai.budget", REFUSAL: "ai.refusal", FILE_UNSUPPORTED: "chat.fileUnsupported", BAD_KEY: "ai.badKey", RATE: "ai.rate", BUSY: "ai.busy", MODEL: "ai.badModel", TOO_LONG: "ai.tooLong", NETWORK: "ai.network" } as Record<string, string>)[e.code];
    return k ? t(k) : t("ai.failed", { msg: e.message.slice(0, 160) });
  }
  if (e instanceof TypeError || !navigator.onLine) return t("ai.network");
  return t("ai.failed", { msg: String((e as Error)?.message ?? e).slice(0, 160) });
}
