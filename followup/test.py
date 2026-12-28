import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.realpath(__file__)), "..", "feedback"))
from fixture import make, run


class Followup(unittest.TestCase):
    def test_creates_draft_files_and_runs_dry_run(self):
        d, w, env = make()
        code, out = run("followup", env, "alfa")
        self.assertEqual(code, 0, out)
        txt = open(f"{w}/businesses/alfa-followup.txt", encoding="utf-8").read()
        self.assertIn("https://example.com/demo/tok123/", txt)
        self.assertIn("22 November 2026", txt)
        self.assertIn("no, thank you", txt)
        self.assertNotIn("PLN", txt)
        self.assertIn('TO="office@alfa.example"', open(f"{w}/businesses/alfa-followup.env").read())
        self.assertIn("--dry-run outreach office@alfa.example", open(f"{d}/send.args").read())

    def test_only_one_per_company(self):
        _, _, env = make()
        self.assertEqual(run("followup", env, "alfa")[0], 0)
        self.assertIn("already exists", run("followup", env, "alfa")[1])

    def test_refusals(self):
        _, _, env = make(inbox=["john@alfa.example"])
        self.assertIn("replied", run("followup", env, "alfa")[1])
        _, _, env = make()
        self.assertIn("bounced", run("followup", env, "beta")[1])
        self.assertIn("nothing sent", run("followup", env, "unknown")[1])
        self.assertIn("7 required", run("followup", {**env, "FB_TODAY": "2026-11-05"}, "alfa")[1])
        self.assertIn("expired", run("followup", {**env, "FB_TODAY": "2026-11-23"}, "alfa")[1])
        d, _, env = make()
        open(f"{d}/dnc.csv", "a").write("alfa.example,2026-11-03,no\n")
        self.assertIn("do-not-contact", run("followup", env, "alfa")[1])

    def test_unapproved_template_blocks_draft_but_not_preview(self):
        _, w, env = make()
        open(f"{w}/mail.md", "w").write("## Follow-up\nStatus: awaiting owner approval\n")
        self.assertIn("approved", run("followup", env, "alfa")[1])
        code, out = run("followup", env, "alfa", "--preview")
        self.assertEqual(code, 0)
        self.assertIn("PREVIEW", out)
        self.assertFalse(os.path.exists(f"{w}/businesses/alfa-followup.txt"))


if __name__ == "__main__":
    unittest.main()
