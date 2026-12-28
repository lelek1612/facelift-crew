# followup: jeden szkic przypomnienia (bez modelu, niczego nie wysyła)

1. `followup/followup <slug> [--podglad]`; wysyłka dopiero po akceptacji człowieka, jak każdy szkic.
2. Odmawia, gdy: wzorzec w `mail.md` nie ma statusu „zatwierdzony”, brak wysyłki, follow-up już jest, firma odpowiedziała, maile odbite, adres na liście „nie kontaktować”, minęło mniej niż 7 dni, demo wygasło, skrzynka nieczytelna.
3. Test: `python3 followup/test.py`.
