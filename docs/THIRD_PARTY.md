# Third-party skills

None of them is stored in this repository; `./install` fetches each from its source (`lib/skills.py`).
Checked on 2026-12-30.

| Skill | Source | Fetched with | Licence | How the licence was established |
|---|---|---|---|---|
| hallmark | https://github.com/Nutlope/hallmark, `skills/hallmark`, commit `04977e15f3dfd6ee4b74c887dac3eb52665d6c92` | `git fetch` of that commit (the Hermes index entry is stale) | MIT, "Copyright (c) 2026 Hallmark contributors" | `LICENSE` in the repository and in the skill directory |
| design-md | Hermes official optional skills, `official/creative/design-md` | `hermes skills install` | MIT | `license: MIT` in its `SKILL.md`. The DESIGN.md format itself is Google's; its licence was not checked |
| modern-web-guidance | https://github.com/GoogleChrome/modern-web-guidance | `hermes skills install` | code Apache-2.0, guides CC-BY 4.0 | the repository README. At run time the skill also calls `npx modern-web-guidance@latest` (npm package, not pinned; its licence file was not checked) |
| frontend-design | https://github.com/anthropics/skills, `skills/frontend-design` | `hermes skills install` | Apache-2.0 | `LICENSE.txt` in the skill directory |

- hallmark is cloned directly, so it does **not** pass through the Hermes skill security scan. To update, change the commit in `lib/skills.py` after reading the diff.
- The other three are installed at their current upstream version (not pinned).

## Other components fetched at install time
npm: `playwright-core` (Apache-2.0), `lighthouse` (Apache-2.0), `chrome-launcher`, `sharp`, and their dependencies (versions in the `package-lock.json` files; their licences were not audited). Chromium is downloaded by Playwright. Map images use OpenStreetMap data (ODbL, credit kept on the image) under the OSM tile and Nominatim usage policies.

## This repository
It has no `LICENSE` file, so others have no explicit permission to use or change it. That is the owner's decision.
