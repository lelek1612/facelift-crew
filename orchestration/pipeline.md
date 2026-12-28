# Od strony firmy do maila

Wyciąg ze specyfikacji projektu: tylko orkiestracja. Usunięto ceny, koszty, dane firm i osób oraz decyzje biznesowe.

## Etapy
1. **Zgłoszenie:** właściciel wskazuje link albo zleca wyszukiwanie. Szuka **Scout** (mały model); właściciel wybiera firmę.
2. **Kwalifikacja (Orchestrator):** lista „nie kontaktować”, publiczny adres firmowy ze źródłem, strona faktycznie słaba, nie duża sieć, nie sklep internetowy. Brak adresu lub wpis na liście = stop.
3. **Fakty i teksty (Copywriter):** plik faktów ze źródłami, plik tekstów tylko na ich podstawie.
4. **Demo (Designer):** statyczne HTML/CSS i zrzuty.
5. **Krytyka i QA (Reviewer):** zadanie powstaje razem z zadaniem Designer. 4 kryteria (jakość ×2, oryginalność ×2, wykonanie, funkcjonalność; próg: średnia ≥ 8 i oryginalność ≥ 7) oraz pomiary narzędziami.
6. **Poprawki (Designer)** i **weryfikacja (Reviewer, tańszy model):** jedna runda; kolejne tylko za zgodą właściciela.
7. **Publikacja dema (Publisher):** tokenowy URL, noindex, wygasa.
8. **Szkic maila:** skrypt `draft/` (bez modelu), uruchamiany kartą Copywriter.
9. **Wysyłka (Mailer):** karta zablokowana do akceptacji właściciela.
10. **Po wysyłce:** `delivery/`, `feedback/`, `followup/` (tylko szkic).
11. **Zgoda klienta i wersja docelowa:** zakres ustala właściciel; kodowanie (Developer), QA (Reviewer, maks. 2 rundy, potem eskalacja), wdrożenie (Publisher). Źródła nie pokazują, żeby ten etap został wykonany.

Statusy: znaleziona → zakwalifikowana → demo → demo_ok → qa → live → draft → wysłany → odpowiedź → klient_zgoda → produkcja → wdrożone / zamknięta / nie_kontaktować.

## Tryb autonomiczny
Po akceptacji firmy kroki 3-8 idą bez pytań pośrednich: wszystkie karty powstają naraz z `--parent`, subskrybowana jest tylko karta szkicu, więc orkiestrator budzi się na starcie i przy dostawie. Stop i pytanie do właściciela, gdy: brak publicznego e-maila, firma na liście, strona okazuje się sklepem lub siecią, branża budzi wątpliwości, konflikt z jego decyzją, awaria narzędzia lub limitu, przekroczony próg kosztu. Publisher blokuje kartę, gdy werdykt nie jest ZATWIERDZONE.

## Gdzie jest człowiek
- wybór firmy i „go” przed startem łańcucha;
- akceptacja pełnej treści maila (także w trybie autonomicznym);
- dodatkowe rundy poprawek, spory z werdyktem, ceny, rozmowy z klientem, wszystko publiczne.

## Zasady
- Kanban to zadania, wiki to pamięć i historia; każdy etap aktualizuje plik firmy i robi commit.
- Tylko publiczne adresy firmowe. „Nie pisz więcej” = wpis na listę i usunięcie dema.
- Pomiary i kroki mechaniczne robią skrypty, nie model; model dobierany do etapu; zrzuty w kontekście ograniczone.
