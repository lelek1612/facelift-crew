#!/usr/bin/env python3
"""Tests of the v1 pieces on temporary directories and local stubs: no real mail, server, domain or model.
Run: python3 tests/test_v1.py          (the browser test runs only when check/node_modules exists)"""
import os, pty, shutil, socket, socketserver, subprocess, sys, tempfile, threading, time, unittest, urllib.request

REPO = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
FACTS = """# Example Bakery

- Website: http://bakery.invalid/
- Address: 1 High Street, Sampletown
- Town: Sampletown
- Phone: +44 20 7946 0000
- Business e-mail: office@bakery.invalid
- Address source (URL): http://bakery.invalid/contact
- Name in mail: Example Bakery

## Offer
Bread.
"""


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Smtp(socketserver.ThreadingTCPServer):
    """Accepts every message and keeps it."""
    daemon_threads = True

    class H(socketserver.StreamRequestHandler):
        def handle(self):
            w = lambda t: self.wfile.write(t.encode() + b"\r\n")
            w("220 stub")
            data = None
            for raw in self.rfile:
                line = raw.decode().rstrip("\r\n")
                if data is not None:
                    if line == ".":
                        self.server.mails.append("\n".join(data))
                        data = None
                        w("250 ok")
                    else:
                        data.append(line)
                elif line.upper() == "DATA":
                    data = []
                    w("354 go")
                elif line.upper() == "QUIT":
                    w("221 bye")
                    return
                else:
                    w("250 ok")


