/**
 * Guided submission: draft first, explicit confirmation before submit-for-grading. In an assignment without drafts
 * Moodle takes every save as the submission itself, so there the confirmation comes before saving.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { db, type Assignment } from "../db/db";
import { isDemo } from "../demo/mode";
import { MoodleError, type MoodleClient } from "../moodle/client";
import { submissionState } from "../moodle/submission";
import { clientFor } from "../moodle/sync";
import { ANY, acceptedList, addFiles, badgeOf, checkFiles, keptFiles, kindOfFile, missingFiles, readRules, sizeText, type FileKind, type Problem, type SubmitRules } from "../moodle/submissionFiles";
import { Alert, Button, Field, Textarea, errMsg } from "./ui";
import { AppIcon, IconBadge, type IconName } from "./ui/AppIcons";
import type { Tone } from "./ui/palette";

const LOOK: Record<FileKind, [IconName, Tone]> = {
  notebook: ["notebook", "orange"], pdf: ["file", "rose"], presentation: ["monitor", "amber"], document: ["text", "sky"], spreadsheet: ["grid", "mint"],
  archive: ["archive", "slate"], image: ["image", "violet"], audio: ["headphones", "pink"], video: ["video", "indigo"], code: ["code", "teal"], other: ["clip", "slate"],
};

export default function GuidedSubmit({ a }: { a: Assignment }) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [rules, setRules] = useState<SubmitRules>(ANY);
  const [kept, setKept] = useState<{ filename: string; filesize?: number }[]>([]);
  const [folder, setFolder] = useState(false);
  const [drag, setDrag] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [drafted, setDrafted] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const reading = useRef<Promise<SubmitRules> | null>(null);

  async function client(): Promise<{ c: MoodleClient; moodleId: number }> {
    const course = await db.courses.get(a.courseId);
    const acc = course && (await db.accounts.get(course.accountId));
    if (!acc) throw new Error("No account");
    return { c: await clientFor(acc), moodleId: course.moodleId };
  }

  const readLimits = async (): Promise<SubmitRules> => {
    try {
      const { c, moodleId } = await client(), r = await c.assignments([moodleId]);
      const x = r.courses.flatMap((y) => y.assignments).find((y) => y.id === a.assignId);
      return readRules(x?.configs, x?.submissiondrafts);
    } catch { return ANY; }
  };

  // The lecturer's limits and what is already handed in, as they are now. When Moodle doesn't say, every file is taken.
  useEffect(() => {
    if (isDemo()) return;
    let on = true;
    void client().then(({ c }) => c.submissionStatus(a.assignId)).then((s) => { if (on) setKept(keptFiles(s)); }, () => {});
    reading.current = readLimits();
    void reading.current.then((r) => { if (on) setRules(r); });
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id]);

  const say = (p: Problem) => p.code === "count" ? t("assign.err.count", { count: rules.maxFiles })
    : p.code === "size" ? t("assign.err.size", { name: p.name, max: sizeText(rules.maxBytes ?? 0) }) : t("assign.err.type", { name: p.name });
  const problems = checkFiles(files, rules);
  const direct = rules.drafts === false;

  // What was saved is no longer what is on screen, so it has to be saved again before the final step.
  const change = (next: File[]) => { setFiles(next); setDrafted(false); setConfirmed(false); setMsg(null); };
  const add = (list: File[]) => { setFolder(false); if (list.length) change(addFiles(files, list)); };

  function failed(e: unknown): string {
    if (!(e instanceof MoodleError)) return errMsg(e);
    if (e.code === "cors") return t("assign.err.network");
    if (e.code === "http413") return t("assign.err.tooBig");
    return t("assign.err.moodle", { msg: e.message });
  }

  async function save() {
    setBusy(true); setMsg(null);
    try {
      const { c } = await client();
      // The limits may still be on their way when the button is pressed.
      let now = (await reading.current) ?? ANY;
      if (now.drafts === undefined) now = await readLimits();
      // Not known: ask as if it is final, never the other way round.
      now = { ...now, drafts: now.drafts ?? false };
      setRules(now);
      if (checkFiles(files, now).length) return;
      if (!now.drafts && !(direct && confirmed)) { setConfirmed(false); setMsg({ tone: "error", text: t("assign.err.confirm") }); return; }
      let draftItemId = 0;
      for (const f of files) draftItemId = await c.uploadDraft(f, draftItemId);
      await c.saveSubmission(a.assignId, { text: text || undefined, draftItemId: draftItemId || undefined });
      // Moodle can accept the save and leave a file out, so look at what it really has, and whether it is handed in.
      const s = await c.submissionStatus(a.assignId).catch(() => null), state = submissionState(s);
      const final = !now.drafts || state === "submitted";
      if (final) { setConfirmed(false); await db.assignments.update(a.id, { submissionStatus: state ?? "submitted" }); }
      if (s) {
        const there = keptFiles(s);
        setKept(there);
        if (files.length) {
          const gone = missingFiles(files, there);
          if (gone.length) { setDrafted(false); setMsg({ tone: "error", text: t("assign.err.dropped", { names: gone.join(", ") }) }); return; }
        }
      }
      setDrafted(!final);
      setMsg({ tone: "success", text: t(final ? "assign.submitted" : "assign.draftSaved") });
    } catch (e) { setMsg({ tone: "error", text: failed(e) }); } finally { setBusy(false); }
  }

  async function finalSubmit() {
    setBusy(true); setMsg(null);
    try {
      await (await client()).c.submitForGrading(a.assignId, true);
      await db.assignments.update(a.id, { submissionStatus: "submitted" });
      setMsg({ tone: "success", text: t("assign.submitted") });
    } catch (e) { setMsg({ tone: "error", text: failed(e) }); } finally { setBusy(false); }
  }

  const limits = [rules.maxFiles && t("assign.maxFiles", { count: rules.maxFiles }), rules.maxBytes && t("assign.maxSize", { size: sizeText(rules.maxBytes) })].filter(Boolean).join(" · ");
  return (
    <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-4" data-submit>
      <h4 className="font-semibold">{t("assign.guidedTitle")}</h4>
      <Alert tone="warn">{t("assign.integrity")}</Alert>
      <Field label={t("assign.text")}><Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <div className="space-y-2">
        <p className="text-sm font-medium text-slate-700">{t("assign.files")}</p>
        <div data-dropzone className={`flex flex-col items-center gap-2 rounded-xl border border-dashed p-4 text-center transition-colors ${drag ? "border-brand-600 bg-brand-50" : "border-slate-300 bg-white"}`}
          onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrag(true); } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false); }}
          onDrop={(e) => {
            e.preventDefault(); setDrag(false);
            if (busy) return;
            // A dragged folder looks like a file that can't be read.
            const items = [...e.dataTransfer.items].filter((x) => x.kind === "file"), dirs = items.map((x) => !!x.webkitGetAsEntry?.()?.isDirectory);
            add([...e.dataTransfer.files].filter((_, i) => !dirs[i]));
            setFolder(dirs.some(Boolean));
          }}>
          <Button type="button" variant="subtle" disabled={busy} onClick={() => input.current?.click()}><AppIcon n="upload" /> {t("assign.pick")}</Button>
          {/* No `accept`, also when the lecturer restricts: some phones and computers grey out endings they don't know (.ipynb). The check is ours, below. */}
          <input ref={input} type="file" multiple={rules.maxFiles !== 1} hidden aria-label={t("assign.files")} onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; if (rules.maxFiles === 1 && l.length) { setFolder(false); change(l); } else add(l); }} />
          <p className="max-w-full text-xs text-slate-600" data-types>{rules.types ? <>{t("assign.onlyTypes")} <bdi dir="ltr" className="break-words font-medium">{acceptedList(rules.types).join(", ")}</bdi></> : t("assign.allTypes")}</p>
          {limits && <p className="text-xs text-slate-500">{limits}</p>}
        </div>
        {folder && <Alert tone="warn">{t("assign.err.folder")}</Alert>}
        {!!files.length && (
          <ul className="rows rounded-xl border border-slate-200 bg-white" data-chosen>
            {files.map((f) => <FileRow key={f.name} name={f.name} size={f.size} bad={problems.some((p) => "name" in p && p.name === f.name)}
              onRemove={busy ? undefined : () => change(files.filter((x) => x !== f))} />)}
          </ul>
        )}
        {!!problems.length && <Alert tone="error"><ul className="space-y-1">{problems.map((p, i) => <li key={i} className="break-words">{say(p)}</li>)}</ul></Alert>}
        {!!kept.length && (
          <div className="space-y-1" data-kept>
            <p className="text-xs font-medium text-slate-600">{t("assign.kept")}</p>
            <ul className="rows rounded-xl border border-slate-200 bg-white">{kept.map((f, i) => <FileRow key={i} name={f.filename} size={f.filesize} />)}</ul>
            {!!files.length && !drafted && <p className="text-xs text-slate-600"><AppIcon n="info" /> {t("assign.replaces")}</p>}
          </div>
        )}
      </div>
      {direct && (
        <div className="space-y-2" data-direct>
          <Alert tone="warn">{t("assign.noDrafts")}</Alert>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" />
            {t("assign.finalConfirm")}
          </label>
        </div>
      )}
      <Button variant={direct ? "primary" : "subtle"} onClick={save} disabled={busy || !!problems.length || (!text && !files.length) || (direct && !confirmed)}>{t(direct ? "assign.final" : "assign.saveDraft")}</Button>
      {drafted && (
        <div className="space-y-2 border-t border-slate-200 pt-3">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" />
            {t("assign.finalConfirm")}
          </label>
          <Button onClick={finalSubmit} disabled={!confirmed || busy}>{t("assign.final")}</Button>
        </div>
      )}
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
    </div>
  );
}

function FileRow({ name, size, bad, onRemove }: { name: string; size?: number; bad?: boolean; onRemove?: () => void }) {
  const { t } = useTranslation();
  const kind = kindOfFile(name), [icon, tone] = LOOK[kind], badge = badgeOf(name);
  return (
    <li className="flex min-h-12 items-center gap-2.5 px-3 py-1.5" data-kind={kind}>
      <IconBadge n={bad ? "alert" : icon} tone={bad ? "rose" : tone} />
      <bdi className="min-w-0 flex-1 truncate text-start text-sm" title={name}>{name}</bdi>
      {badge && <span dir="ltr" className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">{badge}</span>}
      {size !== undefined && <span dir="ltr" className="shrink-0 text-xs tabular-nums text-slate-500 max-sm:hidden">{sizeText(size)}</span>}
      {onRemove && <button type="button" onClick={onRemove} aria-label={t("assign.remove", { name })} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-red-700"><AppIcon n="x" /></button>}
    </li>
  );
}
