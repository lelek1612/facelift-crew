#!/usr/bin/env python3
"""Test without network or real cards: --dry-run and a full run with a fake `hermes` and a temporary database.
Run: python3 chain/test.py"""
import json, os, sqlite3, subprocess, sys, tempfile, unittest

CHAIN = os.path.join(os.path.dirname(os.path.abspath(__file__)), "chain")
ARGS = ["example-business", "--name", "Example", "--url", "http://business.example/", "--place", "Town"]

FAKE = """#!/usr/bin/env python3
import sys, json, sqlite3, os
d = os.environ["FAKE_DIR"]; a = sys.argv[1:]  # kanban --board B <verb> ... | -p <profile> config get / auth list
if a[0] == "-p":
    if a[2] == "config": print("anthropic")
    else: print("anthropic (1 credentials):\\n  #1  me  " + os.environ.get("FAKE_AUTH", "oauth") + " id=1 priority=0 x")
    sys.exit(0)
verb = a[3]; open(d + "/calls.log", "a").write(json.dumps(a[3:]) + "\\n")
con = sqlite3.connect(d + "/k.db")
if verb == "create":
    n = len(open(d + "/calls.log").read().splitlines())
    print(json.dumps({"id": f"t_{n:04d}"}))
    p = a[a.index("--parent") + 1] if "--parent" in a else None
    if os.environ.get("FAKE_INHERIT") and p and con.execute("select 1 from kanban_notify_subs where task_id=?", (p,)).fetchone():
        con.execute("insert or ignore into kanban_notify_subs(task_id) values (?)", (f"t_{n:04d}",)); con.commit()  # inherited from the parent
elif verb == "notify-unsubscribe" and not os.environ.get("FAKE_NOUNSUB"):
    con.execute("delete from kanban_notify_subs where task_id=?", (a[-1],)); con.commit()
elif verb == "notify-subscribe" and not os.environ.get("FAKE_NOSUB"):
    for t in (a[4], *([os.environ["FAKE_EXTRA"]] if os.environ.get("FAKE_EXTRA") else [])):
        con.execute("insert or ignore into kanban_notify_subs(task_id) values (?)", (t,))
    con.commit()
"""


class Chain(unittest.TestCase):
    def run_chain(self, *extra, env=None):
        return subprocess.run([sys.executable, CHAIN, *ARGS, *extra], capture_output=True, text=True,
                              env={**os.environ, "FACELIFT_CONFIG": "/dev/null", "CHAIN_CHAT_ID": "000000000", "CHAIN_HERMES": "false", **(env or {})})

    def test_dry_run_plan(self):
        r = self.run_chain("--dry-run", "--show-bodies")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.count("\n[") + 1, 8)
        self.assertNotRegex(r.stdout, r"\{(slug|business|reviewer|fix|verif|mailer|similar|place)\}")
        self.assertNotIn("9:00", r.stdout)  # the demo must not invent opening hours
        self.assertIn("--initial-status blocked", r.stdout)
        self.assertIn("MAIL_APPROVED_TASK=<id:mailer>", r.stdout)
        self.assertIn("only <id:draft>", r.stdout)
        for k in ("designer", "fix"):  # three skills on the Designer cards, Reviewer unchanged
            self.assertRegex(r.stdout, rf"\[{k}\s*\].*--skill hallmark --skill design-md --skill modern-web-guidance")
        self.assertEqual(r.stdout.count("modern-web-guidance --"), 0)
        self.assertEqual(r.stdout.count("--skill modern-web-guidance"), 2)
        r = self.run_chain("--dry-run", "--no-hallmark")
        self.assertIn("--skill frontend-design --skill design-md --skill modern-web-guidance", r.stdout)

    def test_without_chat_id_no_subscription(self):
        r, calls = self.full(CHAIN_CHAT_ID="")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual([c[0] for c in calls], ["create"] * 8 + ["edit"])

    def full(self, *extra, **env):
        d = tempfile.mkdtemp()
        fake = d + "/hermes"; open(fake, "w").write(FAKE); os.chmod(fake, 0o755)
        con = sqlite3.connect(d + "/k.db")
        con.executescript("create table kanban_notify_subs(task_id text primary key); create table tasks(id text,title text,status text);")
        con.execute("insert into kanban_notify_subs values ('t_9999')"); con.commit()  # the previous business's draft (parent from --after)
        r = self.run_chain("--db", d + "/k.db", *extra, env={"CHAIN_HERMES": fake, "FAKE_DIR": d, **env})
        calls = [json.loads(l) for l in open(d + "/calls.log")]
        return r, calls

    def test_api_key_is_never_used_silently(self):
        d = tempfile.mkdtemp()
        open(d + "/hermes", "w").write(FAKE); os.chmod(d + "/hermes", 0o755)
        con = sqlite3.connect(d + "/k.db"); con.executescript("create table tasks(id text,title text,status text);")
        r = self.run_chain("--db", d + "/k.db", env={"CHAIN_HERMES": d + "/hermes", "FAKE_DIR": d, "FAKE_AUTH": "api_key"})
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn("not switching to paid API", r.stdout)
        self.assertFalse(os.path.exists(d + "/calls.log"))

    def test_full_run_subscribes_only_draft(self):
        r, calls = self.full()
        self.assertIn("claude-sonnet-5-5", calls[1])
        self.assertIn("claude-haiku-5-5", calls[0])
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual([c[0] for c in calls], ["create"] * 8 + ["edit", "notify-subscribe"])
        self.assertEqual(calls[-1][1], "t_0007")  # draft card (7th)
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
        # --after t_9999 has a subscription; the fake copies it to every child, after cleanup only the draft (t_0007) keeps it
        r, calls = self.full("--after", "t_9999", FAKE_INHERIT="1")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("['t_0007'] -> OK", r.stdout)
        un = sorted(c[-1] for c in calls if c[0] == "notify-unsubscribe")
        self.assertEqual(un, [f"t_{i:04d}" for i in (1, 2, 3, 4, 5, 6, 8)])  # without t_9999 (the previous business's card)

    def test_unsubscribe_failure_fails(self):
        r, _ = self.full("--after", "t_9999", FAKE_INHERIT="1", FAKE_NOUNSUB="1")
        self.assertEqual(r.returncode, 1); self.assertIn("ERROR", r.stdout)

    def test_missing_subscription_fails(self):
        r, _ = self.full(FAKE_NOSUB="1")
        self.assertEqual(r.returncode, 1)


if __name__ == "__main__":
    unittest.main()
