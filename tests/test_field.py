#!/usr/bin/env python3
"""Fixes after the full container test: https claim only when port 80 was really seen, temporary gateway reported,
status.md row found on unsubscribe, unsubscribe page under a sub-path. Run: python3 tests/test_field.py"""
import json, os, re, socket, subprocess, sys, time, unittest, urllib.parse, urllib.request

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import test_fixes
from test_v1 import REPO, free_port

# Ports 80 and 443 cannot be bound in a test, so default-port requests are rewritten to a local server.
# argv: path of scout/lib.mjs; prints redirect_to_https per case.
PROBE = r'''
import http from 'node:http';
import https from 'node:https';
const real = http.request;
let up, rootRedirects;
const server = http.createServer((q, r) => {
  if (rootRedirects && q.url === '/http/') { r.writeHead(301, { location: 'https://site.invalid/' }); return r.end(); }
  r.writeHead(200, { 'content-type': 'text/html' }); r.end('<title>x</title><p>mail: office@site.invalid, a page with enough visible text</p>');
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const P = server.address().port;
const fake = (u, o, cb) => {
  if (u.port) return u.protocol === 'https:' ? real('http://127.0.0.1:1/', o, cb) : real(u, o, cb);  // odd port: no TLS there
  const scheme = u.protocol.slice(0, -1);
  return real(`http://127.0.0.1:${up[scheme] ? P : 1}/${scheme}${u.pathname}`, o, cb);
};
http.request = fake; https.request = fake;
const { checkUrl } = await import(process.argv[1]);
const out = {};
for (const [name, url, ports, redirects] of [
  ['plain', 'http://site.invalid/', { http: 1 }],
  ['fallback', 'https://site.invalid/', { http: 1 }],
  ['port80_silent', 'https://site.invalid/', { https: 1 }],
  ['odd_port', `http://127.0.0.1:${P}/`, {}],
  ['odd_port_fallback', `https://127.0.0.1:${P}/`, {}],
  ['root_redirects', 'http://site.invalid/deep', { http: 1, https: 1 }, true],
]) { up = ports; rootRedirects = redirects; out[name] = (await checkUrl(url)).redirect_to_https; }
console.log(JSON.stringify(out));
server.close();
'''


