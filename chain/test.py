#!/usr/bin/env python3
"""Test bez sieci i bez prawdziwych kart: --dry-run oraz pełny przebieg z atrapą `hermes` i tymczasową bazą.
Uruchom: python3 chain/test.py"""
import json, os, sqlite3, subprocess, sys, tempfile, unittest

CHAIN = os.path.join(os.path.dirname(os.path.abspath(__file__)), "chain")
ARGS = ["przyklad-firma", "--name", "Przykład", "--url", "http://przyklad.example/", "--place", "Miasto"]

FAKE = """#!/usr/bin/env python3
import sys, json, sqlite3, os
d = os.environ["FAKE_DIR"]; a = sys.argv[1:]  # kanban --board B <verb> ...
verb = a[3]; open(d + "/calls.log", "a").write(json.dumps(a[3:]) + "\\n")
con = sqlite3.connect(d + "/k.db")
if verb == "create":
    n = len(open(d + "/calls.log").read().splitlines())
    print(json.dumps({"id": f"t_{n:04d}"}))
    p = a[a.index("--parent") + 1] if "--parent" in a else None
    if os.environ.get("FAKE_INHERIT") and p and con.execute("select 1 from kanban_notify_subs where task_id=?", (p,)).fetchone():
        con.execute("insert or ignore into kanban_notify_subs(task_id) values (?)", (f"t_{n:04d}",)); con.commit()  # dziedziczenie po rodzicu
elif verb == "notify-unsubscribe" and not os.environ.get("FAKE_NOUNSUB"):
    con.execute("delete from kanban_notify_subs where task_id=?", (a[-1],)); con.commit()
elif verb == "notify-subscribe" and not os.environ.get("FAKE_NOSUB"):
    for t in (a[4], *([os.environ["FAKE_EXTRA"]] if os.environ.get("FAKE_EXTRA") else [])):
        con.execute("insert or ignore into kanban_notify_subs(task_id) values (?)", (t,))
    con.commit()
"""


class Chain(unittest.TestCase):
    def run_chain(self, *extra, env=None):
        return subprocess.run([sys.executable, CHAIN, *ARGS, *extra], capture_output=True, text=True, env={**os.environ, **(env or {})})

    def test_dry_run_plan(self):
        r = self.run_chain("--dry-run", "--show-bodies")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.count("\n[") + 1, 8)
        self.assertNotRegex(r.stdout, r"\{(slug|firma|reviewer|fix|verif|mailer|similar|place)\}")
        self.assertIn("--initial-status blocked", r.stdout)
        self.assertIn("MAIL_APPROVED_TASK=<id:mailer>", r.stdout)
        self.assertIn("tylko <id:draft>", r.stdout)
        for k in ("designer", "fix"):  # trzy skille na kartach Designer, Reviewer bez zmian
            self.assertRegex(r.stdout, rf"\[{k}\s*\].*--skill hallmark --skill design-md --skill modern-web-guidance")
        self.assertEqual(r.stdout.count("modern-web-guidance --"), 0)
        self.assertEqual(r.stdout.count("--skill modern-web-guidance"), 2)
        self.assertEqual(r.stdout.count("czy użyłaś (search/retrieve)"), 2)
        r = self.run_chain("--dry-run", "--bez-hallmark")
        self.assertIn("--skill frontend-design --skill design-md --skill modern-web-guidance", r.stdout)

    def full(self, *extra, **env):
        d = tempfile.mkdtemp()
        fake = d + "/hermes"; open(fake, "w").write(FAKE); os.chmod(fake, 0o755)
        con = sqlite3.connect(d + "/k.db")
        con.executescript("create table kanban_notify_subs(task_id text primary key); create table tasks(id text,title text,status text);")
        con.execute("insert into kanban_notify_subs values ('t_9999')"); con.commit()  # draft poprzedniej firmy (rodzic z --after)
        r = self.run_chain("--db", d + "/k.db", *extra, env={"CHAIN_HERMES": fake, "FAKE_DIR": d, **env})
        calls = [json.loads(l) for l in open(d + "/calls.log")]
        return r, calls

    def test_full_run_subscribes_only_draft(self):
        r, calls = self.full()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual([c[0] for c in calls], ["create"] * 8 + ["edit", "notify-subscribe"])
        self.assertEqual(calls[-1][1], "t_0007")  # karta draftu (7.)
        mailer = calls[7]; self.assertIn("blocked", mailer)
        self.assertEqual(calls[8][1], "t_0008")
        self.assertIn("MAIL_APPROVED_TASK=t_0008 ", calls[8][3])
        self.assertTrue(all("--parent" in c and c[c.index("--parent") + 1] == f"t_{i:04d}" for i, c in enumerate(calls[1:8], 1)))
        self.assertIn("created-by", " ".join(calls[0]))

    def test_extra_subscription_removed(self):
        r, calls = self.full(FAKE_EXTRA="t_0003")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual([c[-1] for c in calls if c[0] == "notify-unsubscribe"], ["t_0003"])

    def test_inherited_subscriptions_removed(self):
        # --after t_9999 ma subskrypcję; atrapa kopiuje ją na każde dziecko, po poprawce zostaje tylko draft (t_0007)
        r, calls = self.full("--after", "t_9999", FAKE_INHERIT="1")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("['t_0007'] -> OK", r.stdout)
        un = sorted(c[-1] for c in calls if c[0] == "notify-unsubscribe")
        self.assertEqual(un, [f"t_{i:04d}" for i in (1, 2, 3, 4, 5, 6, 8)])  # bez t_9999 (karta poprzedniej firmy)

    def test_unsubscribe_failure_fails(self):
        r, _ = self.full("--after", "t_9999", FAKE_INHERIT="1", FAKE_NOUNSUB="1")
        self.assertEqual(r.returncode, 1); self.assertIn("BŁĄD", r.stdout)

    def test_missing_subscription_fails(self):
        r, _ = self.full(FAKE_NOSUB="1")
        self.assertEqual(r.returncode, 1)


if __name__ == "__main__":
    unittest.main()
