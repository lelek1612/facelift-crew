# report: report after a business chain (no model)

1. `report/report <slug> [--no-qa] [--qa-out dir] > report.md`. Markdown on stdout; sends nothing and judges nothing.
2. Assembles: demo link and expiry, Reviewer's rating and verdict (card comments), points skipped by Designer, the `qa/` result, calls and cost per profile (`state.db`), the full mail text.
3. Missing data goes to the "Missing data" section, exit code 1.
4. The test based on a real business's data is not part of the repo.
