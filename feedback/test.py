import os, subprocess, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
from fixture import make, run


class Feedback(unittest.TestCase):
    def test_report_counts_and_states(self):
        _, _, env = make()
        code, out = run("feedback", env)
        self.assertEqual(code, 0)
        self.assertIn("businesses 2, mails 2, test 1", out)
        self.assertRegex(out, r"alfa .*delivered .*reply: none .*expires 2026-11-22 \(13 days\)")
        self.assertRegex(out, r"beta .*bounced")

    def test_visits_counted_per_firm_test_lines_excluded_and_missing_log_is_no_data(self):
        d, _, env = make()
        env["FB_VISITS"] = f"{d}/v.log"
        self.assertIn("Demo visits: NO DATA", run("feedback", env)[1])  # no file
        open(env["FB_VISITS"], "w").close()
        self.assertIn("Demo visits: NO DATA", run("feedback", env)[1])  # empty
        open(env["FB_VISITS"], "w").write("2026-11-02T13:57:12+00:00 tok123 200 192.0.2.0\n2026-11-02T14:00:00+00:00 tok123 200 149.154.161.0\n2026-11-02T14:01:00+00:00 tok123 200 149.154.175.0\n"
                                         "2026-11-02T14:02:00+00:00 tok123 200 198.18.0.0\n2026-11-03T08:00:00+00:00 tok123 200 203.0.113.0\n2026-11-05T09:01:00+00:00 tok123 404 203.0.113.0\n")
        out = run("feedback", env)[1]
        self.assertIn("Demo visits: 1\n", out)
        self.assertIn("excluded: VPS 1, Telegram 2, owner 1", out)
        self.assertRegex(out, r"alfa .*visits: 1 \(2026-11-03 \.\. 2026-11-03\)")
        self.assertRegex(out, r"beta .*visits: 0")

    def test_owner_marker_excluded_old_four_field_lines_still_counted(self):
        d, _, env = make()
        env["FB_VISITS"] = f"{d}/v.log"
        open(env["FB_VISITS"], "w").write("2026-11-02T10:00:00+00:00 tok123 200 203.0.113.0\n"  # old, 4 fields
                                         "2026-11-03T10:00:00+00:00 tok123 200 203.0.113.0 owner\n"
                                         "2026-11-03T11:00:00+00:00 tok123 200 203.0.113.0 -\n"
                                         "2026-11-03T12:00:00+00:00 tok123 200 198.51.100.0 -\n"
                                         "2026-11-03T13:00:00+00:00 tok123 404 203.0.113.0 owner\n")
        out = run("feedback", env)[1]
        self.assertIn("Demo visits: 3\n", out)
        self.assertIn("excluded: VPS 0, Telegram 0, owner 1", out)

    def test_src_field_six_columns_parsed_and_reported(self):
        d, _, env = make()
        env["FB_VISITS"] = f"{d}/v.log"
        open(env["FB_VISITS"], "w").write("2026-11-03T10:00:00+00:00 tok123 200 203.0.113.0 - campaign\n"  # 6 fields
                                         "2026-11-03T11:00:00+00:00 tok123 200 203.0.113.0 - -\n"
                                         "2026-11-03T12:00:00+00:00 tok123 200 203.0.113.0 owner campaign\n"  # excluded (owner)
                                         "2026-11-03T13:00:00+00:00 tok123 200 198.51.100.0 -\n")  # old line, without src
        out = run("feedback", env)[1]
        self.assertIn("Demo visits: 3\n", out)
        self.assertIn("excluded: VPS 0, Telegram 0, owner 1", out)
        self.assertIn("Sources: no src 2, campaign 1\n", out)
        self.assertRegex(out, r"alfa .*visits: 3")

    def test_ab_section_counts_firms_by_own_src_and_flags_small_sample(self):
        d, w, env = make()
        env["FB_VISITS"] = f"{d}/v.log"
        for s, v in (("alfa", "a"), ("beta", "b")): open(f"{w}/businesses/{s}-draft.env", "w").write(f'VARIANT="{v}"\n' + ("CERT_OFFER=1\n" if s == "beta" else ""))
        open(env["FB_VISITS"], "w").write("2026-11-03T10:00:00+00:00 tok123 200 203.0.113.0 - a\n2026-11-03T11:00:00+00:00 tok123 200 203.0.113.0 - a\n"  # 2 visits = 1 business
                                         "2026-11-03T12:00:00+00:00 tokb 200 203.0.113.0 - a\n"  # beta is in b, src a does not count for b
                                         "2026-11-03T13:00:00+00:00 tokb 200 198.18.0.0 - b\n")  # excluded (owner)
        out = run("feedback", env)[1]
        self.assertIn("A: businesses sent to 1, with a visit 1, share 100%", out)
        self.assertIn("B: businesses sent to 1, with a visit 0, share 0%", out)
        self.assertIn("sample too small to conclude", out)
        self.assertIn("https fix paragraph in the mail (in both variants, does not distinguish them): 1", out)
        env["FB_VISITS"] = f"{d}/missing.log"
        self.assertIn("A: businesses sent to 1, with a visit NO DATA", run("feedback", env)[1])

    def test_reply_detected_and_unreadable_inbox_is_visible(self):
        _, _, env = make(inbox=["john@alfa.example"])  # same domain as office@alfa.example
        self.assertRegex(run("feedback", env)[1], r"alfa .*REPLIED")
        env["FB_INBOX_JSON"] = "/no/such/file"
        self.assertIn("NO DATA", run("feedback", env)[1])

    def test_update_status_by_slug_skips_closed_and_commits(self):
        _, w, env = make()
        code, out = run("feedback", env, "--update-status")
        self.assertEqual(code, 0, out)
        st = open(f"{w}/status.md", encoding="utf-8").read().splitlines()
        self.assertTrue(st[2].startswith("| Alfa (alfa) | sent (2026-11-01, office@alfa.example), delivered; demo expires 2026-11-22"))
        self.assertTrue(st[2].endswith("| 2026-11-01 |"))
        self.assertIn("closed (owner)", st[3])  # closed business: unchanged
        self.assertIn("status: feedback", subprocess.run(["git", "-C", w, "log", "-1", "--format=%s"], capture_output=True, text=True).stdout)
        self.assertEqual(subprocess.run(["git", "-C", w, "status", "--porcelain"], capture_output=True, text=True).stdout, "")


if __name__ == "__main__":
    unittest.main()