class Https(test_fixes.Stubs):
    def test_no_redirect_is_claimed_only_for_an_answering_port_80(self):
        r = subprocess.run(["node", "--input-type=module", "-e", PROBE, f"{self.repo}/scout/lib.mjs"],
                           capture_output=True, text=True, env=self.env, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr[-800:])
        self.assertEqual(json.loads(r.stdout), {"plain": False, "fallback": False, "port80_silent": None,
                                                "odd_port": None, "odd_port_fallback": None, "root_redirects": True})

    @unittest.skipUnless(os.path.isdir(f"{REPO}/check/node_modules/playwright-core"), "run `./install` for the browser test")
    def test_live_check_keeps_the_port_and_claims_nothing(self):
        os.symlink(f"{REPO}/check/node_modules", f"{self.repo}/check/node_modules")
        port = free_port()
        self.procs.append(subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "-d",
                                            f"{self.repo}/examples/mock-site"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
        for _ in range(100):
            try:
                socket.create_connection(("127.0.0.1", port), 0.2).close()
                break
            except OSError:
                time.sleep(0.05)
        r = subprocess.run([f"{self.repo}/draft/live-check.mjs", f"http://127.0.0.1:{port}/"],
                           capture_output=True, text=True, env=self.env, timeout=90)
        live = json.loads(r.stdout)
        self.assertEqual((live["https_problem"], live["host"]), (None, f"127.0.0.1:{port}"), live)

    def test_certificate_paragraph_keeps_the_port(self):
        self.new_demo()
        self.serve("publish/local-server", self.web)
        self.assertEqual(self.run_tool("publish/demo", "publish", "bakery", "bakery-v1", "--allow-js")[0], 0)
        self.write("live", '#!/bin/sh\necho \'{"https_problem": "cert_expired", "host": "bakery.invalid:8443"}\'\n')
        os.chmod(f"{self.repo}/live", 0o755)
        env = {**self.env, "DRAFT_PREVIEW": "1", "DRAFT_LIVE": f"{self.repo}/live"}
        self.assertIn("https://bakery.invalid:8443/", self.run_tool("draft/draft", "bakery", "--variant", "a", env=env)[1])


class Gateway(test_fixes.Stubs):
    def doctor(self, *flags):
        os.makedirs(f"{self.d}/bin", exist_ok=True)
        with open(f"{self.d}/bin/hermes", "w") as f:
            f.write("#!/bin/sh\n[ \"$1 $2\" = \"gateway status\" ] && echo '✓ Gateway is running (PID: 1)'\nexit 0\n")
        os.chmod(f"{self.d}/bin/hermes", 0o755)
        os.makedirs(f"{self.d}/hermes", exist_ok=True)
        with open(f"{self.d}/hermes/gateway.pid", "w") as f:
            json.dump({"pid": 1, "argv": ["main.py", "gateway", "run", *flags]}, f)
        env = {**self.env, "HERMES_HOME": f"{self.d}/hermes", "PATH": f"{self.d}/bin:" + os.environ["PATH"]}
        out = self.run_tool("doctor", "--offline", env=env)[1]
        return [line for line in out.splitlines() if "gateway" in line][-1]

    def test_temporary_gateway_fails(self):
        for flags in (("--idle-exit", "--sessions-only"), ("--idle-exit",)):
            line = self.doctor(*flags)
            self.assertTrue(line.startswith("FAIL"), line)
            self.assertIn("hermes gateway run --replace", line)

    def test_permanent_gateway_passes(self):
        self.assertTrue(self.doctor("--replace").startswith("ok "))


class Unsubscribe(test_fixes.Stubs):
    TOKEN = "A" * 22

    def service(self):
        os.makedirs(f"{self.repo}/data/state/unsubscribe")
        self.write("data/state/unsubscribe/tokens.tsv", f"{self.TOKEN}\toffice@bakery.invalid\tbakery\n")
        port = free_port()
        self.serve("unsubscribe/unsubscribe.py", port, env={**self.env, "UNSUBSCRIBE_PORT": str(port)})
        return f"http://127.0.0.1:{port}"

    def test_row_the_agent_chain_asks_for_gets_do_not_contact(self):
        code, bodies = self.run_tool("chain/chain", "bakery", "--name", "Example Bakery", "--url", "http://bakery.invalid/",
                                     "--dry-run", "--show-bodies")
        self.assertEqual(code, 0, bodies)
        row = re.search(r"`(\| Example Bakery[^`]*\|)`", bodies)
        self.assertIsNotNone(row, "the copywriter card does not say what the status.md row looks like")
        self.write("data/status.md", row[1] + "\n")
        urllib.request.urlopen(f"{self.service()}/unsubscribe/{self.TOKEN}", data=b"List-Unsubscribe=One-Click").close()
        self.assertIn("| do_not_contact |", self.read("data/status.md"))

    def test_page_works_under_a_sub_path_and_names_the_sender(self):
        self.config(self.read("config.toml").replace(f"http://127.0.0.1:{self.web}", "https://demo.invalid/fc-test"))
        local = self.service()
        public = f"https://demo.invalid/fc-test/unsubscribe/{self.TOKEN}"
        for prefix in ("", "/fc-test"):  # a proxy may strip the sub-path or pass it on
            with urllib.request.urlopen(f"{local}{prefix}/unsubscribe/{self.TOKEN}") as r:
                page = r.read().decode()
            href = re.search(r'<link rel="stylesheet" href="([^"]+)"', page)[1]
            self.assertEqual(urllib.parse.urljoin(public, href), "https://demo.invalid/fc-test/unsubscribe/style.css")
            self.assertIn('<form method="post">', page)  # no action: posts to the public address
            self.assertIn("Sam Sender · demo.invalid", page)
            self.assertNotIn("example.com", page)
            with urllib.request.urlopen(f"{local}{prefix}/unsubscribe/style.css") as r:
                self.assertEqual(r.status, 200)
        self.write("data/status.md", "")  # ./install seeds it
        urllib.request.urlopen(f"{local}/fc-test/unsubscribe/{self.TOKEN}", data=b"").close()
        self.assertIn("office@bakery.invalid", self.read("do-not-contact.csv"))


if __name__ == "__main__":
    unittest.main()
