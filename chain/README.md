# chain: łańcuch kart firmy na boardzie kanban (bez modelu)

1. Użycie: `chain/chain <slug> --name NAZWA --url URL [--branza --address --place --why --email --email-source --scope --hours --similar --after <id>] [--dry-run [--show-bodies]]`.
2. Tworzy po kolei 8 kart, każda z `--parent` na poprzednią: Copywriter (fakty), Designer (demo), Reviewer (krytyka), Designer (poprawki), Reviewer (weryfikacja), Publisher (publikacja), Copywriter (draft maila), Mailer (wysyłka, `--initial-status blocked`).
3. Subskrybuje wyłącznie kartę draftu i sprawdza w `kanban.db`, że dla firmy jest dokładnie jedna subskrypcja. Id czatu: env `CHAIN_CHAT_ID`.
4. Kody wyjścia: 0 ok, 1 błąd tworzenia lub weryfikacji, 2 karty firmy już istnieją. Brak rollbacku przy błędzie w połowie.
5. Skille Designer: domyślnie `hallmark` + `design-md` + `modern-web-guidance`; `--bez-hallmark` zamienia `hallmark` na `frontend-design`. Skille nie są częścią tego repo.
6. Test: `python3 chain/test.py` (atrapa `hermes`, tymczasowa baza).
