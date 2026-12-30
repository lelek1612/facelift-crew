#!/usr/bin/env python3
"""Model subscription detection and the fixes after the clean-install test. Same stubs as test_v1.py: no real
logins, mail or network. Run: python3 tests/test_fixes.py"""
import json, os, smtplib, subprocess, sys, unittest, urllib.request

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import test_v1
from test_v1 import REPO, free_port

SUB_AUTH = "anthropic (1 credentials):\n  #1  claude_code          oauth   id=abc123 priority=0 claude_code ←\n"
CODEX_AUTH = "openai-codex (1 credentials):\n  #1  me@example.org work  oauth   id=abc124 priority=0 device_code ←\n"
KEY_AUTH = "anthropic (1 credentials):\n  #1  ANTHROPIC_API_KEY    api_key id=abc125 priority=0 env:ANTHROPIC_API_KEY ←\n"
# Stand-in for the hermes CLI: logins come from FAKE_AUTH, profiles and config live in HERMES_HOME.
FAKE_HERMES = r'''#!/usr/bin/env python3
import json, os, sys
home, a, prof = os.environ["HERMES_HOME"], sys.argv[1:], "default"
os.makedirs(home, exist_ok=True)
open(f"{home}/calls.log", "a").write(json.dumps(a) + "\n")
if a[0] == "-p": prof, a = a[1], a[2:]
cfg = (home if prof == "default" else f"{home}/profiles/{prof}") + "/cfg.json"
values = json.load(open(cfg)) if os.path.exists(cfg) else {}
if a[:2] == ["auth", "list"]: print(os.environ.get("FAKE_AUTH", ""), end="")
elif a[:2] == ["profile", "create"]: os.makedirs(f"{home}/profiles/{a[2]}")
elif a[:2] == ["config", "set"]: values[a[2]] = a[3]; json.dump(values, open(cfg, "w"))
elif a[:2] == ["config", "get"]: print(values.get(a[2], f"Config key not set: {a[2]}"))
elif a[:3] == ["kanban", "boards", "create"]: os.makedirs(f"{home}/kanban/boards/{a[3]}")
elif a[:2] == ["gateway", "status"]: print("Gateway is not running")
'''


class Stubs(unittest.TestCase):
    """The private repo copy and helpers of test_v1.V1, without re-running its tests."""


for _name in ("setUp", "tearDown", "config", "write", "read", "run_tool", "serve", "new_demo", "publish", "draft"):
    setattr(Stubs, _name, getattr(test_v1.V1, _name))


class Subscription(Stubs):
    def setUp(self):
        super().setUp()
        os.makedirs(f"{self.d}/bin")
        with open(f"{self.d}/bin/hermes", "w") as f:
            f.write(FAKE_HERMES)
        os.chmod(f"{self.d}/bin/hermes", 0o755)
        self.home = f"{self.d}/hermes"
        self.env.update(HERMES_HOME=self.home, PATH=f"{self.d}/bin:" + os.environ["PATH"])

    def tool(self, name, auth, *args):
        return self.run_tool(name, *args, env={**self.env, "FAKE_AUTH": auth})

    def install(self, auth):
        return self.tool("install", auth, "--skip-deps", "--skip-skills")

    def calls(self):
        with open(f"{self.home}/calls.log") as f:
            return [json.loads(line) for line in f]

    def model(self, profile):
        path = f"{self.home}/profiles/{profile}/cfg.json"
        if not os.path.exists(path):
            return None
        with open(path) as f:
            c = json.load(f)
        return c["model.provider"], c["model.default"]

    def test_subscription_is_used_and_seen_by_new_profiles(self):
        code, out = self.install(SUB_AUTH)
        self.assertEqual(code, 0, out)
        self.assertIn("model subscription: anthropic", out)
        self.assertEqual(out.count("sees the anthropic login"), 7, out)
        creates = [c for c in self.calls() if "create" in c and "profile" in c]
        self.assertEqual(len(creates), 7)
        self.assertTrue(all("--no-credentials" in c for c in creates), creates)
        self.assertEqual(self.model("designer"), ("anthropic", "claude-sonnet-5-5"))
        self.assertEqual(self.model("scout"), ("anthropic", "claude-haiku-5-5"))
        out = self.tool("doctor", SUB_AUTH, "--offline")[1]
        self.assertIn("ok   model subscription: anthropic", out)
        self.assertIn("ok   model login for scout (anthropic)", out)

    def test_models_match_the_detected_provider(self):
        code, out = self.install(CODEX_AUTH)
        self.assertEqual(code, 0, out)
        self.assertEqual(self.model("designer"), ("openai-codex", "gpt-6-sol"))
        self.assertNotIn("example.org work", out)

    def test_api_key_only_is_not_used_silently(self):
        code, out = self.install(KEY_AUTH)
        self.assertEqual(code, 3, out)
        self.assertIn("not switching to paid API", out)
        self.assertIn("hermes auth add anthropic --type oauth", out)
        self.assertIsNone(self.model("designer"))
        code, out = self.tool("doctor", KEY_AUTH, "--offline")
        self.assertEqual(code, 1, out)
        self.assertIn("FAIL model subscription", out)
        # after the login, the same command finishes the job
        code, out = self.install(SUB_AUTH)
        self.assertEqual(code, 0, out)
        self.assertEqual(self.model("designer"), ("anthropic", "claude-sonnet-5-5"))

    def test_subscription_with_a_key_beside_it_is_refused(self):
        code, out = self.install(SUB_AUTH + KEY_AUTH.split("\n", 1)[1])
        self.assertEqual(code, 3, out)
        self.assertIn("may bill the key", out)

    def test_nothing_logged_in(self):
        code, out = self.install("")
        self.assertEqual(code, 3, out)
        self.assertIn("Hermes has no model login", out)
        self.assertIn("hermes auth add", out)
        code, out = self.tool("doctor", "", "--offline")
        self.assertEqual(code, 1, out)
        self.assertIn("FAIL model subscription", out)

    def test_api_key_when_chosen_on_purpose(self):
        self.write("config.toml", self.read("config.toml") + '[models]\nauth = "api-key"\nprovider = "anthropic"\n')
        code, out = self.install(KEY_AUTH)
        self.assertEqual(code, 0, out)
        self.assertIn("billed per use", out)
        self.assertFalse(any("--no-credentials" in c for c in self.calls()))

    @unittest.skipUnless(os.path.isdir(f"{REPO}/check/node_modules/playwright-core") and os.path.isdir(f"{REPO}/photos/node_modules/sharp"),
                         "run `npm ci` in check/ and photos/ for the doctor test")
    def test_doctor_in_test_mode_only_misses_login_and_gateway(self):
        for d in ("check", "photos"):
            os.symlink(f"{REPO}/{d}/node_modules", f"{self.repo}/{d}/node_modules")
        self.env["UNSUBSCRIBE_PORT"] = str(free_port())
        self.install("")
        for role, names in (("designer", ("hallmark", "design-md", "modern-web-guidance", "frontend-design")), ("reviewer", ("frontend-design",))):
            for name in names:
                os.makedirs(f"{self.home}/profiles/{role}/skills/{name}")
                open(f"{self.home}/profiles/{role}/skills/{name}/SKILL.md", "w").close()
        self.serve("unsubscribe/unsubscribe.py", int(self.env["UNSUBSCRIBE_PORT"]), env=self.env)
        self.serve("publish/local-server", self.web)
        out = self.tool("doctor", "")[1]
        fails = [line for line in out.splitlines() if line.startswith("FAIL")]
        self.assertIn("ok   unsubscribe service reachable", out)
        self.assertEqual([f for f in fails if not f.startswith(("FAIL model subscription", "FAIL model login", "FAIL gateway"))], [], out)


