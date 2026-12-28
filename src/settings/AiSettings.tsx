/** The student's own AI key: provider, model and a monthly budget. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Card, Field, Input, Select } from "../components/ui";
import { SecretInput } from "../components/secret";
import { AppIcon } from "../components/ui/AppIcons";
import { vault } from "../crypto/vault";
import { setKV } from "../db/db";
import { DEFAULT_LLM, MODELS, getLlmSettings, keyName, monthSpend, priceOf, type LlmSettings, type Provider } from "../llm/client";

export function AiSettings() {
  const { t } = useTranslation();
  const [s, setS] = useState<LlmSettings>(DEFAULT_LLM);
  const [key, setKey] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [spent, setSpent] = useState(0);
  const [msg, setMsg] = useState("");

  useEffect(() => { getLlmSettings().then(setS); monthSpend().then(setSpent); }, []);
  useEffect(() => { vault.get(keyName(s.provider)).then((k) => setHasKey(!!k)); }, [s.provider]);

  const update = async (patch: Partial<LlmSettings>) => {
    const next = { ...s, ...patch };
    if (patch.provider) next.model = MODELS[patch.provider][0].id;
    setS(next);
    await setKV("settings.llm", next);
  };

  // Costs are known only for the listed models; for any other the budget can't be kept, so say so.
  const model = MODELS[s.provider].find((m) => m.id === s.model && m.outPerM > 0), guess = model?.estimated ? model : undefined, listed = !!model && !guess, priced = !!priceOf(s);
  const own = s.prices?.[s.model] ?? { in: guess?.inPerM ?? 0, out: guess?.outPerM ?? 0 };
  const price = (k: "in" | "out") => (
    <Field label={t(`settings.price.${k}`)}>
      <Input type="number" min={0} step="any" dir="ltr" value={own[k] || ""} onChange={(e) => update({ prices: { ...s.prices, [s.model]: { ...own, [k]: Math.max(0, Number(e.target.value)) } } })} />
    </Field>
  );
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold"><AppIcon n="sparkles" /> {t("settings.ai")}</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t("settings.provider")}>
          <Select value={s.provider} onChange={(e) => update({ provider: e.target.value as Provider })}>
            <option value="anthropic">Anthropic (Claude)</option>
            <option value="openai">OpenAI</option>
            <option value="gemini">Google Gemini</option>
          </Select>
        </Field>
        <Field label={t("settings.model")}>
          {s.provider === "anthropic" ? (
            <Select value={s.model} onChange={(e) => update({ model: e.target.value })}>
              {MODELS.anthropic.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </Select>
          ) : <Input dir="ltr" value={s.model} onChange={(e) => update({ model: e.target.value })} />}
        </Field>
      </div>
      <Field label={t("settings.apiKey")} hint={t("settings.keyHint")}>
        <div className="flex gap-2">
          <SecretInput dir="ltr" placeholder={hasKey ? "••••••••" : ""} value={key} onChange={(e) => setKey(e.target.value)} />
          <Button onClick={async () => { if (!key.trim()) return; await vault.set(keyName(s.provider), key.trim()); setKey(""); setHasKey(true); setMsg(t("settings.keySaved")); }}>{t("common.save")}</Button>
          {hasKey && <Button variant="ghost" onClick={async () => { await vault.remove(keyName(s.provider)); setHasKey(false); }}>{t("common.delete")}</Button>}
        </div>
      </Field>
      {!listed && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-own-price>{price("in")}{price("out")}</div>}
      {guess && !s.prices?.[s.model] && <p className="text-xs text-slate-600" data-estimated>{t("settings.estimated")}</p>}
      <Field label={t("settings.budget")}>
        <Input type="number" min={0} step={1} disabled={!priced} value={s.monthlyBudgetUsd} onChange={(e) => update({ monthlyBudgetUsd: Number(e.target.value) })} />
      </Field>
      <p className="text-xs text-slate-500">{priced ? t("settings.spent", { amount: spent.toFixed(2) }) : t("settings.noPrice")}</p>
      {msg && <Alert tone="success">{msg}</Alert>}
    </Card>
  );
}
