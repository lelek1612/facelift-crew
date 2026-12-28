"""Shared data for feedback and followup (no model, read-only). Paths come from env so the test can substitute its own."""
import csv, datetime, glob, ipaddress, json, os, re, subprocess

E = os.environ.get
HOME = os.path.expanduser("~")
WIKI = E("FB_WIKI", os.path.expanduser("~/wiki-local-web"))
# mail goes out from both mailboxes; FB_SENTLOG = ":"-separated list of paths
SENT = E("FB_SENTLOG", ":".join(f"{HOME}/.hermes/profiles/mailer/mail/mailboxes/{a}/state/sent-log.txt" for a in ("legacy", "outreach"))).split(":")
ACCOUNTS = ("legacy", "outreach")
OWN = {"legacy@example.org", "sender@example.com"}  # own addresses, including the contact form
MANIFEST = E("FB_MANIFEST", os.path.expanduser("~/local-web-deploy/manifest.tsv"))
DNC = E("FB_DNC", os.path.join(os.path.dirname(os.path.dirname(os.path.realpath(__file__))), "do-not-contact.csv"))
HCONF = E("FB_HIMALAYA_CONFIG", f"{HOME}/.hermes/profiles/mailer/mail/himalaya-config.toml")
VISITS = E("FB_VISITS", os.path.expanduser("~/local-web-deploy/logs/demo-visits.log"))
VPS_IP = E("FB_VPS_IP", "192.0.2.0")  # our server: curl after publishing, agent tests
TELEGRAM_NET = ipaddress.ip_network("149.154.160.0/20")  # link preview bots; the log has IPs truncated to /24, so we check that the whole /24 is within the range
OWNER_IP = E("FB_OWNER_IP", "198.18.0.0")  # the owner's address; traffic from this /24 may also come from a business
FREEMAIL = {"gmail.com", "wp.pl", "o2.pl", "vp.pl", "op.pl", "interia.pl", "onet.pl", "onet.eu", "poczta.fm", "outlook.com"}
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]


def today():
    return datetime.date.fromisoformat(E("FB_TODAY")) if E("FB_TODAY") else datetime.date.today()


def long_date(d):
    return f"{d.day} {MONTHS[d.month-1]} {d.year}"


def _tsv(path):
    if not os.path.exists(path):
        return []
    return [l.split("\t") for l in open(path, encoding="utf-8").read().splitlines()[1:] if l.strip()]


def company_files():
    """slug -> content of the business facts file (without -copy/-mail/-photos, without skeleton files)."""
    out = {}
    for f in sorted(glob.glob(f"{WIKI}/businesses/*.md")):
        s = os.path.basename(f)[:-3]
        if s.startswith("_") or re.search(r"-(copy|mail|photos)$", s) or s in ("pending", "no-website"):
            continue
        out[s] = open(f, encoding="utf-8").read()
    return out


def load_firms():
    """Returns (firms, test): firms[slug] = {'mails': [{ts,to,deliv}]}; test = mails with no business in the wiki."""
    deliv = {(r[0], r[1]): r for r in _tsv(f"{WIKI}/businesses/delivery.tsv") if len(r) >= 4}
    facts = company_files()
    firms, test = {}, []
    for l in sorted(l for p in SENT for l in open(p, encoding="utf-8").read().splitlines()):
        m = re.match(r"(\S+ \S+) to=(\S+)", l)
        if not m:
            continue
        ts, to = m.groups()
        row = deliv.get((ts, to))
        slug = row[2] if row and row[2] not in ("?", "") else next((s for s, t in facts.items() if to.lower() in t.lower()), None)
        st = {"sent": "delivered", "bounced": "bounced"}.get(row[3] if row else None, "unknown")
        mail = {"ts": ts, "to": to, "deliv": st}
        if slug: firms.setdefault(slug, {"mails": []})["mails"].append(mail)
        else: test.append(mail)
    return firms, test


def manifest(slug):
    """Latest published demo entry of the business: (token, expires:date) or None. Tries <slug> and <slug>-v1."""
    rows = [r for r in _tsv(MANIFEST) if len(r) >= 5 and r[0] in (slug, slug + "-v1") and r[4] == "published"]
    return (rows[-1][1], datetime.date.fromisoformat(rows[-1][3])) if rows else None


def _in_telegram(ip):
    try:
        return ipaddress.ip_network(ip + "/24").subnet_of(TELEGRAM_NET)
    except ValueError:
        return False


