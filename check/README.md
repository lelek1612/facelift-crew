# tools/check: pomiary dema robi skrypt, nie model
1. Uruchom: `tools/check/check <katalog-dema> [--url http://127.0.0.1:PORT/] [--out katalog] [--no-lighthouse] [--pii plik]`. Bez `--url` skrypt sam startuje serwer statyczny na wolnym porcie i go zatrzymuje.
2. Wynik: `check-wynik.json` + 4 zrzuty (`pierwszy-ekran-390/1280.png`, `cala-390/1280.png`) w `--out` (domyślnie `./check-wynik-<katalog>`). Kod wyjścia: 0 = brak FAIL, 1 = są FAIL, 2 = błąd narzędzia.
3. Punkty (PASS/FAIL + liczby): 1 scroll i wystające elementy (320-1920), 2 cele ≥ 44×44 (320/360/390, bez wyjątku dla linków w tekście), 3 kontrast AA z computed style (390 i 1280, 5 najgorszych par), 4 linki, 5 zasoby zewnętrzne/konsola/HTTP ≥ 400, 6 meta i semantyka, 7 Lighthouse mobile (≥ 90), 8 dane osobowe, 9 stopka pokazowa, 10 zrzuty, 11 formularz wysyłający (statycznie: action=formularz/, method=post, honeypot `website`, pole `t`, klauzula; formularz pokazowy bez action jest pomijany).
4. Sprawdza wszystkie pliki `.html` w katalogu; zrzuty i Lighthouse dotyczą `index.html`. Czas: ok. 20 s na stronę.
5. Instalacja: nic globalnie. Zależności (`playwright-core`, `lighthouse`, `chrome-launcher`) są lokalne; `check` sam zrobi `npm ci` przy pierwszym uruchomieniu (potrzebny internet tylko wtedy). Potem działa offline, Chromium z `~/.cache/ms-playwright` (rewizja 1243).
6. Lighthouse mobile (symulowany throttling): performance waha się przy obciążeniu maszyny; punkt 7 podaje load average i liczbę rdzeni (ponawianie: sekcja na końcu). Przy `noindex` w demie audyt `is-crawlable` jest pomijany, inaczej SEO spadałoby do ok. 63 za coś zamierzonego. `noindex` uznawany jest z meta robots albo nagłówka `X-Robots-Tag` odpowiedzi; na lokalnym serwerze (127.0.0.1/localhost) bez obu wynik to „niezweryfikowane: nagłówek ustawia publish-demo”, nie P0 FAIL (P0 tylko przy `--url` na innym hoście).
7. Dane osobowe: wzorce w `pii-patterns.txt` (jedna linia = jeden wzorzec bez rozróżniania wielkości liter, `re:` = regex). Plik jest tylko lokalny (`.gitignore`), nie kopiować do dem; w repo jest wzór `pii-patterns.example.txt`. Brak pliku = FAIL. W raporcie wzorce są zamaskowane.
8. Skanowane są wszystkie pliki w katalogu dema (także `PLAN.md`, `DESIGN.md`), więc notatki robocze trzymaj poza katalogiem dema.
9. Ograniczenia: kontrast tekstu na tle z obrazem lub gradientem nie jest liczony, tylko zgłaszany jako „niezweryfikowane”; linki zewnętrzne sprawdzane są tylko składniowo (offline).
10. Priorytety błędów: P0 blokuje wystawienie (dane osobowe, noindex, stopka pokazowa), P1 kryteria odbioru (scroll, cele, kontrast, linki, zasoby, Lighthouse), P2 jakość (meta). Testy: `npm test` w tym katalogu (ok. 1 min).

## Lighthouse: ponawianie przy obciążeniu
- Performance < 90: do 2 powtórek (łącznie max 3 przebiegi); przed powtórką, gdy load > rdzenie/2, czeka do 60 s na spadek.
- Wynik punktu = najlepszy przebieg (a11y, best-practices, SEO z tego samego przebiegu); pierwszy przebieg ≥ 90 kończy pomiar bez powtórek.
- Najlepszy ≥ 90 po ponowieniu: PASS z dopiskiem „po ponowieniu (przebiegi: 87, 99; load 3.5)”.
- Wszystkie < 90: FAIL P1, komunikat zawiera wszystkie wyniki i load average.
- Test: `LH_FAKE_PERF="87,99"` podmienia performance kolejnych przebiegów (tylko testy).
