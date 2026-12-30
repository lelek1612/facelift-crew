# Facelift Crew

A personal project: a multi-agent pipeline that prepares website redesign demos for local businesses, drafts the outreach mail and tracks what happens next.
This repo holds the agent roles, the orchestration rules and the deterministic tools. Steps that do not need a language model were moved into scripts.

## Install

Give this repository to your agent and tell it to **follow [`INSTALL.md`](INSTALL.md)**. The agents run on the model subscription you are already logged in to in Hermes (no API key needed). In short: fill in `config.toml`, run `./install`, then `./doctor` until nothing is missing. Missing pieces and limits: [`docs/GAPS.md`](docs/GAPS.md).

**You alone are responsible for consent and for complying with the laws on unsolicited e-mail and personal data where you and your recipients are.**

## Agents

Agents are [Hermes](https://hermes-agent.nousresearch.com/docs) profiles that hand work over through a kanban board. Role descriptions are in [`agents/`](agents/).

| Agent | Role |
|---|---|
| Orchestrator | Runs the outreach: creates task cards and reports to the owner |
| Scout | Finds and pre-qualifies businesses |
| Copywriter | Collects facts and writes copy from the business's public website; runs the mail draft |
| Designer | Designs the UI/UX of the demo site |
| Reviewer | Design critique and QA |
| Publisher | Publishes the demo |
| Mailer | Sends mail |

## Chain

Scout (search) → **owner picks a business** → Copywriter (facts, copy) → Designer (demo) → Reviewer (critique) → Designer (one fix round) → Reviewer (verification) → Publisher (publish) → Copywriter (draft, script) → **owner approves the mail** → Mailer (send).

[`chain/`](chain/) creates the whole sequence as dependent cards. The send card starts blocked.

## Human in the loop

- The owner picks the business and says "go" before a chain starts.
- Every mail is approved by hand: `send/send-mail --approve <slug>` in the owner's terminal, then the owner unblocks the send card. Extra fix rounds, disputed verdicts, prices and client conversations are also the owner's.

Details: [`orchestration/`](orchestration/).

## Languages

Set `language = "en"` or `"pl"` in `config.toml`: content detection (contact pages, demo footer, facts-file sections, phone numbers) and demo template texts. The mail text is English. To add a language, copy `locales/en.json`, translate the values and set `language` to its name or path.

## Tools

| Folder | What it does |
|---|---|
| `scout/` | Finds businesses in OpenStreetMap and checks their websites, including mobile layout |
| `template/` | Starting point of a demo |
| `check/` | Measures a demo site (layout, forms, Lighthouse) |
| `qa/` | Mechanical part of QA with a PASS/FAIL report |
| `seo-check/` | Mechanical SEO checks (not part of the chain) |
| `photos/` | Fetches and resizes images |
| `mapimg/` | Static OpenStreetMap image with a pin |
| `publish/` | Publishes, removes and expires demos |
| `mailcheck/` | E-mail address verification |
| `send/` | Sends one approved mail over SMTP |
| `unsubscribe/` | One-click unsubscribe service (RFC 8058) |
| `chain/` | Creates the card chain for one business |
| `draft/` | Builds the mail draft |
| `report/` | Delivery report after a chain |
| `delivery/` | Reads the mail server log for delivery status (optional) |
| `feedback/` | Sent, bounced, replies, demo visits (optional) |
| `followup/` | Drafts one follow-up |
| `lib/` | Configuration and language pack loaders, third-party skill list |
| `seed/` | Starting files of the data directory |

## Tests

```sh
python3 tests/test_v1.py          # v1 pieces end to end with local stubs; the browser test needs: (cd check && npm ci)
python3 tests/test_fixes.py       # model subscription detection, local test mode, time limits
python3 chain/test.py && python3 feedback/test.py && python3 followup/test.py
node --test scout/locale.test.mjs
```

## What is not included

Client demos and data, third-party skills (fetched at install time, see [`docs/THIRD_PARTY.md`](docs/THIRD_PARTY.md)) and secrets. `config.toml`, `data/`, demos and `do-not-contact.csv` are git-ignored.
