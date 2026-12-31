# INSTALL (for the agent doing the setup)

You are setting up this repository for your user. Follow the steps in order; every command is safe to repeat.
Nothing here sends mail or publishes a demo. Run everything from the repository root.

## Ask the user for (do not guess, do not invent)
| What | Goes to |
|---|---|
| Domain whose DNS points to this machine | `server.domain` |
| Their name and sending address. The address must be real: it is also the contact in the User-Agent sent to OpenStreetMap, which answers 403 to placeholders such as `@example.org` (no map, `qa` fails) | `sender.name`, `sender.email` |
| SMTP host, port, security, user | `[smtp]` |
| SMTP password | **the user writes it into the file themselves** (`smtp.password_file`, `chmod 600`). Never ask for it in chat, never read it |
| Model login | **the user logs in themselves** (step 2), in their own terminal |
| Prices (optional) | `[pricing]` |
| Language of the target websites (`en`, `pl`) | `language` |

## Requirements
- Linux with [Hermes](https://hermes-agent.nousresearch.com/docs) installed and on `PATH`; Hermes must run on the machine that serves the demos.
- Python ≥ 3.11, Node ≥ 22 with npm, git, curl, `dig` (`dnsutils` / `bind-utils`).
- Internet access; about 500 MB for Chromium and Node modules.
- System libraries for Chromium (a bare server or container image lacks them). Installing them needs a person with root: after step 3, `cd check && sudo npx playwright-core install-deps chromium` (Debian/Ubuntu; without `sudo` when already root).
- A model subscription logged in to Hermes, a domain, a web server with TLS (example: Caddy), a mailbox with SMTP.
- In a container: start it with `--init` and at least `--shm-size=1g` (Chromium and Lighthouse fail or hang with the Docker default of 64 MB and no init process).
- The domain's SPF/DKIM/DMARC are set up by whoever runs the mailbox; this repository does not check them.

## Models: the existing subscription
The agents use a subscription that is already logged in to Hermes: Claude (OAuth), ChatGPT/Codex, Nous Portal, xAI Grok or MiniMax. No API key is needed, and a paid API key is never used unless you ask for it.
- Nothing logged in: the user runs `hermes model`, or `hermes auth add anthropic --type oauth` / `hermes auth add openai-codex` / `hermes auth add nous`. A Claude Code login alone counts only once Hermes is set to Anthropic.
- `./install` and `./doctor` say which subscription was found and whether each profile sees it. New profiles share the default profile's logins and get no copy of its API keys.
- A provider that has both a subscription and an API key is refused, because Hermes may bill the key (an Anthropic API key even hides the Claude login). Remove the key from Hermes (with the user's consent), use another subscription, or choose the key on purpose.
- Pay per use instead: `models.auth = "api-key"` and `models.provider` in `config.toml`; the user adds the key with `hermes auth add <provider> --type api-key`.
- Other providers with a subscription login: set `models.provider`, `light`, `design` and `review` yourself.

## Steps
1. `cp -n config.example.toml config.toml`, then fill it in with the answers above.
2. Model login (see above); `hermes auth list` shows what is there.
3. `./install`
   - Creates the data directory, installs Node dependencies and Chromium, creates the profiles `orchestrator scout copywriter designer reviewer publisher mailer` with their `SOUL.md`, installs the third-party skills and the board `facelift-crew`.
   - Exit 2 `REFUSED` = profiles with these names already exist. **Ask the user**: set `profiles.prefix` (recommended), or with their explicit consent `./install --overwrite-profiles` (the old `SOUL.md` is saved as `SOUL.md.before-facelift-crew`; models are changed).
   - Exit 3 = everything is installed but there is no usable subscription: the message says what to do; then run `./install` again.
   - A `FAIL` line: fix the cause and run `./install` again.
4. If Chromium does not start, system libraries are missing: ask the user to run `cd check && sudo npx playwright-core install-deps chromium` (see Requirements). The browser itself needs no setting: the tools find it even when a worker's `HOME` is its profile directory (`PLAYWRIGHT_BROWSERS_PATH`, if set, wins).
5. Web server (the user's consent is needed before touching a running server):
   `DEMO_DOMAIN=<domain> DEMO_WEBROOT=$PWD/data/public caddy run --config deploy/Caddyfile` (or copy the rules into their server: `/demo/<24 hex>/` static with `X-Robots-Tag: noindex`, no listing; `/unsubscribe/*` to `127.0.0.1:8089`). The web server user must be able to read `data/public`.
6. Unsubscribe service: `deploy/unsubscribe.service`.
7. Permanent gateway (it dispatches the cards and runs cron): `hermes gateway install && hermes gateway start`. Without a service manager (typical in a container), keep `hermes gateway run --replace` running instead (its own terminal or the container's process manager). `hermes gateway status` saying "running" is not enough: a chat starts a temporary gateway (`--idle-exit`, `--sessions-only`: it exits when idle or runs no cron), and `./doctor` reports that as `FAIL`. If Hermes does not let you (re)start the gateway, ask the user to run the command.
8. Daily: `publish/demo expire --run` (cron).
9. `./doctor` until it exits 0. Show the user every remaining `FAIL` and `WARN`.

## Try it without a domain or mailbox
Set `server.domain = "http://127.0.0.1:8000"`, `smtp.host = "127.0.0.1"`, `smtp.port = 8025`, `smtp.security = "none"`, `smtp.user = ""`, any `sender.name`, and a real `sender.email` (for the map). Steps 1-4 and 7 stay; instead of steps 5 and 6 run these four, each in its own terminal (or in the background):

```sh
python3 publish/local-smtp-sink 8025                                   # prints mails, delivers nothing
python3 publish/local-server 8000                                      # demos, and /unsubscribe/ forwarded to 8089
python3 unsubscribe/unsubscribe.py                                     # the unsubscribe service on 8089
python3 -m http.server 8081 --bind 127.0.0.1 -d examples/mock-site     # a made-up business website
```
Then use the slug `example-bakery`, name `Example Bakery`, URL `http://127.0.0.1:8081/`. The business is made up; its page gives a public square as the address so that the map works. Give `chain/chain` the same address: `--address "Trafalgar Square, London"`.

`python3 tests/test_v1.py` does the same with its own stubs.

## First business
1. Check the plan: `chain/chain <slug> --name "<Business>" --url <url> --dry-run --show-bodies`.
2. After the user says "go": the same command without the flags (or ask the `orchestrator` profile to do it).
3. Eight cards are created; the send card stays blocked. When the draft card is done, **the user** reads the mail and, in their own terminal, runs `send/send-mail --approve <slug>`, then unblocks the send card. Do not do either for them.

## Uninstall
`hermes profile delete <name>` for the seven profiles, `hermes kanban boards rm facelift-crew`. Demos: `publish/demo remove <slug>`. Data stays in `data/`.
