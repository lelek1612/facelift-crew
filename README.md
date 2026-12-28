# local-web-redesign-tools

A personal project: a multi-agent pipeline that prepares website redesign demos for local businesses, drafts the outreach mail and tracks what happens next.
This repo holds the agent roles, the orchestration rules and the deterministic tools. Steps that do not need a language model were moved into scripts.

## Agents

Agents are [Hermes](https://hermes-agent.nousresearch.com/docs) profiles that hand work over through a kanban board. Role descriptions are in [`agents/`](agents/) (in Polish).

| Agent | Role |
|---|---|
| Adam | Orchestrator and outreach: creates the cards, reports to the owner |
| Lena | Scout: finds and pre-qualifies businesses |
| Marta | Facts and copy from the business's own public site; runs the mail draft step |
| Iga | UI/UX design of the demo page |
| Wanda | Design critique and QA |
| Konrad | Publishes the demo |
| Ember | Sends the mail |

## Chain

Lena (search) → **owner picks a business** → Marta (facts, copy) → Iga (demo) → Wanda (critique) → Iga (one fix round) → Wanda (verification) → Konrad (publish) → Marta (draft, script) → **owner approves the mail** → Ember (send).

[`chain/`](chain/) creates the whole sequence as dependent cards. The send card starts blocked.

## Human in the loop

- The owner picks the business and says "go" before a chain starts.
- By default the owner approves the full mail text before it is sent. Extra fix rounds, disputed verdicts, prices and client conversations are also the owner's.

Details: [`orchestration/`](orchestration/).

## Tools

| Folder | What it does |
|---|---|
| `scout/` | Finds businesses in OpenStreetMap and checks their websites, including mobile layout |
| `check/` | Measures a demo site (layout, forms, Lighthouse) |
| `qa/` | Mechanical part of QA with a PASS/FAIL report |
| `seo-check/` | Mechanical SEO checks |
| `photos/` | Fetches and resizes images |
| `mapimg/` | Static OpenStreetMap image with a pin |
| `mailcheck/` | E-mail address verification |
| `wypisz/` | One-click unsubscribe service (RFC 8058) |
| `chain/` | Creates the card chain for one business |
| `draft/` | Builds the mail draft |
| `report/` | Delivery report after a chain |
| `delivery/` | Reads the mail server log for delivery status |
| `feedback/` | Sent, bounced, replies, demo visits |
| `followup/` | Drafts one follow-up |
| `lib/` | Demo base URL |

## What is not included

Client demos and data, the project wiki, mail templates and the send script, the demo template and publishing scripts, third-party skills, profile configs and secrets.
Domains, addresses and prices are placeholders. Several tools depend on the missing parts and will not run standalone. Tool documentation is in Polish.
