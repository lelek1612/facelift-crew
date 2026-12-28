# From a business website to a mail

An extract from the project specification: orchestration only. Prices, costs, data about businesses and people, and business decisions were removed.

## Stages
1. **Request:** the owner points to a link or asks for a search. **Scout** (small model) searches; the owner picks the business.
2. **Qualification (Orchestrator):** do-not-contact list, public business address with its source, the website is actually weak, not a large chain, not an online shop. No address or a list entry = stop.
3. **Facts and copy (Copywriter):** facts file with sources, copy file based only on them.
4. **Demo (Designer):** static HTML/CSS and screenshots.
5. **Critique and QA (Reviewer):** the task is created together with the Designer task. 4 criteria (quality ×2, originality ×2, execution, functionality; threshold: average ≥ 8 and originality ≥ 7) and tool measurements.
6. **Fixes (Designer)** and **verification (Reviewer, cheaper model):** one round; further ones only with the owner's consent.
7. **Demo publishing (Publisher):** token URL, noindex, expires.
8. **Mail draft:** the `draft/` script (no model), run by the Copywriter card.
9. **Sending (Mailer):** card blocked until the owner approves.
10. **After sending:** `delivery/`, `feedback/`, `followup/` (draft only).
11. **Client's consent and final version:** the owner sets the scope; coding (Developer), QA (Reviewer, max 2 rounds, then escalation), deployment (Publisher). The sources do not show that this stage has ever been carried out.

Statuses: found → qualified → demo → demo_ok → qa → live → draft → sent → reply → client_ok → production → deployed / closed / do_not_contact.

## Autonomous mode
After the business is accepted, steps 3-8 run without intermediate questions: all cards are created at once with `--parent`, only the draft card is subscribed, so the orchestrator wakes at the start and at delivery. Stop and ask the owner when: no public e-mail, the business is on the list, the site turns out to be a shop or a chain, the industry raises doubts, a conflict with their decision, a tool or limit failure, the cost threshold is exceeded. Publisher blocks the card when the verdict is not APPROVED.

## Where the human is
- choosing the business and saying "go" before the chain starts;
- approving the full mail text (in autonomous mode too);
- extra fix rounds, disputes over verdicts, prices, client conversations, everything public.

## Rules
- Kanban holds the tasks, the wiki the memory and history; every stage updates the business file and commits.
- Only public business addresses. "Don't write again" = a list entry and removal of the demo.
- Measurements and mechanical steps are done by scripts, not a model; the model is chosen per stage; screenshots in context are limited.
