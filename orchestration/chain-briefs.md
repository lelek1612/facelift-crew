# Brief bodies for the autonomous firm chain (copy, fill <...>, pass with --body-file)

Write each to a scratch file first (heredoc with a quoted delimiter). Keep them as short as these: they were accepted by the workers without clarifying rounds.

## 1. Designer fix round (one task, in place)

```
<Business>: demo fix round IN PLACE in <repo>/<slug>-v1/ (do not create a new directory; notes in <slug>-v1-notes/ outside the demo). Reviewer report: `hermes kanban --board <board> show <reviewer-task>` (full comment in task_comments), facts: <wiki>/businesses/<slug>.md, copy: .../<slug>-copy.md, rules: <wiki>/design-guidelines.md.

YOU DO (autonomous mode, orchestration/pipeline.md), in one batch, points <numbers> from the Reviewer list:
<numbered points copied from her list, with her specifics>

YOU SKIP (deliberately): points <numbers> (<reason: costly purely aesthetic redesign / contradicts the owner's decision>). Do not touch what works: <hours, demo form, phones, address, photos>. Do NOT add anything of your own (no new facts, generated images, stock).

Measurements: `qa/qa <slug>-v1 --facts <wiki>/businesses/<slug>.md`; max 2 rounds of fixes after its result. Phones: trust item 1 of qa; do not grep or read tel: from the file (tool output masks numbers with asterisks). Do not print whole files. In the closing comment: a short list of changes, per pinned skill briefly whether it was used, and each skipped point on a line starting with "Skipped". Do not publish anything, do not send mail.
```
Create with the same `--skill` pins as the first Designer task.

## 2. Reviewer verification child (Haiku, `--parent <designer-fix-task>`)

```
Verification of the fixes to the <slug> v1 demo (parent task: Designer fix round). Demo: <repo>/<slug>-v1/index.html. This is a short verification, NOT a new critique and NOT a new originality rating.
Step 1: `<repo>/qa/qa <slug>-v1 --facts <wiki>/businesses/<slug>.md`, copy the result. Phones: trust item 1 of tools/qa; do not grep or read tel: from the file (tool output masks numbers with asterisks, and asterisks in the output are NOT an error in the file).
Step 2: check the points from your list (comment on <reviewer-task>): <points done, one sentence each>. Points <skipped> were skipped deliberately, do not report them. Check that nothing got broken: hours, form, map, phones, no dead links, no horizontal scroll at 390 and 768, no invented facts or prices.
Step 3: max 2 screenshots (first screen 390 and full page 1280 from the tool), do not print whole files. Verdict: APPROVED or max 3 defects. Short report in a comment. Do not modify, publish or send mail.
```
When an older Reviewer task already exists, append the telephone sentence with `kanban edit <id> --body "$(cat file)"` before unblocking it.

## 3. Publisher publish (Haiku)

```
Publish the <Business> v1 demo with `publish-demo`: directory <repo>/<slug>-v1, slug <slug>. Publish only index.html, css/, js/, fonts/, img/ (whatever is there). Requirements: https://example.com/demo/<token>/, noindex, 21 days. If the directory has .js files, use --allow-js. In the result give the full URL and expiry date; confirm with curl: 200 for the home page (and every subpage), x-robots-tag noindex. Change nothing else, do not send mail.
```
After it: verify yourself (noindex, wrong token 404, `PLAN.md` 404, grep demo dir for the owner's name), then write URL + expiry into `businesses/<slug>.md` and `status.md`.

## 4. Mailer draft (blocked, Haiku)

Body lines: DRAFT note (do not send before the owner's comment), `To:` address (+ why this one), `Address source:` URL, mailcheck result + date, do-not-contact check + date, `Subject:`, `Demo:` URL (expires <date>), path of `businesses/<slug>-mail.txt`, the exact `MAIL_APPROVED_TASK=__ID__ .../send-mail.sh outreach <addr> "<subject>" <file>` command, and "after sending give the exit code and Message-ID; do not change the recipient, subject or body". Mail text = `mail.md` template with firm name, source-of-address in parentheses, real expiry date, and the photo-source sentence only when the demo copies photos. Run `send-mail.sh --dry-run` first, create the task with `--initial-status blocked`, `sed` the id, `kanban edit`, subscribe.

## 5. Auto chain (all cards created at once)

Create in this order, each with `--parent` on the previous (Mailer `--initial-status blocked`; a blocked initial status is sticky, `recompute_ready` will not promote it when the parent finishes). Subscribe only the Copywriter draft card (step 7); subscribe Mailer's card at delivery.
1. Copywriter (Haiku): brief as in the orchestrator playbook plus: full photo URLs one per line under Materials; line `Name in mail:`; `mailcheck`.
2. Designer (Sonnet, pinned skills): standard brief; first step `photos fetch --facts <businesses/slug.md> --out <slug>-v1-notes/script-photos/` (trimmed copy of the facts file in scratch if the URLs are inline); then design on `template`.
3. Reviewer critic (as in the brief, `--parent` Designer).
4. Designer fix round: template 1 but replace the numbered list with "read the Reviewer report (task_comments of <reviewer-task>); do ALL numbered points except: those contradicting the owner's standing decisions (default hours, registration plates, photos), and costly purely aesthetic redesigns; list the skipped ones in the closing comment".
5. Reviewer verification (Haiku): template 2 with "points done = those in Designer's closing comment".
6. Publisher publish (Haiku): template 3 plus first step "read the verdict in the verification comment; if it is not APPROVED call kanban_block with the reason and stop"; then verify noindex, wrong token 404, `PLAN.md` 404, no owner name in the demo dir, and write URL+expiry into `businesses/<slug>.md` and `status.md`, commit.
7. Copywriter (Haiku) draft: `draft/draft <slug>` (no model; prints DRAFT OK or FAIL), then commit the mail files in the wiki; if FAIL, block with the output.
8. Mailer (Haiku, blocked): body = DRAFT note; read TO and SUBJECT from `businesses/<slug>-draft.env`; command `MAIL_APPROVED_TASK=__ID__ .../send-mail.sh outreach "$TO" "$SUBJECT" businesses/<slug>-mail.txt` with the real id `sed`-ed in after creation (`kanban edit`); "after sending give the exit code and Message-ID".
Then: archive finished cards in the delivery step; unblock Mailer only after the owner's approval.
