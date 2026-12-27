# How the algorithms are measured

`npm run test:algo` prints precision, recall and F1 for each set, and every `npm test` fails when one drops below its floor.

All examples are written by hand, by the same author as the engine. No student's message is in here. That makes the scores good for
comparing versions and for catching regressions, and too kind as a promise about real mail.

- **built on**: the engine was written against these.
- **held out**: written before the engine and first scored after it was finished.
- **whole letters**: written after the engine, as complete messages. The first score is the most honest one.

| Set | Before (2.0.0) | First score | Now |
|---|---|---|---|
| Messages, built on (85) | 52.1% | 97.6% | 100% |
| Messages, held out (52) | 61.1% | 97.6% | 98.8% |
| Messages, whole letters (16) | 57.1% | 79.1% | 95.0% |
| Course of an email, built on (34) | 33.3% | 98.0% | 100% |
| Course of an email, held out (20) | 33.3% | 100% | 100% |
| Recordings, built on (31) | 36.4% | 100% | 100% |
| Recordings, held out (21) | 30.8% | 100% | 100% |
| Recordings, written after the scorer (32) | 25.0% | 88.9% | 96.0% |
| Messages, blind (36) | | 55.3% | 98.1% |
| Messages, sealed (24) | 47.4%* | 63.2% | 97.3% |
| Messages, real cases (44) | 5.5% | 90.9% | 100% |
| Messages, real cases, sealed (20) | 6.3% | 83.3% | 100% |
| Course of an email, blind (20) | | 76.2% | 94.7% |
| Course of an email, sealed (10) | | 80.0% | 100% |
| Recordings, blind (19) | | 80.0% | 100% |
| Recordings, sealed (8) | 80.0%* | 100% | 100% |

"Real cases" (`live.ts`) are what went wrong with real semester messages, names and courses replaced, with variations. Their labels ask for
more (the cutoff, the last day, the alternative, what changed in a class), so their "before" is 2.2.0 scored on things it could not say.

\* with the rules of 2.1.3. On wordings nobody prepared for, expect something like the first scores, not the last column.

"Before" is scored kindly: 2.0.0 only knew new events, so for a moved exam its new date alone counted as right.

## The tiny net, and why the app does not use it

`npm run train:tiny` trains a small neural net (3,072 hashed inputs, 12 hidden, whole numbers of one byte; 49 KB, 36 KB gzip)
on about 7,500 made-up sentences. Judged on wordings it had not seen it is right about 67% of the time for messages, 65% for
"is this about a course" and 68% for recording titles.

`gate.test.ts` compares the rules alone with the rules and the net together, on the held out, blind and sealed sets as one:

| Task | Rules | Rules and net | Used |
|---|---|---|---|
| What a message asks | 97.7% | 97.7% | no |
| Course of an email | 98.4% | 96.7% | no |
| Recordings | 98.6% | 97.2%, one more false find | no |

Before the rules learned from the blind set the answer was the same for messages (78.8% both) and mail (88.5% to 88.1%); recordings
gained one item of 80 (90.7% to 92.1%), which the better rules now find by themselves. What did help was the training text: running the
rules over it showed which wordings they missed. Real gains would need real examples, which nobody collects here.
The net is not imported by the app, so it adds nothing to the download. To try again, add wordings to `data.mjs`, train, and run the gate.
