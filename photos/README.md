# tools/photos

Pobieranie i skalowanie zdjęć ze strony firmy do dema. Bez modelu, deterministycznie, na `sharp` (lokalnie w `tools/photos/node_modules`, przy pierwszym uruchomieniu `npm ci`).

## 1. fetch

    tools/photos/photos fetch --facts ~/wiki-local-web/firmy/<slug>.md --out <katalog-notatek>/zdjecia/ [--max-edge 1920] [--quality 82]

- URL-e z sekcji „Materiały" pliku faktów; pozycje niezaczynające się od URL (np. „Wyłączone:") oraz URL-e z `logo`/`fotolia` są pomijane.
- URL z sufiksem `-SZERxWYS` (np. `DAF-1600x900.jpg`): najpierw próba bez sufiksu (oryginał), potem z sufiksem (wtedy uwaga w tabeli).
- Dozwolone domeny: z „Strona:" i z URL-i zdjęć w pliku; przekierowania na inne domeny są odrzucane.
- Wynik: `orig/` (oryginały bez zmian, z EXIF i GPS: nie wkładać do dema), `demo/` (WebP jakość 82, dłuższy bok ≤ 1920, nigdy nie powiększa, EXIF obrócony i wycięty razem z GPS; JPEG, gdy WebP większy od oryginału), `manifest.json`, tabela na stdout.
- Kolumna „uwaga": `oryginał < 1280 px: nie użyć na pełną szerokość`, `możliwie nieostre` (heurystyka: wariancja Laplasjanu, próg `BLUR_STDEV` w `photos.mjs`), `tylko wersja z sufiksem rozmiaru`.
- Kod wyjścia 1, gdy któregoś zdjęcia nie udało się pobrać (reszta jest zapisana).
- Skrypt nie ogląda zdjęć: czy są na nich osoby, sprawdza człowiek/Designer.

## 2. comments

    tools/photos/photos comments --manifest <notatki>/zdjecia/manifest.json --pick daf,img-6212 --to <demo>/img/

Kopiuje wybrane pliki z `demo/` do `--to` i wypisuje `<!-- FOTO-ZE-STRONY-FIRMY: url-oryginału -->` plus `<img ... width height>` do wklejenia.

## 3. budget

    tools/photos/photos budget --dir <demo>/img --limit-mb 4

Gdy suma > limit, kolejno: jakość 78 → 74 → 70, potem dłuższy bok 1800 → 1700 → 1600 (jakość 70). Nigdy poniżej 1280 px szerokości dla plików, które już tyle mają. Każdy krok liczony od wczytanych plików, zapis tylko gdy limit się zmieści (bez zmian plików przy porażce). Zmienione pliki wypisuje z nowym `width`/`height`: popraw atrybuty w HTML po `budget`. Gdy limit nadal przekroczony: kod 1 i lista największych plików (człowiek decyduje, które pominąć). Twardy limit hostingu: 10 MB.

## Testy

    cd tools/photos && npm test   # offline, lokalny serwer testowy
