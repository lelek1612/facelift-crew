# chain: the card chain for a business on the kanban board (no model)

1. Usage: `chain/chain <slug> --name NAME --url URL [--industry --address --place --why --email --email-source --scope --hours --similar --after <id>] [--dry-run [--show-bodies]]`.
2. Creates 8 cards in order, each with `--parent` on the previous one: Copywriter (facts), Designer (demo), Reviewer (critique), Designer (fixes), Reviewer (verification), Publisher (publication), Copywriter (mail draft), Mailer (sending, `--initial-status blocked`).
3. Subscribes only the draft card and checks in `kanban.db` that the business has exactly one subscription. Chat id: env `CHAIN_CHAT_ID`.
4. Exit codes: 0 ok, 1 creation or verification error, 2 cards for the business already exist. No rollback on a failure halfway.
5. Designer skills: by default `hallmark` + `design-md` + `modern-web-guidance`; `--no-hallmark` replaces `hallmark` with `frontend-design`. The skills are not part of this repo.
6. Test: `python3 chain/test.py` (fake `hermes`, temporary database).
