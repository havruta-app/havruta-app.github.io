# Tel Aviv University course collector

`tau_tools/` is a copy of the course-catalog part of
[tau-tools](https://github.com/arazimproject/tau-tools) by Arazim Project, under the MIT
license in `LICENSE.md` (copied from commit 36e5af4 of github.com/noam-isaac/tau-tools).
It reads the university's public course search (www.ims.tau.ac.il).

Havruta runs it every week in `.github/workflows/schedule-data.yml`:

```bash
cd "$(mktemp -d)" && PYTHONPATH=/path/to/tools/tau python -m tau_tools.courses 2027
```

writes `courses-2027a.json` and `courses-2027b.json` (academic year 2026/27).
`finish.mjs` (ours) checks the files and writes `info.json`.

Our change to the copy: with `TAU_PREVIOUS=<folder of the last files>`, prerequisites that were already read are
kept, and only new courses and a 13th of the others (a different part every week) are read again.
`tools/while-moving.sh` stops a run that got no new page for 12 minutes; the open project's copy is used then.
