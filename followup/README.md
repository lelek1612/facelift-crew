# followup: one reminder draft (no model, sends nothing)

1. `followup/followup <slug> [--preview]`; sending only after a human approves, like every draft.
2. Refuses when: the template in `mail.md` does not have the status "approved", nothing was sent, a follow-up already exists, the business replied, the mails bounced, the address is on the do-not-contact list, fewer than 7 days have passed, the demo expired, the mailbox is unreadable.
3. Test: `python3 followup/test.py`.
