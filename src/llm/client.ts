/**
 * Unified BYOK LLM client. Keys come from the encrypted vault and calls go
 * straight from the browser to the provider. Nothing passes through a Havruta server.
 */
import type AnthropicTypes from "@anthropic-ai/sdk";
import { parseJson } from "../lib/safe";
import { vault } from "../crypto/vault";
import { db, getKV, setKV } from "../db/db";
import { track } from "../usageLazy";
import { isDemo } from "../demo/mode";

export type Provider = "anthropic" | "openai" | "gemini";

export interface ModelOption {
  id: string; label: string; inPerM: number; outPerM: number;
  /** The whole request costs this much when it is longer than `over` tokens. */
  long?: { over: number; inPerM: number; outPerM: number };
  /** Rereading what the provider kept from the last question, as a part of the normal input price. */
  cached?: number;
  /** Not checked at the provider: shown as an estimate, and a price the student writes replaces it. */
  estimated?: boolean;
}

/** Prices are USD per 1M tokens, used only for the local cost estimate. */
export const MODELS: Record<Provider, ModelOption[]> = {
  anthropic: [
    { id: "claude-opus-5-6", label: "Claude Opus 5.6", inPerM: 4, outPerM: 20, cached: 0.05 },
    { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6", inPerM: 2, outPerM: 10, cached: 0.05 },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", inPerM: 0.1, outPerM: 0.5, cached: 0.1, long: { over: 100_000, inPerM: 0.5, outPerM: 2.5 } },
    { id: "claude-opus-5-5", label: "Claude Opus 5.5", inPerM: 4, outPerM: 20, cached: 0.05 },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", inPerM: 2, outPerM: 10, cached: 0.05 },
  ],
  // Model ids for other providers are user-editable in Settings; these are where they start.
  // OpenAI: as published by price trackers (December 2026), not read from OpenAI itself. So it is shown as an estimate and the student's own price wins.
  openai: [{ id: "gpt-6.1-sol", label: "GPT-6.1 Sol", inPerM: 2, outPerM: 10, cached: 0.05, long: { over: 272_000, inPerM: 4, outPerM: 15 }, estimated: true }],
  // The price from January 1, 2027 (half of it until then).
  gemini: [{ id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", inPerM: 1.5, outPerM: 7.5 }],
};
/** Models their provider has switched off, and what it says to use instead. OpenAI ended gpt-5 on December 11, 2026. */
const RETIRED: Record<string, string> = { "gpt-5": "gpt-6.1-sol", "gpt-5-2025-08-07": "gpt-6.1-sol" };

export const keyName = (p: Provider) => `llm:${p}`;

export interface LlmSettings { provider: Provider; model: string; monthlyBudgetUsd: number; /** Prices the student copied from the provider's site, for models that are not listed here: dollars per million tokens. */ prices?: Record<string, { in: number; out: number }> }
/** The price of a model: ours when it is listed, else what the student wrote. Null: unknown, so no budget can be kept. */
export function priceOf(s: Pick<LlmSettings, "provider" | "model" | "prices">, input = 0): { in: number; out: number } | null {
  const m = MODELS[s.provider].find((x) => x.id === s.model && x.outPerM > 0), own = s.prices?.[s.model];
  if (m?.estimated && own && own.in > 0 && own.out > 0) return own;
  const at = m?.long && input > m.long.over ? m.long : m;
  return at ? { in: at.inPerM, out: at.outPerM } : own && own.in > 0 && own.out > 0 ? own : null;
}
export const DEFAULT_LLM: LlmSettings = { provider: "anthropic", model: "claude-opus-5-6", monthlyBudgetUsd: 5 };

export async function getLlmSettings(): Promise<LlmSettings> {
  const s = await getKV<LlmSettings>("settings.llm", DEFAULT_LLM);
  return s.provider === "openai" && Object.hasOwn(RETIRED, s.model) ? { ...s, model: RETIRED[s.model] } : s;
}

/** A file sent with a chat message: PDFs and images as base64, text files as text. */
export interface ChatAttachment { name: string; mime: string; size: number; data?: string; text?: string }
export interface ChatTurn { role: "user" | "assistant"; text: string; attachments?: ChatAttachment[] }

export interface ChatOptions {
  system: string;
  /** Long, stable material (course content, a group's posts). Sent once per request and cached. */
  context?: string;
  turns: ChatTurn[];
  onText: (delta: string) => void;
  signal?: AbortSignal;
}

export interface StreamOptions {
  system: string;
  prompt: string;
  onText: (delta: string) => void;
  signal?: AbortSignal;
}

export interface Usage { input: number; output: number; costUsd: number }

function monthKey() { const d = new Date(); return `usage.${d.getFullYear()}-${d.getMonth() + 1}`; }
export async function monthSpend() { return getKV<number>(monthKey(), 0); }
async function addSpend(usd: number) { if (usd > 0) await db.transaction("rw", db.kv, async () => setKV(monthKey(), (await monthSpend()) + usd)); }

/** `input` is everything the model read; what it reread from, or stored in, the provider's cache is part of it. */
function estimate(s: LlmSettings, input: number, output: number, cache = { read: 0, written: 0 }): number {
  const p = priceOf(s, input);
  if (!p) return 0;
  const rate = MODELS[s.provider].find((m) => m.id === s.model)?.cached ?? 0.1;
  return ((input - cache.read * (1 - rate) + cache.written * 0.25) * p.in + output * p.out) / 1_000_000;
}

/** Rough token count before sending: Hebrew takes more tokens per character than English. */
export function roughTokens(text: string) {
  const heb = (text.match(/[\u0590-\u05FF]/g) ?? []).length;
  return Math.ceil(heb / 1.6 + (text.length - heb) / 3.6);
}
export function attachmentTokens(a: ChatAttachment) {
  if (a.text) return roughTokens(a.text);
  if (a.mime.startsWith("image/")) return 1600;
  return Math.max(1500, Math.round(a.size / 25)); // PDFs: text plus a picture of each page
}

/** What the next message will roughly cost (input, and a typical answer), in USD. 0 when the price is unknown. */
export async function estimateChatCost(o: Pick<ChatOptions, "system" | "context" | "turns">, expectedOutput = 1500, extraTokens = 0) {
  const s = await getLlmSettings();
  const input = extraTokens + roughInput(o);
  return { input, usd: estimate(s, input, expectedOutput), known: !!priceOf(s) };
}
const roughInput = (o: Pick<ChatOptions, "system" | "context" | "turns">) => roughTokens(o.system) + roughTokens(o.context ?? "") + o.turns.reduce((n, t) => n + roughTokens(t.text) + (t.attachments ?? []).reduce((k, a) => k + attachmentTokens(a), 0), 0);

export class LlmError extends Error {
  constructor(message: string, public code: "NO_KEY" | "BUDGET" | "REFUSAL" | "API" | "FILE_UNSUPPORTED" | "BAD_KEY" | "RATE" | "BUSY" | "MODEL" | "TOO_LONG" | "NETWORK") { super(message); }
}

/** What a provider's HTTP status means for the student. The body is read only to tell "too long" apart; it is never logged. */
export function httpError(status: number, body = ""): LlmError {
  const code = status === 401 || status === 403 || (status === 400 && /api.?key/i.test(body)) ? "BAD_KEY" : status === 429 ? "RATE" : status === 404 ? "MODEL"
    : status === 413 || /context.{0,12}length|too long|too large|maximum context/i.test(body) ? "TOO_LONG" : status >= 500 ? "BUSY" : "API";
  return new LlmError(`HTTP ${status}`, code);
}
/** fetch that turns "no connection" and blocked requests into one clear error. */
async function call(url: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try { res = await fetch(url, init); }
  catch (e) { if ((e as Error)?.name === "AbortError") throw e; throw new LlmError("Network", "NETWORK"); }
  if (!res.ok) throw httpError(res.status, (await res.text().catch(() => "")).slice(0, 2000));
  return res;
}

/** One-shot request (kept for simple callers). */
export function streamCompletion(o: StreamOptions): Promise<Usage> {
  return streamChat({ system: o.system, turns: [{ role: "user", text: o.prompt }], onText: o.onText, signal: o.signal });
}

/** A multi-turn conversation, streamed. History is sent each time; stable parts are cached where the provider supports it. */
export async function streamChat(o: ChatOptions): Promise<Usage> {
  if (isDemo()) return (await import("../demo/chat")).demoStream(o); // sample answers: no key, no cost, no network
  const s = await getLlmSettings();
  const key = await vault.get(keyName(s.provider));
  if (!key) throw new LlmError("No API key", "NO_KEY");
  track("ai-ask", s.provider);
  if (s.monthlyBudgetUsd > 0 && (await monthSpend()) >= s.monthlyBudgetUsd) throw new LlmError("Monthly budget reached", "BUDGET");

  let said = "";
  const run = s.provider === "anthropic" ? streamAnthropic : s.provider === "openai" ? streamOpenAI : streamGemini;
  try {
    const usage = await run(key, s, { ...o, onText: (d) => { said += d; o.onText(d); } });
    await addSpend(usage.costUsd);
    return usage;
  } catch (e) {
    // Stopped or cut in the middle: the provider charges for what it read and wrote until then, and sends no count. So it is estimated.
    if (said || (e as Error)?.name === "AbortError") await addSpend(estimate(s, roughInput(o), roughTokens(said)));
    throw e;
  }
}

const fullSystem = (o: ChatOptions) => (o.context ? `${o.system}\n\n<material>\n${o.context}\n</material>` : o.system);

async function streamAnthropic(apiKey: string, s: LlmSettings, o: ChatOptions): Promise<Usage> {
  const { model } = s;
  // dangerouslyAllowBrowser sends `anthropic-dangerous-direct-browser-access: true`.
  // Acceptable here: it is the user's own key, stored encrypted on the user's own device.
  const { default: Anthropic } = await import("@anthropic-ai/sdk"); // loaded only when Claude is used
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  type Block = AnthropicTypes.Beta.BetaContentBlockParam;
  const messages: AnthropicTypes.Beta.BetaMessageParam[] = o.turns.map((t) => {
    if (t.role === "assistant" || !t.attachments?.length) return { role: t.role, content: t.text };
    const files: Block[] = t.attachments.map((a): Block => {
      if (a.text !== undefined) return { type: "document", source: { type: "text", media_type: "text/plain", data: a.text }, title: a.name };
      if (a.mime === "application/pdf") return { type: "document", source: { type: "base64", media_type: "application/pdf", data: a.data! }, title: a.name };
      return { type: "image", source: { type: "base64", media_type: a.mime as "image/png", data: a.data! } };
    });
    return { role: "user", content: [...files, { type: "text", text: t.text }] };
  });
  const system: AnthropicTypes.Beta.BetaTextBlockParam[] = [{ type: "text", text: o.system }];
  // The material is the big, unchanging part: cache it so follow-up questions cost a fraction.
  if (o.context) system.push({ type: "text", text: `<material>\n${o.context}\n</material>`, cache_control: { type: "ephemeral" } });
  const params = {
    model,
    max_tokens: 32000,
    thinking: { type: "adaptive" as const },
    output_config: { effort: "medium" as const },
    cache_control: { type: "ephemeral" as const }, // also cache the conversation so far
    system,
    messages,
  };
  // Server-side fallback on refusal (Opus and Sonnet); Haiku has no server-side fallback.
  const betas = model !== "claude-haiku-5-5" ? ["server-side-fallback-2026-07-01"] : [];
  const stream = client.beta.messages.stream({ ...params, betas, ...(betas.length ? { fallbacks: "default" as const } : {}) }, { signal: o.signal });

  try {
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") o.onText(event.delta.text);
    }
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") throw new LlmError("The model declined this request", "REFUSAL");
    const cache = { read: msg.usage.cache_read_input_tokens ?? 0, written: msg.usage.cache_creation_input_tokens ?? 0 };
    const input = msg.usage.input_tokens + cache.read + cache.written;
    const output = msg.usage.output_tokens;
    return { input, output, costUsd: estimate(s, input, output, cache) };
  } catch (e) {
    if (e instanceof LlmError) throw e;
    if (e instanceof Anthropic.APIUserAbortError) throw new DOMException("Stopped", "AbortError");
    if (e instanceof Anthropic.APIConnectionError) throw new LlmError("Network", "NETWORK");
    if (e instanceof Anthropic.APIError) { const x = httpError(e.status ?? 500, e.message); throw x.code === "API" ? new LlmError(e.message, "API") : x; }
    throw e;
  }
}

async function* sseLines(res: Response): AsyncGenerator<string> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line.startsWith("data:")) yield line.slice(5).trim();
    }
  }
}