def visits():
    """Demo visit log (ISO UTC time, token, code, truncated IP): (token -> [times of 200], excluded 200 entries by {vps, telegram, owner}, src -> count, token -> {src}) or None when the log is missing/empty."""
    if not os.path.exists(VISITS):
        return None
    rows = [l.split() for l in open(VISITS, encoding="utf-8").read().splitlines() if l.strip()]
    if not rows:
        return None
    by, skipped, srcs, tok_src = {}, {"vps": 0, "telegram": 0, "owner": 0}, {}, {}
    for r in rows:
        if len(r) not in (4, 5, 6) or r[2] != "200":
            continue
        kind = "owner" if r[4:5] == ["owner"] else "vps" if r[3] in (VPS_IP, "127.0.0.0") else "owner" if r[3] == OWNER_IP else "telegram" if _in_telegram(r[3]) else None
        if kind:
            skipped[kind] += 1
        else:
            by.setdefault(r[1], []).append(r[0])
            s = r[5] if len(r) == 6 else "-"  # src: 6th field; old lines without src -> "-"
            srcs[s] = srcs.get(s, 0) + 1
            tok_src.setdefault(r[1], set()).add(s)
    return {t: sorted(v) for t, v in by.items()}, skipped, srcs, tok_src


def dnc(to):
    if not os.path.exists(DNC):
        return False
    keys = {to.lower(), to.lower().split("@")[1]}
    return any(r and r[0].strip().lower() in keys for r in csv.reader(open(DNC, encoding="utf-8")))


NOISE = re.compile(r"mailer-daemon|postmaster|no-?reply|dmarc|abuse|spam")  # DSN, reports, spam
# "nie dostarczono" and "raport" are Polish bounce/report subjects sent by external mail servers: data, keep.
NOISE_SUBJ = re.compile(r"undeliver|delivery status|delivery failure|returned mail|nie dostarczono|raport|report domain|\[spam\]|^\W*test\b", re.I)


def inbox_senders():
    """Sender addresses in the INBOX of both mailboxes (himalaya envelope list: IMAP FETCH without BODY, does not change flags). Exception = no data."""
    out = []
    for acc in ACCOUNTS:
        if E("FB_INBOX_JSON"):
            data = json.load(open(E("FB_INBOX_JSON")))
        else:
            # shortcut: 1000 envelopes per mailbox (the default 25 lost older replies), add pagination if traffic grows
            r = subprocess.run(["himalaya", "-a", acc, "envelope", "list", "--json", "-s", "1000"], capture_output=True, text=True,
                               env={**os.environ, "HIMALAYA_CONFIG": HCONF}, timeout=60)
            if r.returncode != 0: raise RuntimeError(f"{acc}: " + (r.stderr.strip()[-200:] or "himalaya exit %d" % r.returncode))
            data = json.loads(r.stdout)
        for e in data.get("envelopes", []) if isinstance(data, dict) else data:
            f = e.get("from")  # himalaya 2.1: list of {name,email}; older/fakes: dict {addr}
            f = f[0] if isinstance(f, list) and f else f
            a = ((f.get("email") or f.get("addr") or "") if isinstance(f, dict) else "").lower()
            if a and a not in OWN and not NOISE.search(a) and not NOISE_SUBJ.search(e.get("subject") or ""):
                out.append(a)
        if E("FB_INBOX_JSON"): break  # the fake is a single file, don't read it twice
    return out


def replied(mails, senders):
    """A reply = the sender has an address we wrote to, or (except free mail) its domain."""
    to = {m["to"].lower() for m in mails}
    dom = {a.split("@")[1] for a in to} - FREEMAIL
    return [s for s in senders if s in to or (s and s.split("@")[-1] in dom and not re.search(r"mailer-daemon|postmaster|no-?reply", s))]


def variant(slug):
    """A/B variant from businesses/<slug>-draft.env (VARIANT="a"|"b") or None (draft from before the test, v4)."""
    try:
        m = re.search(r'^VARIANT="([ab])"', open(f"{WIKI}/businesses/{slug}-draft.env", encoding="utf-8").read(), re.M)
    except OSError:
        return None
    return m and m.group(1)


def cert_offer(slug):
    """True when the v3 mail has the https fix offer paragraph (CERT_OFFER=1 in businesses/<slug>-draft.env)."""
    try:
        return bool(re.search(r"^CERT_OFFER=1", open(f"{WIKI}/businesses/{slug}-draft.env", encoding="utf-8").read(), re.M))
    except OSError:
        return False
