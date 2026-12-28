# feedback: report after sending (no model, sends nothing)

1. `feedback/feedback [--update-status]`: sent, delivered, bounced, replies, demo visits and days to expiry.
2. Sources (read-only): sent logs, `delivery.tsv` (made by `delivery/`), mailboxes through `himalaya`, `manifest.tsv`, demo visit log (time, token, code, truncated IP, marker, `src`).
3. When a source is missing, the report says "NO DATA", not "0". Own traffic (env `FB_VPS_IP`, `FB_OWNER_IP`) and Telegram bots are excluded.
4. `--update-status` rewrites the business's row in `status.md` and commits that file.
5. Test: `python3 feedback/test.py`.
