# Gaps: what the repository needs to be a working stack

v1 = the whole chain for **one business**: scout → facts and copy → demo → critique/QA → publication → mail draft → sending approved by hand.

| Item | Before v1 | Now |
|---|---|---|
| Demo template | missing | added (`template/`), own generic skeleton, en/pl texts |
| Publishing and removing demos, expiry | missing | added (`publish/demo`), same machine only |
| Web server setup | missing | example added (`deploy/Caddyfile`); DNS and installing Caddy are manual |
| Send script | missing | added (`send/send-mail`), SMTP, human approval of the exact text |
| Mail templates and footers | missing | added (`mail-templates/`), English only |
| do-not-contact list | read by tools, never created | created by `./install`; checked at draft and at send; `@domain` entries now match |
| Unsubscribe service | code only | wired to config; `unpublish-queue` added; systemd unit example |
| Data directory (facts format, design rules, pipeline, status) | missing (external wiki) | added (`seed/`), newly written |
| Configuration | paths, domain and sender hard-coded | one file, `config.toml` |
| Agent profiles | role descriptions only | created by `./install` |
| SOUL.md | missing | `agents/<role>.md` plus the local paths |
| Own project skills | none | none needed: the SOUL files and card briefs carry the instructions |
| Third-party skills | named, not provided | fetched by `./install` (`docs/THIRD_PARTY.md`) |
| Kanban board | assumed to exist | created by `./install` |
| Dependencies | no lock files, Chromium assumed | lock files added; `./install` runs `npm ci` and downloads Chromium |
| Installer, health check, instructions for an agent | missing | `./install`, `./doctor`, `INSTALL.md` |
| Tests | `chain`, `feedback`, `followup`, `scout` language test | plus `tests/test_v1.py` |
| Per-tool test suites of `check`, `qa`, `photos`, `mapimg`, `scout`, `seo-check`, `draft`, `unsubscribe` | referenced, not in the repository | still missing (the references were removed); partly covered by `tests/test_v1.py` |
| `delivery/`, `feedback/` | tied to a specific mail server and mailbox client | paths come from the config; **optional, not verified**: `delivery/` reads `docker logs mail-server`, `feedback/` needs `himalaya` |
| `followup/` | needs the send script | works with `send/send-mail <slug> --followup` |
| `seo-check/` | written for one website (`example.com` built in) | unchanged, **not part of the chain** |
| Publishing to a remote server | none | **not in v1**: run Hermes on the web server or mount the web root |
| Mail text in other languages | none | **not in v1**: the mail is English; `locales/` covers site detection and demo texts |
| `letter` (paper letters) | not in the repository | **out of v1 scope** |
| `pewniaki` (automatic pipeline) | not in the repository | **out of v1 scope** |
