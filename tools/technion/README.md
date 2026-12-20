# Technion course collector

`courses_to_json.py` is a copy of
[technion-sap-info-fetcher](https://github.com/michael-maltsev/technion-sap-info-fetcher)
by Michael Maltsev (commit 8c8281f), under the GNU GPL v3 in `LICENSE`.
It reads the Technion's public course catalog (SAP portal). It runs on its own in a
GitHub workflow and is not part of the Havruta web app.

Havruta runs it every week in `.github/workflows/schedule-data.yml`:

```bash
pip install requests tqdm
python -u courses_to_json.py last-3 'out/courses_{year}_{semester}.json' \
  --last-semesters-output-file out/last_semesters.json --run-postprocessing
```
