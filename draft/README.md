# draft: szkic maila (bez modelu, niczego nie wysyła)

1. `draft/draft <slug> [--name NAZWA] [--wariant a|b]`: mail z linkiem do dema. Czyta plik faktów firmy, `manifest.tsv` i `do-not-contact.csv`; pisze `-mail.txt`, `-mail.html`, `-draft.env`; kończy `send-mail.sh --dry-run`.
2. `draft/draft <slug> --wariant v4 --obserwacja "<zdanie.>"`: krótki tekstowy mail bez dema i linku do niego.
3. Odmawia (`DRAFT FAIL`), gdy adres lub domena są na liście „nie kontaktować”, brakuje adresu, źródła albo nazwy, w wariancie z demem nie ma opublikowanego dema, albo nie przejdzie dry-run.
4. Test A/B: bez `--wariant` przydział z parzystości sha1 sluga.
5. `live-check.mjs <url>` sprawdza obserwację na żywo (przez `scout/`); awaria narzędzia = tekst zastępczy, bez zgadywania.
6. Każdy draft dostaje token wypisania (plik poza repo; usługa `unsubscribe/`).
7. Nie uruchomi się samodzielnie: szablony HTML i stopki (`mail-templates/`), `send-mail.sh` i testy tego narzędzia nie są częścią repo. Ceny w treści to placeholdery `[CENA]`.
