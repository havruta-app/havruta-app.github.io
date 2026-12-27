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

"Before" is scored kindly: 2.0.0 only knew new events, so for a moved exam its new date alone counted as right.
