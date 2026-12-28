# Brief bodies for the autonomous firm chain (copy, fill <...>, pass with --body-file)

Write each to a scratch file first (heredoc with a quoted delimiter). Keep them as short as these: they were accepted by the workers without clarifying rounds.

## 1. Designer fix round (one task, in place)

```
<Firma>: runda poprawek dema IN PLACE w <repo>/<slug>-v1/ (nie twórz nowego katalogu; notatki w <slug>-v1-notatki/ poza demem). Raport Reviewer: `hermes kanban --board <board> show <reviewer-task>` (pełny komentarz w task_comments), fakty: <wiki>/firmy/<slug>.md, teksty: .../<slug>-teksty.md, zasady: <wiki>/grafik-wytyczne.md.

ROBISZ (tryb autonomiczny, orchestration/pipeline.md), w jednej paczce, punkty <numery> z listy Reviewer:
<numerowane punkty skopiowane z jej listy, z jej konkretami>

POMIJASZ (świadomie): punkty <numery> (<powód: kosztowne przeprojektowanie czysto estetyczne / sprzeczne z decyzją właściciela>). Nie ruszaj tego, co działa: <godziny, formularz pokazowy, telefony, adres, zdjęcia>. NIE dodawaj nic od siebie (żadnych nowych faktów, obrazów generowanych, stocka).

Pomiary: `qa/qa <slug>-v1 --facts <wiki>/firmy/<slug>.md`; maks. 2 rundy poprawek po jego wyniku. Telefony: ufaj punktowi 1 z qa; nie rób grep ani odczytu tel: z pliku (wyjście narzędzi maskuje numery gwiazdkami). Nie wypisuj całych plików. W zamykającym komentarzu: krótka lista zmian, per przypięty skill krótko czy użyty. Nic nie wystawiaj, nie wysyłaj maili.
```
Create with the same `--skill` pins as the first Designer task.

## 2. Reviewer verification child (Haiku, `--parent <designer-fix-task>`)

```
Weryfikacja poprawek dema <slug> v1 (zadanie nadrzędne: runda poprawek Designer). Demo: <repo>/<slug>-v1/index.html. To krótka weryfikacja, NIE nowa krytyka i NIE nowa ocena oryginalności.
Krok 1: `<repo>/qa/qa <slug>-v1 --facts <wiki>/firmy/<slug>.md`, przepisz wynik. Telefony: ufaj punktowi 1 z tools/qa; nie rób grep ani odczytu tel: z pliku (wyjście narzędzi maskuje numery gwiazdkami, a gwiazdki w wyjściu NIE są błędem pliku).
Krok 2: sprawdź punkty z Twojej listy (komentarz w <reviewer-task>): <punkty zrobione, jednym zdaniem każdy>. Punkty <pominięte> pominięto świadomie, nie zgłaszaj ich. Sprawdź, że nic nie zepsuto: godziny, formularz, mapa, telefony, brak martwych linków, brak poziomego scrolla na 390 i 768, brak zmyślonych faktów i cen.
Krok 3: maks. 2 zrzuty (pierwszy ekran 390 i cała strona 1280 z narzędzia), nie wypisuj całych plików. Werdykt: ZATWIERDZONE albo maks. 3 wady. Raport krótki w komentarzu. Nic nie modyfikuj, nie wystawiaj, nie wysyłaj maili.
```
When an older Reviewer task already exists, append the telephone sentence with `kanban edit <id> --body "$(cat file)"` before unblocking it.

## 3. Publisher publish (Haiku)

```
Wystaw demo <Firma> v1 przez `publish-demo`: katalog <repo>/<slug>-v1, slug <slug>. Publikuj tylko index.html, css/, js/, fonts/, img/ (to, co tam jest). Wymagania: https://example.com/demo/<token>/, noindex, 21 dni. Jeśli katalog ma pliki .js, użyj --allow-js. W wyniku podaj pełny URL i datę wygaśnięcia; potwierdź curl: 200 dla strony głównej (i każdej podstrony), x-robots-tag noindex. Niczego więcej nie zmieniaj, nie wysyłaj maili.
```
After it: verify yourself (noindex, wrong token 404, `PLAN.md` 404, grep demo dir for the owner's name), then write URL + expiry into `firmy/<slug>.md` and `status.md`.

## 4. Mailer draft (blocked, Haiku)

Body lines: DRAFT note (do not send before the owner's comment), `Do:` address (+ why this one), `Źródło adresu:` URL, mailcheck result + date, do-not-contact check + date, `Temat:`, `Demo:` URL (wygasa <date>), path of `firmy/<slug>-mail.txt`, the exact `MAIL_APPROVED_TASK=__ID__ .../send-mail.sh outreach <addr> "<subject>" <file>` command, and "po wysyłce podaj kod wyjścia i Message-ID; nie zmieniaj odbiorcy, tematu ani treści". Mail text = `mail.md` template with firm name, source-of-address in parentheses, real expiry date, and the photo-source sentence only when the demo copies photos. Run `send-mail.sh --dry-run` first, create the task with `--initial-status blocked`, `sed` the id, `kanban edit`, subscribe.

## 5. Auto chain (all cards created at once)

Create in this order, each with `--parent` on the previous (Mailer `--initial-status blocked`; a blocked initial status is sticky, `recompute_ready` will not promote it when the parent finishes). Subscribe only the Copywriter draft card (step 7); subscribe Mailer's card at delivery.
1. Copywriter (Haiku): brief as in the orchestrator playbook plus: full photo URLs one per line under Materiały; line `Nazwa w mailu:`; `mailcheck`.
2. Designer (Sonnet, pinned skills): standard brief; first step `photos fetch --facts <firmy/slug.md> --out <slug>-v1-notatki/zdjecia-skrypt/` (trimmed copy of the facts file in scratch if the URLs are inline); then design on `template`.
3. Reviewer critic (as in the brief, `--parent` Designer).
4. Designer fix round: template 1 but replace the numbered list with "read the Reviewer report (task_comments of <reviewer-task>); do ALL numbered points except: those contradicting the owner's standing decisions (default hours, registration plates, photos), and costly purely aesthetic redesigns; list the skipped ones in the closing comment".
5. Reviewer verification (Haiku): template 2 with "points done = those in Designer's closing comment".
6. Publisher publish (Haiku): template 3 plus first step "read the verdict in the verification comment; if it is not ZATWIERDZONE call kanban_block with the reason and stop"; then verify noindex, wrong token 404, `PLAN.md` 404, no owner name in the demo dir, and write URL+expiry into `firmy/<slug>.md` and `status.md`, commit.
7. Copywriter (Haiku) draft: `draft/draft <slug>` (no model; prints DRAFT OK or FAIL), then commit the mail files in the wiki; if FAIL, block with the output.
8. Mailer (Haiku, blocked): body = DRAFT note; read TO and SUBJECT from `firmy/<slug>-draft.env`; command `MAIL_APPROVED_TASK=__ID__ .../send-mail.sh outreach "$TO" "$SUBJECT" firmy/<slug>-mail.txt` with the real id `sed`-ed in after creation (`kanban edit`); "po wysyłce podaj kod wyjścia i Message-ID".
Then: archive finished cards in the delivery step; unblock Mailer only after the owner's approval.
