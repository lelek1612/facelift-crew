# Orchestrator (Orchestrator): how the board is run

Condensed from the orchestrator's working skill; only the orchestration rules. Client names, infrastructure, personal and business notes are left out.

## Creating and chaining cards
- One card per step, `kanban create ... --assignee <profile> --body-file <file>`; pin skills with `--skill` (naming them in the body does not load them).
- Do not create a card before the scope is confirmed; avoid block/unblock loops, every worker start is expensive.
- Chain with `--parent`; subscribe only to the card someone has to wait for. No polling.
- A card created with `--initial-status blocked` is a sticky block: it is not promoted when its parent finishes. The send card relies on this.
- Decisions that needed judgment (which fix points to skip, whether a verdict allows publishing) go into the child brief as rules; a worker that finds a failed condition blocks its own card with the reason, which wakes the orchestrator.
- Child cards can inherit the parent's subscription: remove extra ones (`chain/` does and verifies it).

## Quality gates
- First critique together with the design card, on a stronger model; verification after fixes on a cheaper one (the cheaper model was rejected for first critiques after false alarms).
- Trust the QA script over a model reading phone links: tool output masks digits.
- The orchestrator does not re-review the facts worker's output; the critic is expected to catch invented facts (an accepted risk).
- Never describe a disputed verdict as approved; a real defect gets fixed, a false alarm gets shown with evidence.

## Human in the loop
- Before a chain: send the owner the firm's current site and the scout's rating, wait for "go".
- At delivery: one message with demo link, screenshots, scores, costs, skipped points and the full mail text.
- One open decision per message, labelled options; ambiguous replies are asked back, not guessed.

## Cost and limits
- Mechanical work goes to no-model scripts; cheap models for checklists.
- On a usage limit, do not start new design work; resume in order after reset.
- Model fallbacks are off unless the owner asks, so a run cannot silently change model.

## Sending
- The orchestrator never sends mail itself. Check the do-not-contact list before every draft.
- Never send to the same address twice (guard against a requeued worker).
- No-model crons: empty stdout means silence; keep a STOP file.
