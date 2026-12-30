#!/usr/bin/env python3
"""A fresh agent gets through without help: the mail promises only what the demo has, the "Try it" address matches the
mock site, and the tools find Chromium under a foreign HOME. Run: python3 tests/test_agent_ready.py"""
import os, re, subprocess, sys, unittest

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import test_fixes
from test_v1 import REPO

MAP = '<figure><img src="img/map.webp" alt="Directions map"></figure>'


class Mail(test_fixes.Stubs):
    def mails(self, edit):
        """Publishes the demo after `edit` of its page; returns the preview of both variants (text, HTML)."""
        page = edit(self.new_demo())
        self.write("bakery-v1/index.html", page)
        os.makedirs(f"{self.repo}/bakery-v1/img", exist_ok=True)
        self.write("bakery-v1/img/map.webp", "stub")
        self.serve("publish/local-server", self.web)
        code, out = self.run_tool("publish/demo", "publish", "bakery", "bakery-v1", "--allow-js")
        self.assertEqual(code, 0, out)
        result = {}
        for variant in "ab":
            env = {**self.env, "DRAFT_PREVIEW": "1", "DRAFT_PREVIEW_HTML": f"{self.d}/{variant}.html", "DRAFT_LIVE": "false"}
            code, out = self.run_tool("draft/draft", "bakery", "--variant", variant, env=env)
            self.assertEqual(code, 0, out)
            with open(f"{self.d}/{variant}.html", encoding="utf-8") as f:
                result[variant] = out, f.read()
        return result

    def test_no_map_in_demo_no_map_in_mail(self):
        for text, page in self.mails(lambda p: p).values():
            self.assertNotRegex(text + page, r"(?i)\bmap\b")
            self.assertIn("contact form", text)

    def test_map_in_demo_is_mentioned(self):
        for text, _ in self.mails(lambda p: p.replace("</main>", MAP + "</main>")).values():
            self.assertIn("a map with directions", text)

    def test_no_form_and_no_description_are_not_claimed(self):
        bare = lambda p: re.sub(r'<form\b.*?</form>|<meta name="description"[^>]*>', "", p, flags=re.S)
        for text, page in self.mails(bare).values():
            self.assertNotIn("contact form", text)
            self.assertNotIn("descriptions", text + page)


class TryIt(unittest.TestCase):
    def test_install_address_is_the_one_on_the_mock_site(self):
        with open(f"{REPO}/INSTALL.md", encoding="utf-8") as f:
            address = re.search(r'--address "([^"]+)"', f.read())[1]
        with open(f"{REPO}/examples/mock-site/index.html", encoding="utf-8") as f:
            self.assertIn(f"<p>{address}<br>", f.read())


@unittest.skipUnless(os.path.isdir(f"{REPO}/check/node_modules/playwright-core"), "run `./install` for the browser test")
class ProfileHome(test_fixes.Stubs):
    """A worker's HOME is its profile directory; Chromium is in the account's real cache."""

    def setUp(self):
        super().setUp()
        os.symlink(f"{REPO}/check/node_modules", f"{self.repo}/check/node_modules")
        os.makedirs(f"{self.d}/home")
        os.makedirs(f"{self.d}/bin")
        # a stub: the real hermes installs itself (about 1 GB) into an empty HERMES_HOME
        with open(f"{self.d}/bin/hermes", "w") as f:
            f.write("#!/bin/sh\nexit 1\n")
        os.chmod(f"{self.d}/bin/hermes", 0o755)
        self.env = {k: v for k, v in self.env.items() if k not in ("PLAYWRIGHT_BROWSERS_PATH", "XDG_CACHE_HOME", "HERMES_REAL_HOME")}
        # a dead download host: a tool that misses the browser must fail, not fetch hundreds of MB
        self.env.update(HOME=f"{self.d}/home", PLAYWRIGHT_DOWNLOAD_HOST="http://127.0.0.1:1", PLAYWRIGHT_SKIP_BROWSER_GC="1",
                        HERMES_HOME=f"{self.d}/hermes", PATH=f"{self.d}/bin:" + os.environ["PATH"])

    def test_every_tool_starts_chromium(self):
        js = "const m = await import(process.argv[1]); const b = await m.launchBrowser(); await b.close(); console.log('started')"
        for lib in ("mapimg/lib.mjs", "scout/lib.mjs"):
            r = subprocess.run(["node", "--input-type=module", "-e", js, f"{self.repo}/{lib}"], capture_output=True, text=True, env=self.env, timeout=60)
            self.assertIn("started", r.stdout, lib + r.stderr[-500:])
        self.new_demo()
        self.write("check/pii-patterns.txt", "NEVER-IN-A-DEMO\n")
        out = self.run_tool("qa/qa", "bakery-v1", "--facts", "data/businesses/bakery.md", "--no-lighthouse", "--out", f"{self.d}/qa")[1]
        self.assertNotIn("Executable doesn't exist", out)
        self.assertNotRegex(out, r"browser (measurement|error)|measurement failed|gave no result")
        self.assertIn("ok   Chromium starts", self.run_tool("doctor", "--offline")[1])

    def test_installer_uses_the_browser_that_is_there(self):
        os.makedirs(f"{self.repo}/photos/node_modules")  # present = no `npm ci`
        out = self.run_tool("install", "--skip-skills")[1]
        self.assertIn("ok   node dependencies and Chromium", out)
        self.assertFalse(os.path.exists(f"{self.d}/home/.cache/ms-playwright"))


if __name__ == "__main__":
    unittest.main()
