/** npm run test:algo prints the scores; every run fails when one falls below its floor. How the sets were made: README.md here. */
import { describe, expect, it } from "vitest";
import * as MAIL from "./mail";
import { DEV, HELD, LETTERS } from "./messages";
import * as BLIND from "./blind";
import * as SEALED from "./sealed";
import { LIVE, LIVE_SEALED } from "./live";
import * as REC from "./recordings";
import { f1, line, live, mail, messages, recordings, type Score } from "./run";

const show = (name: string, s: Score, floor: number) => { console.log(line(name, s) + (s.misses.length ? `\n   ${s.misses.join("\n   ")}` : "")); expect(f1(s), name).toBeGreaterThanOrEqual(floor); };
describe("algorithms", () => {
  it("blind and sealed", () => { for (const [n, B] of [["blind", BLIND], ["sealed", SEALED]] as const) { show(`messages, ${n}`, messages(B.MESSAGES), 0.94); show(`mail, ${n}`, mail(B.MAIL), 0.92); show(`recordings, ${n}`, recordings(B.RECS), 0.95); } });
  it("messages", () => { show("messages, built on", messages(DEV), 0.97); show("messages, held out", messages(HELD), 0.95); show("messages, whole letters", messages(LETTERS), 0.9); });
  it("real semester messages", () => { show("messages, real cases", live(LIVE), 0.97); show("messages, real cases, sealed", live(LIVE_SEALED), 0.95); });
  it("course of an email", () => { show("mail, built on", mail(MAIL.DEV), 0.95); show("mail, held out", mail(MAIL.HELD), 0.92); });
  it("recordings", () => { show("recordings, built on", recordings(REC.DEV), 0.95); show("recordings, held out", recordings(REC.HELD), 0.95); show("recordings, written after", recordings(REC.FRESH), 0.92); });
});
