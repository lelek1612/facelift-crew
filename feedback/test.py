import os, subprocess, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
from fixture import make, run


class Feedback(unittest.TestCase):
    def test_report_counts_and_states(self):
        _, _, env = make()
        code, out = run("feedback", env)
        self.assertEqual(code, 0)
        self.assertIn("firm 2, maili 2, testowe 1", out)
        self.assertRegex(out, r"alfa .*dostarczony .*odp: brak .*wygasa 2026-11-22 \(13 dni\)")
        self.assertRegex(out, r"beta .*odbity")

    def test_visits_counted_per_firm_test_lines_excluded_and_missing_log_is_brak_danych(self):
        d, _, env = make()
        env["FB_VISITS"] = f"{d}/v.log"
        self.assertIn("Odwiedziny dema: BRAK DANYCH", run("feedback", env)[1])  # brak pliku
        open(env["FB_VISITS"], "w").close()
        self.assertIn("Odwiedziny dema: BRAK DANYCH", run("feedback", env)[1])  # pusty
        open(env["FB_VISITS"], "w").write("2026-11-02T13:57:12+00:00 tok123 200 192.0.2.0\n2026-11-02T14:00:00+00:00 tok123 200 149.154.161.0\n2026-11-02T14:01:00+00:00 tok123 200 149.154.175.0\n"
                                         "2026-11-02T14:02:00+00:00 tok123 200 198.18.0.0\n2026-11-03T08:00:00+00:00 tok123 200 203.0.113.0\n2026-11-05T09:01:00+00:00 tok123 404 203.0.113.0\n")
        out = run("feedback", env)[1]
        self.assertIn("Odwiedziny dema: 1\n", out)
        self.assertIn("wykluczono: VPS 1, Telegram 2, właściciel 1", out)
        self.assertRegex(out, r"alfa .*odwiedzin: 1 \(2026-11-03 \.\. 2026-11-03\)")
        self.assertRegex(out, r"beta .*odwiedzin: 0")

    def test_jj_marker_excluded_old_four_field_lines_still_counted(self):
        d, _, env = make()
        env["FB_VISITS"] = f"{d}/v.log"
        open(env["FB_VISITS"], "w").write("2026-11-02T10:00:00+00:00 tok123 200 203.0.113.0\n"  # stara, 4 pola
                                         "2026-11-03T10:00:00+00:00 tok123 200 203.0.113.0 owner\n"
                                         "2026-11-03T11:00:00+00:00 tok123 200 203.0.113.0 -\n"
                                         "2026-11-03T12:00:00+00:00 tok123 200 198.51.100.0 -\n"
                                         "2026-11-03T13:00:00+00:00 tok123 404 203.0.113.0 owner\n")
        out = run("feedback", env)[1]
        self.assertIn("Odwiedziny dema: 3\n", out)
        self.assertIn("wykluczono: VPS 0, Telegram 0, właściciel 1", out)

    def test_src_field_six_columns_parsed_and_reported(self):
        d, _, env = make()
        env["FB_VISITS"] = f"{d}/v.log"
        open(env["FB_VISITS"], "w").write("2026-11-03T10:00:00+00:00 tok123 200 203.0.113.0 - zrodlo\n"  # 6 pol
                                         "2026-11-03T11:00:00+00:00 tok123 200 203.0.113.0 - -\n"
                                         "2026-11-03T12:00:00+00:00 tok123 200 203.0.113.0 owner zrodlo\n"  # wykluczone (owner)
                                         "2026-11-03T13:00:00+00:00 tok123 200 198.51.100.0 -\n")  # stara linia, bez src
        out = run("feedback", env)[1]
        self.assertIn("Odwiedziny dema: 3\n", out)
        self.assertIn("wykluczono: VPS 0, Telegram 0, właściciel 1", out)
        self.assertIn("Źródła: bez src 2, zrodlo 1\n", out)
        self.assertRegex(out, r"alfa .*odwiedzin: 3")

    def test_ab_section_counts_firms_by_own_src_and_flags_small_sample(self):
        d, w, env = make()
        env["FB_VISITS"] = f"{d}/v.log"
        for s, v in (("alfa", "a"), ("beta", "b")): open(f"{w}/firmy/{s}-draft.env", "w").write(f'WARIANT="{v}"\n' + ("CERT_OFERTA=1\n" if s == "beta" else ""))
        open(env["FB_VISITS"], "w").write("2026-11-03T10:00:00+00:00 tok123 200 203.0.113.0 - a\n2026-11-03T11:00:00+00:00 tok123 200 203.0.113.0 - a\n"  # 2 wejścia = 1 firma
                                         "2026-11-03T12:00:00+00:00 tokb 200 203.0.113.0 - a\n"  # beta jest w b, src a nie liczy się dla b
                                         "2026-11-03T13:00:00+00:00 tokb 200 198.18.0.0 - b\n")  # wykluczone (właściciel)
        out = run("feedback", env)[1]
        self.assertIn("A: wysłanych firm 1, z wejściem 1, odsetek 100%", out)
        self.assertIn("B: wysłanych firm 1, z wejściem 0, odsetek 0%", out)
        self.assertIn("próba za mała na wniosek", out)
        self.assertIn("akapitem o naprawie https w mailu (w obu wariantach, nie rozróżnia wariantów): 1", out)
        env["FB_VISITS"] = f"{d}/brak.log"
        self.assertIn("A: wysłanych firm 1, z wejściem BRAK DANYCH", run("feedback", env)[1])

    def test_reply_detected_and_unreadable_inbox_is_visible(self):
        _, _, env = make(inbox=["jan@alfa.example"])  # ta sama domena co biuro@alfa.example
        self.assertRegex(run("feedback", env)[1], r"alfa .*ODPOWIEDŹ")
        env["FB_INBOX_JSON"] = "/nie/ma"
        self.assertIn("BRAK DANYCH", run("feedback", env)[1])

    def test_update_status_by_slug_skips_closed_and_commits(self):
        _, w, env = make()
        code, out = run("feedback", env, "--update-status")
        self.assertEqual(code, 0, out)
        st = open(f"{w}/status.md", encoding="utf-8").read().splitlines()
        self.assertTrue(st[2].startswith("| Alfa (alfa) | wysłany (2026-11-01, biuro@alfa.example), dostarczony; demo wygasa 2026-11-22"))
        self.assertTrue(st[2].endswith("| 2026-11-01 |"))
        self.assertIn("zamknięta (właściciel)", st[3])  # firma zamknięta: bez zmian
        self.assertIn("status: feedback", subprocess.run(["git", "-C", w, "log", "-1", "--format=%s"], capture_output=True, text=True).stdout)
        self.assertEqual(subprocess.run(["git", "-C", w, "status", "--porcelain"], capture_output=True, text=True).stdout, "")


if __name__ == "__main__":
    unittest.main()
