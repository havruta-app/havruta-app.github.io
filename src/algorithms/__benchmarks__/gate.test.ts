/**
 * The gate: the tiny net may be used for a task only where the rules with it beat the rules alone, on sentences neither was
 * built on, without more false finds. `npm run test:algo` prints both.
 */
import { describe, expect, it } from "vitest";
import * as BLIND from "./blind";
import { mailWith, messagesWith, recordingsWith, type Ask } from "./hybrid";
import * as MAIL from "./mail";
import { HELD, LETTERS, NOW } from "./messages";
import * as REC from "./recordings";
import { f1, label, line, mail, messages, recordings, type Score } from "./run";
import * as SEALED from "./sealed";
import { USED, ask, unpack } from "../tinyNet";
import { PACKED } from "../tinyWeights";

const net = unpack(PACKED), second: Ask = (task, text) => ask(net, task, text), today = new Date(NOW).setHours(0, 0, 0, 0);
const read = messagesWith(second), withNet = (t: string, s: string) => read(t, s, NOW).filter((e) => !e.date || e.date.getTime() >= today).map(label);
const SETS = {
  intent: [[...HELD, ...LETTERS], BLIND.MESSAGES, SEALED.MESSAGES].map((c) => [messages(c), messages(c, withNet)]),
  mail: [MAIL.HELD, BLIND.MAIL, SEALED.MAIL].map((c) => [mail(c), mail(c, mailWith(second))]),
  recording: [[...REC.HELD, ...REC.FRESH], BLIND.RECS, SEALED.RECS].map((c) => [recordings(c), recordings(c, recordingsWith(second))]),
};
const add = (xs: Score[]) => xs.reduce((a, s) => ({ tp: a.tp + s.tp, fp: a.fp + s.fp, fn: a.fn + s.fn, exact: a.exact + s.exact, n: a.n + s.n, misses: [...a.misses, ...s.misses] }));
describe("may the tiny net be used?", () => {
  for (const [task, sets] of Object.entries(SETS)) it(task, () => {
    ["held out", "blind", "sealed"].forEach((n, i) => console.log(`${line(`${task}, ${n}: rules`, sets[i][0])}\n${line(`${task}, ${n}: with net`, sets[i][1])}`));
    const rules = add(sets.map((s) => s[0])), both = add(sets.map((s) => s[1])), pass = f1(both) > f1(rules) && both.fp <= rules.fp;
    console.log(`${line(`${task}, together: rules`, rules)}\n${line(`${task}, together: with net`, both)}\n=> ${pass ? "PASS" : "NO"} (false finds ${rules.fp} -> ${both.fp})`);
    expect(pass, "USED in tinyNet.ts must say what the numbers say").toBe(USED[task as keyof typeof USED]);
  });
});