class V1(unittest.TestCase):
    def setUp(self):
        d = self.d = tempfile.mkdtemp()
        # a private copy of the repo: the tools write demos, do-not-contact.csv and config next to themselves
        self.repo = f"{d}/repo"
        shutil.copytree(REPO, self.repo, ignore=shutil.ignore_patterns(".git", "node_modules", "data", "config.toml", "do-not-contact.csv", "*-v1", "*-v1-notes", "__pycache__"))
        self.smtp = Smtp(("127.0.0.1", 0), Smtp.H)
        self.smtp.mails = []
        threading.Thread(target=self.smtp.serve_forever, daemon=True).start()
        self.web = free_port()
        self.config(f'''[server]
domain = "http://127.0.0.1:{self.web}"
[sender]
name = "Sam Sender"
email = "sam@sender.invalid"
[smtp]
host = "127.0.0.1"
port = {self.smtp.server_address[1]}
security = "none"
''')
        self.env = {**os.environ, "FACELIFT_CONFIG": f"{self.repo}/config.toml"}
        os.makedirs(f"{self.repo}/data/businesses")
        self.write("data/businesses/bakery.md", FACTS)
        self.write("do-not-contact.csv", "email,date,notes\n")
        self.procs = []

    def tearDown(self):
        for p in self.procs:
            p.kill()
            p.wait()
        self.smtp.shutdown()
        self.smtp.server_close()
        shutil.rmtree(self.d, ignore_errors=True)

    def config(self, text):
        self.write("config.toml", text)

    def write(self, path, text):
        with open(f"{self.repo}/{path}", "w", encoding="utf-8") as f:
            f.write(text)

    def read(self, path):
        with open(f"{self.repo}/{path}", encoding="utf-8") as f:
            return f.read()

    def run_tool(self, *args, env=None):
        r = subprocess.run([f"{self.repo}/{args[0]}", *args[1:]], capture_output=True, text=True, env=env or self.env, cwd=self.repo, timeout=300)
        return r.returncode, r.stdout + r.stderr

    def serve(self, script, port, env=None):
        p = subprocess.Popen([sys.executable, f"{self.repo}/{script}", *([] if env else [str(port)])], env=env or self.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.procs.append(p)
        for _ in range(100):
            try:
                socket.create_connection(("127.0.0.1", port), 0.2).close()
                return
            except OSError:
                time.sleep(0.05)
        self.fail(f"{script} did not start")

    def new_demo(self):
        code, out = self.run_tool("template/template", "new", "bakery", "--facts", "data/businesses/bakery.md", "--out", "bakery-v1", "--no-map")
        self.assertEqual(code, 0, out)
        return self.read("bakery-v1/index.html")

    def publish(self):
        self.new_demo()
        self.serve("publish/local-server", self.web)
        code, out = self.run_tool("publish/demo", "publish", "bakery", "bakery-v1", "--allow-js")
        self.assertEqual(code, 0, out)
        return out.split("URL: ")[1].split()[0]

    def draft(self):
        self.publish()
        fake_live = f"{self.d}/live"
        with open(fake_live, "w") as f:
            f.write("#!/bin/sh\necho '{}'\n")
        os.chmod(fake_live, 0o755)
        code, out = self.run_tool("draft/draft", "bakery", "--variant", "a", env={**self.env, "DRAFT_LIVE": fake_live})
        self.assertEqual(code, 0, out)

    def approve(self, answer):
        master, slave = pty.openpty()
        os.write(master, (answer + "\n").encode())
        p = subprocess.run([f"{self.repo}/send/send-mail", "--approve", "bakery"], stdin=slave, capture_output=True, text=True, env=self.env, timeout=30)
        os.close(master)
        os.close(slave)
        return p.returncode, p.stdout + p.stderr

    def send(self):
        return self.run_tool("send/send-mail", "bakery", env={**self.env, "MAIL_APPROVED_TASK": "t_1"})

    def test_template_fills_facts_and_invents_no_hours(self):
        page = self.new_demo()
        for want in ("Example Bakery", 'href="tel:+442079460000"', "mailto:office@bakery.invalid", "noindex", "sam@sender.invalid"):
            self.assertIn(want, page)
        self.assertNotIn("{{", page)
        self.assertNotIn("Opening hours", page)
        self.assertEqual(self.run_tool("template/template", "new", "bakery", "--facts", "data/businesses/bakery.md", "--out", "bakery-v1")[0], 2)

    def test_publish_and_remove(self):
        url = self.publish()
        with urllib.request.urlopen(url) as r:
            self.assertIn("noindex", r.headers["X-Robots-Tag"])
        for bad in ("/demo/", "/demo/" + "0" * 24 + "/", "/state/sent-log.txt"):
            with self.assertRaises(urllib.error.HTTPError):
                urllib.request.urlopen(f"http://127.0.0.1:{self.web}{bad}")
        self.assertIn("already has an active demo", self.run_tool("publish/demo", "publish", "bakery", "bakery-v1", "--allow-js")[1])
        self.assertEqual(self.run_tool("publish/demo", "remove", "bakery")[0], 0)
        with self.assertRaises(urllib.error.HTTPError):
            urllib.request.urlopen(url)

    def test_publish_refuses_external_resources(self):
        self.new_demo()
        self.write("bakery-v1/index.html", '<img src="https://elsewhere.invalid/x.png">')
        code, out = self.run_tool("publish/demo", "publish", "bakery", "bakery-v1", "--allow-js")
        self.assertEqual(code, 2, out)
        self.assertIn("external resource", out)

    def test_draft_has_no_price_placeholder_and_sends_only_after_approval(self):
        self.draft()
        mail = self.read("data/businesses/bakery-mail.txt")
        self.assertIn("Sam Sender", mail)
        self.assertNotIn("PRICE", mail)
        self.assertNotIn("options", mail)

        code, out = self.send()
        self.assertEqual(code, 1, out)
        self.assertIn("not approved", out)
        code, out = self.run_tool("send/send-mail", "--approve", "bakery")  # no terminal
        self.assertIn("human at a terminal", out)
        self.assertIn("not approved", self.approve("wrong@bakery.invalid")[1])
        self.assertEqual(self.approve("office@bakery.invalid")[0], 0)

        self.write("data/businesses/bakery-mail.txt", mail + "changed")
        self.assertIn("changed after approval", self.send()[1])
        self.write("data/businesses/bakery-mail.txt", mail)
        self.assertEqual(self.smtp.mails, [])

        code, out = self.send()
        self.assertEqual(code, 0, out)
        self.assertEqual(len(self.smtp.mails), 1)
        self.assertIn("List-Unsubscribe-Post: List-Unsubscribe=One-Click", self.smtp.mails[0])
        self.assertIn(" to=office@bakery.invalid approved=t_1 kind=mail ", self.read("data/state/sent-log.txt"))
        self.assertEqual(self.approve("office@bakery.invalid")[0], 0)
        self.assertIn("already got", self.send()[1])
        self.assertEqual(len(self.smtp.mails), 1)

    def test_failed_connection_frees_the_address(self):
        self.draft()
        self.assertEqual(self.approve("office@bakery.invalid")[0], 0)
        self.write("config.toml", self.read("config.toml").replace(f"port = {self.smtp.server_address[1]}", f"port = {free_port()}"))
        self.assertIn("not sent", self.send()[1])
        self.assertEqual(self.read("data/state/sent-log.txt"), "")

    def test_unsubscribe_blocks_sending_and_removes_demo(self):
        url_demo = None
        self.draft()
        self.write("data/status.md", "| Example Bakery (bakery) | draft | - | - | - |\n")
        token = self.read("data/state/unsubscribe/tokens.tsv").split("\t")[0]
        port = free_port()
        self.serve("unsubscribe/unsubscribe.py", port, env={**self.env, "UNSUBSCRIBE_PORT": str(port)})
        urllib.request.urlopen(f"http://127.0.0.1:{port}/unsubscribe/{token}", data=b"List-Unsubscribe=One-Click").close()
        self.assertIn("office@bakery.invalid", self.read("do-not-contact.csv"))
        self.assertIn("removed", self.read("data/manifest.tsv"))
        self.assertIn("do-not-contact", self.send()[1])

    def test_doctor_reports_an_empty_config(self):
        self.config("")
        code, out = self.run_tool("doctor", "--offline", env={**self.env, "HERMES_HOME": f"{self.d}/hermes"})
        self.assertEqual(code, 1, out)
        for key in ("server.domain", "sender.name", "sender.email", "smtp.host"):
            self.assertIn(f"FAIL config {key}", out)

    def test_install_refuses_foreign_profiles(self):
        home = f"{self.d}/hermes"
        os.makedirs(f"{home}/profiles/designer")
        with open(f"{home}/profiles/designer/SOUL.md", "w") as f:
            f.write("mine")
        os.makedirs(f"{self.d}/bin")
        with open(f"{self.d}/bin/hermes", "w") as f:
            f.write("#!/bin/sh\nexit 1\n")
        os.chmod(f"{self.d}/bin/hermes", 0o755)
        code, out = self.run_tool("install", env={**self.env, "HERMES_HOME": home, "PATH": f"{self.d}/bin:" + os.environ["PATH"]})
        self.assertEqual(code, 2, out)
        self.assertIn("REFUSED", out)
        with open(f"{home}/profiles/designer/SOUL.md") as f:
            self.assertEqual(f.read(), "mine")
        self.assertFalse(os.path.exists(f"{self.repo}/data/status.md"))

    @unittest.skipUnless(os.path.isdir(f"{REPO}/check/node_modules/playwright-core"), "run `cd check && npm ci` for the browser test")
    def test_template_passes_the_measurements(self):
        self.new_demo()
        os.symlink(f"{REPO}/check/node_modules", f"{self.repo}/check/node_modules")
        self.write("check/pii-patterns.txt", "NEVER-IN-A-DEMO\n")
        code, out = self.run_tool("check/check", "bakery-v1", "--no-lighthouse", "--out", f"{self.d}/check-out")
        self.assertEqual(code, 0, out)


if __name__ == "__main__":
    unittest.main()
