# feedback: raport po wysyłce (bez modelu, niczego nie wysyła)

1. `feedback/feedback [--update-status]`: wysłane, dostarczone, odbite, odpowiedzi, odwiedziny dem i dni do wygaśnięcia.
2. Źródła (odczyt): sent-logi, `dostarczenie.tsv` (robi `delivery/`), skrzynki przez `himalaya`, `manifest.tsv`, log odwiedzin dem (czas, token, kod, skrócone IP, znacznik, `src`).
3. Gdy źródła brak, raport pisze „BRAK DANYCH”, nie „0”. Ruch własny (env `FB_VPS_IP`, `FB_OWNER_IP`) i boty Telegrama są wykluczane.
4. `--update-status` przepisuje wiersz firmy w `status.md` i robi commit tego pliku.
5. Test: `python3 feedback/test.py`.
