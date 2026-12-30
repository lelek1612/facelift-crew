# Pipeline for one business

1. The owner picks the business (from Scout's list or a URL) and says "go".
2. Orchestrator checks `do-not-contact.csv`, then runs `chain/chain`.
3. **Facts (stage 3):** Copywriter writes `businesses/<slug>.md` from the business's own website (format: `businesses/_template.md`).
   **Copy (stage 3a):** `businesses/<slug>-copy.md`, only sentences backed by facts (example: `businesses/example-copy.md`).
4. Designer builds the demo, Reviewer critiques it, one fix round, Reviewer verifies, Publisher publishes.
5. `draft/draft <slug>` prepares the mail. The send card stays blocked.
6. The owner reads the mail, runs `send/send-mail --approve <slug>` and unblocks the card.

Stop and ask the owner when: no public e-mail, the business is on the do-not-contact list, the site is an online shop or a chain, a tool keeps failing.
"Don't write again" = a row in `do-not-contact.csv` and `publish/demo remove <slug>`.
