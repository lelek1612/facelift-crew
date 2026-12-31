#!/usr/bin/env python3
"""unsubscribe: opting out of mail with one link. Stdlib only. Description: README.md.
GET /unsubscribe/<token> shows a button and changes nothing; POST (button or RFC 8058 One-Click) unsubscribes."""
import csv, datetime, html, io, os, re, sys, threading
from urllib.parse import urlsplit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import subprocess

sys.path.insert(0, os.path.join(os.path.dirname(os.path.realpath(__file__)), "..", "lib"))
from site_locale import L
import config

DATA = os.environ.get("UNSUBSCRIBE_DATA", os.path.join(config.STATE, "unsubscribe"))  # never committed: tokens, queue, log
TOKENS = os.environ.get("UNSUBSCRIBE_TOKENS", f"{DATA}/tokens.tsv")  # token<TAB>email<TAB>slug
QUEUE = os.environ.get("UNSUBSCRIBE_QUEUE", f"{DATA}/demo-queue.txt")
LOG = os.environ.get("UNSUBSCRIBE_LOG", f"{DATA}/unsubscribe.log")
REPO = os.environ.get("UNSUBSCRIBE_REPO", config.REPO)
WIKI = os.environ.get("UNSUBSCRIBE_WIKI", config.DATA)
DRAIN = os.environ.get("UNSUBSCRIBE_DRAIN", os.path.join(os.path.dirname(os.path.realpath(__file__)), "unpublish-queue"))
NOTE = "unsubscribed via link"
TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{22}$")
# A whole-domain entry would block thousands of unrelated businesses, so for free mail only the address.
FREE_MAIL = set(L["freeMail"]) | {"example.net"}
LOCK = threading.Lock()

CSS = "body{font:1.1rem/1.5 system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;color:#222}button{font:inherit;padding:.6rem 1.2rem;cursor:pointer}small{color:#666}"
PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Unsubscribe</title><link rel="stylesheet" href="style.css"></head>
<body><h1>Unsubscribe</h1>%s<p><small>%s</small></p></body></html>"""
BASE = urlsplit(config.DEMO_BASE)
FOOTER = html.escape(f"{config.SENDER_NAME} · {BASE.netloc}")
ASK = '<p>To stop receiving messages, confirm that you want to unsubscribe.</p><form method="post"><button type="submit">Confirm unsubscribe</button></form>'
DONE = "<p>Done. We will not send any more messages to this address.</p>"
NOTFOUND = "<p>This link was not found.</p>"


def log(token, result):
    os.makedirs(os.path.dirname(LOG), mode=0o700, exist_ok=True)
    with open(os.open(LOG, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600), "a") as f:
        f.write(f"{datetime.datetime.now().isoformat(timespec='seconds')}\t{token[:6]}\t{result}\n")


def lookup(token):
    if not TOKEN_RE.match(token) or not os.path.exists(TOKENS): return None
    for line in open(TOKENS, encoding="utf-8"):
        p = line.rstrip("\n").split("\t")
        if len(p) == 3 and p[0] == token: return p[1], p[2]
    return None


def add_csv(email):
    path = f"{REPO}/do-not-contact.csv"
    have = {r[0].strip().lower() for r in csv.reader(open(path, encoding="utf-8")) if r}
    dom = email.split("@")[1].lower()
    want = [email] + ([] if dom in FREE_MAIL else ["@" + dom])
    new = [w for w in want if w.lower() not in have]
    if new:
        buf = io.StringIO()
        today = datetime.date.today().isoformat()
        for w in new: csv.writer(buf, lineterminator="\n").writerow([w, today, NOTE])
        raw = open(path, "rb").read()
        with open(path, "ab") as f:  # append, not rewrite: leave other entries untouched
            f.write((b"" if raw.endswith(b"\n") or not raw else b"\n") + buf.getvalue().encode("utf-8"))
    return len(new)


def set_status(slug):
    path = f"{WIKI}/status.md"
    out, hit = [], False
    for line in open(path, encoding="utf-8").read().split("\n"):
        c = line.split("|")
        if line.startswith("|") and len(c) > 3 and c[1].rstrip().endswith(f"({slug})"):
            hit = True
            if c[2].strip() != "do_not_contact": c[2] = " do_not_contact "
            line = "|".join(c)
        out.append(line)
    open(path + ".tmp", "w", encoding="utf-8").write("\n".join(out))
    os.replace(path + ".tmp", path)
    return hit


def queue_demo(slug):
    os.makedirs(os.path.dirname(QUEUE), mode=0o700, exist_ok=True)
    have = open(QUEUE).read().split() if os.path.exists(QUEUE) else []
    if slug not in have:
        with open(os.open(QUEUE, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600), "a") as f: f.write(slug + "\n")
    try:  # removing the demo is a separate step; without permissions it stays in the queue for Publisher
        subprocess.run([DRAIN], timeout=60, capture_output=True, env={**os.environ, "UNSUBSCRIBE_QUEUE": QUEUE})
    except Exception:
        pass


def opt_out(email, slug):
    with LOCK:
        n = add_csv(email)
        hit = set_status(slug)
        queue_demo(slug)
    return "unsubscribed" if n else "already-unsubscribed", hit


class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass  # the default log contains IP and User-Agent

    def send(self, code, body, ctype="text/html; charset=utf-8"):
        b = body.encode("utf-8")
        self.send_response(code)
        for k, v in (("Content-Type", ctype), ("Content-Length", str(len(b))), ("Cache-Control", "no-store"),
                     ("X-Robots-Tag", "noindex, nofollow"), ("Referrer-Policy", "no-referrer"), ("X-Content-Type-Options", "nosniff"),
                     ("Content-Security-Policy", "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")):
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(b)

    def route(self):
        # with server.domain = https://host/sub the proxy may strip /sub or pass it on
        return self.path.split("?")[0].removeprefix(BASE.path)

    def token(self):
        m = re.match(r"^/unsubscribe/([^/?#]+)$", self.route())
        return m.group(1) if m else None

    def do_GET(self):
        if self.route() == "/unsubscribe/style.css": return self.send(200, CSS, "text/css; charset=utf-8")
        t = self.token()
        if t and lookup(t):
            log(t, "shown"); return self.send(200, PAGE % (ASK, FOOTER))
        log(t or "-", "404"); self.send(404, PAGE % (NOTFOUND, FOOTER))

    def do_POST(self):
        self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 4096))  # the body (One-Click) does not matter
        t = self.token()
        rec = t and lookup(t)
        if not rec:
            log(t or "-", "404"); return self.send(404, PAGE % (NOTFOUND, FOOTER))
        try:
            result, hit = opt_out(*rec)
        except Exception as e:
            log(t, "error " + type(e).__name__); return self.send(500, PAGE % ("<p>Error. Please try again later.</p>", FOOTER))
        log(t, result + ("" if hit else " no-row-in-status.md")); self.send(200, PAGE % (DONE, FOOTER))


if __name__ == "__main__":
    port = int(os.environ.get("UNSUBSCRIBE_PORT", "8089"))
    ThreadingHTTPServer((os.environ.get("UNSUBSCRIBE_BIND", "127.0.0.1"), port), H).serve_forever()
