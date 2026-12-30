# INSTALL (for the agent doing the setup)

You are setting up this repository for your user. Follow the steps in order; every command is safe to repeat.
Nothing here sends mail or publishes a demo. Run everything from the repository root.

## Ask the user for (do not guess, do not invent)
| What | Goes to |
|---|---|
| Domain whose DNS points to this machine | `server.domain` |
| Their name and sending address | `sender.name`, `sender.email` |
| SMTP host, port, security, user | `[smtp]` |
| SMTP password | **the user writes it into the file themselves** (`smtp.password_file`, `chmod 600`). Never ask for it in chat, never read it |
| Model provider key | **the user adds it themselves** (step 4) |
| Prices (optional) | `[pricing]` |
| Language of the target websites (`en`, `pl`) | `language` |

## Requirements
- Linux with [Hermes](https://hermes-agent.nousresearch.com/docs) installed and on `PATH`; Hermes must run on the machine that serves the demos.
- Python ≥ 3.11, Node ≥ 22 with npm, git, curl, `dig` (`dnsutils` / `bind-utils`).
- Internet access; about 500 MB for Chromium and Node modules.
- A model provider key (default: Anthropic), a domain, a web server with TLS (example: Caddy), a mailbox with SMTP.
- The domain's SPF/DKIM/DMARC are set up by whoever runs the mailbox; this repository does not check them.

## Steps
1. `cp -n config.example.toml config.toml`, then fill it in with the answers above.
2. `./install`
   - Creates the data directory, installs Node dependencies and Chromium, creates the profiles `orchestrator scout copywriter designer reviewer publisher mailer` with their `SOUL.md`, installs the third-party skills and the board `facelift-crew`.
   - Exit 2 `REFUSED` = profiles with these names already exist. **Ask the user**: set `profiles.prefix` (recommended), or with their explicit consent `./install --overwrite-profiles` (the old `SOUL.md` is saved as `SOUL.md.before-facelift-crew`; models are changed).
   - A `FAIL` line: fix the cause and run `./install` again.
3. If Chromium does not start, the user runs `cd check && sudo npx playwright-core install-deps chromium`.
4. Model key: the user runs `hermes -p <profile> setup` or `hermes -p <profile> auth add <provider>` for each profile (or has it in the default profile, which new profiles share).
5. Web server (the user's consent is needed before touching a running server):
   `DEMO_DOMAIN=<domain> DEMO_WEBROOT=$PWD/data/public caddy run --config deploy/Caddyfile` (or copy the rules into their server: `/demo/<24 hex>/` static with `X-Robots-Tag: noindex`, no listing; `/unsubscribe/*` to `127.0.0.1:8089`). The web server user must be able to read `data/public`.
6. Unsubscribe service: `deploy/unsubscribe.service`.
7. Gateway (it dispatches the cards): `hermes gateway install && hermes gateway start`.
8. Daily: `publish/demo expire --run` (cron).
9. `./doctor` until it exits 0. Show the user every remaining `FAIL` and `WARN`.

## Try it without a domain or mailbox
Set `server.domain = "http://127.0.0.1:8000"`, `smtp.host = "127.0.0.1"`, `smtp.port = 8025`, `smtp.security = "none"`, `smtp.user = ""`; run `publish/local-server 8000` and any local SMTP sink on 8025.
`python3 tests/test_v1.py` does this with its own stubs.

## First business
1. Check the plan: `chain/chain <slug> --name "<Business>" --url <url> --dry-run --show-bodies`.
2. After the user says "go": the same command without the flags (or ask the `orchestrator` profile to do it).
3. Eight cards are created; the send card stays blocked. When the draft card is done, **the user** reads the mail and, in their own terminal, runs `send/send-mail --approve <slug>`, then unblocks the send card. Do not do either for them.

## Uninstall
`hermes profile delete <name>` for the seven profiles, `hermes kanban boards rm facelift-crew`. Demos: `publish/demo remove <slug>`. Data stays in `data/`.
