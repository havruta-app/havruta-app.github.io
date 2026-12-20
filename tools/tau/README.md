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