async function streamOpenAI(apiKey: string, s: LlmSettings, o: ChatOptions): Promise<Usage> {
  const { model } = s;
  const messages = [{ role: "system", content: fullSystem(o) as unknown }];
  for (const t of o.turns) {
    if (t.role === "assistant" || !t.attachments?.length) { messages.push({ role: t.role, content: t.text }); continue; }
    const parts: unknown[] = [];
    for (const a of t.attachments) {
      if (a.text !== undefined) parts.push({ type: "text", text: `<file name="${a.name}">\n${a.text}\n</file>` });
      else if (a.mime.startsWith("image/")) parts.push({ type: "image_url", image_url: { url: `data:${a.mime};base64,${a.data}` } });
      else {
        // OpenAI's chat endpoint takes no PDF here: read its text on the device and send that. A scan has none.
        const { extract } = await import("../study/extract");
        const pages = (await extract(new Blob([Uint8Array.from(atob(a.data ?? ""), (c) => c.charCodeAt(0))], { type: a.mime }), a.name).catch(() => null))?.pages ?? [];
        const text = pages.map((p) => `[p. ${p.n}]\n${p.text}`).join("\n\n").slice(0, 200_000);
        if (pages.reduce((n, p) => n + p.text.trim().length, 0) < 40) throw new LlmError(a.name, "FILE_UNSUPPORTED");
        parts.push({ type: "text", text: `<file name="${a.name}">\n${text}\n</file>` });
      }
    }
    parts.push({ type: "text", text: t.text });
    messages.push({ role: "user", content: parts });
  }
  const res = await call("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    signal: o.signal,
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, stream: true, stream_options: { include_usage: true }, messages }),
  });
  let input = 0, output = 0;
  for await (const data of sseLines(res)) {
    if (data === "[DONE]") break;
    const j = parseJson<Record<string, any> | null>(data, null);
    if (!j) continue; // a malformed line: skip it rather than drop the whole answer
    const t = j.choices?.[0]?.delta?.content;
    if (t) o.onText(t);
    if (j.usage) { input = j.usage.prompt_tokens; output = j.usage.completion_tokens; }
  }
  return { input, output, costUsd: estimate(s, input, output) };
}

