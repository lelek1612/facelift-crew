# tools/wypisz: rezygnacja z maili jednym linkiem (bez modelu)
Wypisanie w 2 kliknięcia. Mała usługa na stdlib; `tools/draft` wystawia dla każdego draftu token i stopkę z linkiem.

1. `GET /wypisz/<token>` pokazuje stronę z przyciskiem „Potwierdź rezygnację” i **niczego nie zmienia** (skanery linków otwierają każdy adres z maila). `POST /wypisz/<token>` wypisuje; ten sam POST z treścią `List-Unsubscribe=One-Click` (RFC 8058) też. Nieznany lub źle zbudowany token: 404. Idempotentne: kolejny POST nie dubluje wpisów.
2. Rezygnacja = (a) wiersz adresu i wiersz `@domena` w `do-not-contact.csv` (`adres,data,rezygnacja przez link`; dla poczty publicznej jak wp.pl, gmail.com tylko adres, żeby nie zablokować cudzych firm), (b) status w `wiki/status.md` = `nie_kontaktować` (wiersz z `(slug)`), (c) slug do kolejki dem.
3. Usunięcie dema to osobny krok `tools/wypisz/usun-demo`: czyta kolejkę, woła `~/local-web-deploy/bin/remove-demo <slug>`. Usługa uruchamia go po każdym wypisaniu; gdy nie ma uprawnień lub `remove-demo` (np. usługa w kontenerze), slug zostaje w kolejce, a Konrad opróżnia ją ręcznie lub z crona: `tools/wypisz/usun-demo` (kod 0 = pusta, 1 = błąd sluga, 2 = brak remove-demo). Slug bez aktywnego dema schodzi z kolejki.
4. Dane poza repo, katalog `~/.hermes/local-secrets/wypisz/` (tryb 700/600): `tokeny.tsv` (token, adres, slug; pisze `tools/draft`, czyta usługa), `kolejka-demo.txt`, `wypisz.log` (tylko czas, 6 znaków tokenu, wynik; bez IP, User-Agent, Referer; wbudowany log HTTP wyłączony). Token = 22 znaki z 128 bitów losowości, adresu nie ma w URL ani na stronie.
5. Strona: po polsku, `noindex` (meta i `X-Robots-Tag`), bez JS, CSS z `/wypisz/style.css` z tej samej usługi; CSP `default-src 'none'; style-src 'self'; form-action 'self'`; `Cache-Control: no-store`, `Referrer-Policy: no-referrer`.

Uruchomienie: `python3 tools/wypisz/wypisz.py` (nasłuch `127.0.0.1:8089`; `WYPISZ_PORT`, `WYPISZ_BIND`). Zmienne `WYPISZ_DATA`, `WYPISZ_TOKENS`, `WYPISZ_QUEUE`, `WYPISZ_LOG`, `WYPISZ_REPO` (zawiera `do-not-contact.csv`), `WYPISZ_WIKI` (zawiera `status.md`), `WYPISZ_DRAIN`, `WYPISZ_REMOVE_DEMO` kierują na inne ścieżki (testy). Usługa musi mieć prawo zapisu do `do-not-contact.csv`, `status.md` i katalogu danych (użytkownik dev, nie kontener `read_only` bez tych montowań).
Trasa `https://example.com/wypisz/*` -> `127.0.0.1:8089` (Traefik/nginx) i autostart: Konrad.
Test: `python3 tools/wypisz/test.py` (bez sieci; wszystko w katalogu tymczasowym, adres testowy).
Rollback: usunąć trasę; wypisani zostają w `do-not-contact.csv` (celowo). Tokeny bez wpisu = 404.
