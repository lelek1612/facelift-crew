# draft: mail draft (no model, sends nothing)

1. `draft/draft <slug> [--name NAME] [--variant a|b]`: a mail with a link to the demo. Reads the business facts file, `manifest.tsv` and `do-not-contact.csv`; writes `-mail.txt`, `-mail.html`, `-draft.env`; ends with `send-mail.sh --dry-run`.
2. `draft/draft <slug> --variant v4 --observation "<Sentence.>"`: a short text mail without a demo or a link to it.
3. Refuses (`DRAFT FAIL`) when the address or domain is on the do-not-contact list, the address, source or name is missing, the demo variant has no published demo, or the dry-run fails.
4. A/B test: without `--variant` the assignment follows the parity of the sha1 of the slug.
5. `live-check.mjs <url>` checks the observation live (through `scout/`); if the tool fails, the fallback text is used, no guessing.
6. Every draft gets an unsubscribe token (file outside the repo; `unsubscribe/` service).
7. It will not run on its own: the HTML templates and footers (`mail-templates/`), `send-mail.sh` and this tool's tests are not part of the repo. Prices in the text are `[PRICE]` placeholders.
