# send: the only tool that sends mail (no model)

1. `send/send-mail --dry-run <slug> [--followup]`: prints the MIME message.
2. `send/send-mail --approve <slug>`: **for the human, in a real terminal.** Shows recipient, subject and text; you type the recipient address. The approval is tied to exactly this content.
3. `MAIL_APPROVED_TASK=<card id> send/send-mail <slug>`: sends. Refuses without an approval, after any change to the draft, for a do-not-contact address, for a second mail to the same address, or above `limits.mails_per_day`.
4. Log: `data/state/sent-log.txt`. When the SMTP connection breaks mid-send the entry stays and the tool says the state is unknown: check the mailbox before removing the line.

The approval is a process gate, not authentication: an agent with shell access could forge it. Do not give the mail password to anything you would not trust with sending.