class AfterCleanInstall(Stubs):
    def test_unsubscribe_through_the_local_web_server(self):
        self.draft()  # starts publish/local-server on self.web
        self.write("data/status.md", "| Example Bakery (bakery) | draft | - | - | - |\n")
        token = self.read("data/state/unsubscribe/tokens.tsv").split("\t")[0]
        for p in self.procs:
            p.kill()
            p.wait()
        port = free_port()
        self.env["UNSUBSCRIBE_PORT"] = str(port)
        self.serve("unsubscribe/unsubscribe.py", port, env=self.env)
        self.serve("publish/local-server", self.web)
        base = f"http://127.0.0.1:{self.web}/unsubscribe"
        with urllib.request.urlopen(f"{base}/style.css") as r:
            self.assertEqual((r.status, r.headers["Content-Type"]), (200, "text/css; charset=utf-8"))
        urllib.request.urlopen(f"{base}/{token}", data=b"List-Unsubscribe=One-Click").close()
        self.assertIn("office@bakery.invalid", self.read("do-not-contact.csv"))

    @unittest.skipUnless(os.path.isdir(f"{REPO}/check/node_modules/lighthouse"), "run `cd check && npm ci` for the browser test")
    def test_hung_measurement_ends_with_an_error(self):
        self.new_demo()
        os.symlink(f"{REPO}/check/node_modules", f"{self.repo}/check/node_modules")
        self.write("check/pii-patterns.txt", "NEVER-IN-A-DEMO\n")
        args = ("check/check", "bakery-v1", "--out", f"{self.d}/check-out")
        code, out = self.run_tool(*args, env={**self.env, "CHECK_LH_TIMEOUT_S": "0.05"})
        self.assertIn("Lighthouse failed: timed out", out)
        self.assertEqual(code, 1, out)
        code, out = self.run_tool(*args, env={**self.env, "CHECK_TIMEOUT_S": "0.05"})
        self.assertEqual(code, 2, out)
        self.assertIn("timed out", out)

    def test_map_refusal_is_explained(self):
        js = ("const {geocode} = await import(process.argv[1]);"
              "await geocode('1 High Street, Sampletown', {cache: false, cacheDir: process.argv[2], fetchImpl: async () => ({ok: false, status: 403})})"
              ".catch((e) => console.log(e.message));")
        out = subprocess.run(["node", "--input-type=module", "-e", js, f"{self.repo}/mapimg/lib.mjs", f"{self.d}/cache"],
                             capture_output=True, text=True, env=self.env, timeout=60).stdout
        self.assertIn("sender.email", out)

    def test_local_smtp_sink_accepts_a_message(self):
        port = free_port()
        self.serve("publish/local-smtp-sink", port)
        with smtplib.SMTP("127.0.0.1", port, timeout=5) as s:
            self.assertEqual(s.sendmail("a@example.invalid", ["b@example.invalid"], "Subject: hi\r\n\r\nbody"), {})


if __name__ == "__main__":
    unittest.main()