async function streamGemini(apiKey: string, s: LlmSettings, o: ChatOptions): Promise<Usage> {
  const { model } = s;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  const contents = o.turns.map((t) => ({
    role: t.role === "assistant" ? "model" : "user",
    parts: [
      ...(t.attachments ?? []).map((a) => (a.text !== undefined ? { text: `<file name="${a.name}">\n${a.text}\n</file>` } : { inlineData: { mimeType: a.mime, data: a.data } })),
      { text: t.text },
    ],
  }));
  const res = await call(url, {
    method: "POST",
    signal: o.signal,
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: fullSystem(o) }] }, contents }),
  });
  let input = 0, output = 0;
  for await (const data of sseLines(res)) {
    const j = parseJson<Record<string, any> | null>(data, null);
    if (!j) continue;
    for (const p of j.candidates?.[0]?.content?.parts ?? []) if (p.text) o.onText(p.text);
    if (j.usageMetadata) { input = j.usageMetadata.promptTokenCount ?? 0; output = (j.usageMetadata.candidatesTokenCount ?? 0) + (j.usageMetadata.thoughtsTokenCount ?? 0); }
  }
  return { input, output, costUsd: estimate(s, input, output) };
}

/** Prompt builders for course study tasks. Output language follows the UI language. */
export const prompts = {
  system(lang: string, who: "student" | "staff" = "student", where = "") {
    const language = `Answer in ${lang === "he" ? "Hebrew" : "English"} unless the user writes in another language.`;
    const style = "This is a conversation: keep answers focused and readable (short paragraphs, headings and lists where they help, Markdown). Ask a short clarifying question when the request is ambiguous. When the material in <material> is the source of a point, say which section it comes from; say plainly when the material is not enough, and mark general knowledge as such. Write formulas as $...$ or $$...$$, and code in fenced blocks with the language. Courses may have a name the student chose; use that name.";
    const ctx = where ? ` The conversation is about: ${where}.` : "";
    if (who === "staff") return `You are a teaching assistant inside Havruta, helping a member of a course's teaching staff (TA or lecturer).${ctx} ${language} ${style} You may write exercises, full solutions, rubrics and announcements for them.`;
    return `You are a study partner inside Havruta, a learning app for university students.${ctx} ${language} ${style} Help the student learn: explain, give hints, quiz them, check their reasoning and point to mistakes. Do not write graded work (homework answers, code or text to hand in) for them to submit as their own; when asked, offer a guided path or a similar worked example instead.`;
  },
};
