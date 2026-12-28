# report: raport po łańcuchu firmy (bez modelu)

1. `report/report <slug> [--no-qa] [--qa-out katalog] > raport.md`. Markdown na stdout; nic nie wysyła i niczego nie ocenia.
2. Składa: link i wygaśnięcie dema, ocenę i werdykt Reviewer (komentarze kart), punkty pominięte przez Designer, wynik `qa/`, wywołania i koszt na profil (`state.db`), pełną treść maila.
3. Brakujące dane trafiają do sekcji „Braki danych”, kod wyjścia 1.
4. Test oparty na danych prawdziwej firmy nie jest częścią repo.
