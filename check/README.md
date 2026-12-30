# check: the demo is measured by a script, not a model
1. Run: `check/check <demo-dir> [--url http://127.0.0.1:PORT/] [--out dir] [--no-lighthouse] [--pii file]`. Without `--url` the script starts its own static server on a free port and stops it.
2. Result: `check-result.json` + 4 screenshots (`first-screen-390/1280.png`, `full-390/1280.png`) in `--out` (default `./check-result-<dir>`). Exit code: 0 = no FAIL, 1 = FAILs present, 2 = tool error.
3. Checks (PASS/FAIL + numbers): 1 scroll and protruding elements (320-1920), 2 targets ≥ 44×44 (320/360/390, no exception for links in text), 3 AA contrast from computed style (390 and 1280, 5 worst pairs), 4 links, 5 external resources/console/HTTP ≥ 400, 6 meta and semantics, 7 Lighthouse mobile (≥ 90), 8 personal data, 9 demo footer, 10 screenshots, 11 submitting form (static: action=formularz/, method=post, honeypot `website`, field `t`, privacy notice; a demo form without action is skipped).
4. Checks every `.html` file in the directory; screenshots and Lighthouse cover `index.html`. Time: about 20 s per page.
5. Installation: nothing global. Dependencies (`playwright-core`, `lighthouse`, `chrome-launcher`) are local; `check` runs `npm ci` itself on first run (internet is needed only then). After that it works offline, with Chromium from `~/.cache/ms-playwright` (revision 1243).
6. Lighthouse mobile (simulated throttling): performance varies with machine load; check 7 reports the load average and core count (retries: section at the end). With `noindex` in the demo the `is-crawlable` audit is skipped, otherwise SEO would drop to about 63 for something intentional. `noindex` is accepted from meta robots or the `X-Robots-Tag` response header; on a local server (127.0.0.1/localhost) without either, the result is “unverified: header is set by publish-demo”, not a P0 FAIL (P0 only with `--url` on another host).
7. Personal data: patterns in `pii-patterns.txt` (one line = one case-insensitive pattern, `re:` = regex). The file is local only (`.gitignore`), do not copy it into demos; the repo has the template `pii-patterns.example.txt`. A missing file = FAIL. Patterns are masked in the report.
8. All files in the demo directory are scanned (including `PLAN.md`, `DESIGN.md`), so keep working notes outside the demo directory.
9. Limitations: text contrast over an image or gradient background is not computed, only reported as “unverified”; external links are checked for syntax only (offline).
10. Error priorities: P0 blocks publishing (personal data, noindex, demo footer), P1 acceptance criteria (scroll, targets, contrast, links, resources, Lighthouse), P2 quality (meta).

## Demo footer text
Check 9 looks for the Polish wording used on Polish demo websites (“Wersja pokazowa.” …) or its English equivalent (“Demo version.” …); the exact phrases are in `check.mjs`.

## Lighthouse: retries under load
- Performance < 90: up to 2 retries (max 3 runs in total); before a retry, when load > cores/2, it waits up to 60 s for it to drop.
- The check result = the best run (a11y, best-practices, SEO from the same run); the first run ≥ 90 ends the measurement without retries.
- Best ≥ 90 after a retry: PASS with the note “after retry (runs: 87, 99; load 3.5)”.
- All < 90: FAIL P1, the message includes all results and the load average.
- Test: `LH_FAKE_PERF="87,99"` overrides performance of successive runs (tests only).

## Time limits and containers
- One Lighthouse run is cut off after 90 s (`CHECK_LH_TIMEOUT_S`), check 7 then FAILs; the whole check after 600 s (`CHECK_TIMEOUT_S`), exit 2.
- Containers need `--init` and at least `--shm-size=1g`. With 64 MB `/dev/shm` and no init process Chrome crashes or hangs.
