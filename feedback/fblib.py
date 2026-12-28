"""Wspólne dane dla feedback i followup (bez modelu, tylko odczyt). Ścieżki z env, żeby test mógł podstawić własne."""
import csv, datetime, glob, ipaddress, json, os, re, subprocess

E = os.environ.get
HOME = os.path.expanduser("~")
WIKI = E("FB_WIKI", os.path.expanduser("~/wiki-local-web"))
# wysyłki idą z obu skrzynek; FB_SENTLOG = lista ścieżek rozdzielona ":"
SENT = E("FB_SENTLOG", ":".join(f"{HOME}/.hermes/profiles/mailer/mail/mailboxes/{a}/state/sent-log.txt" for a in ("legacy", "outreach"))).split(":")
ACCOUNTS = ("legacy", "outreach")
OWN = {"legacy@example.org", "sender@example.com"}  # własne adresy, w tym formularz kontaktowy
MANIFEST = E("FB_MANIFEST", os.path.expanduser("~/local-web-deploy/manifest.tsv"))
DNC = E("FB_DNC", os.path.join(os.path.dirname(os.path.dirname(os.path.realpath(__file__))), "do-not-contact.csv"))
HCONF = E("FB_HIMALAYA_CONFIG", f"{HOME}/.hermes/profiles/mailer/mail/himalaya-config.toml")
VISITS = E("FB_VISITS", os.path.expanduser("~/local-web-deploy/logs/demo-visits.log"))
VPS_IP = E("FB_VPS_IP", "192.0.2.0")  # nasz serwer: curl po publikacji, testy agentów
TELEGRAM_NET = ipaddress.ip_network("149.154.160.0/20")  # boty podglądu linków; log ma IP skrócone do /24, więc sprawdzamy, czy cały /24 mieści się w zakresie
OWNER_IP = E("FB_OWNER_IP", "198.18.0.0")  # adres właściciela; ruch z tego /24 może też być firmowy
FREEMAIL = {"gmail.com", "wp.pl", "o2.pl", "vp.pl", "op.pl", "interia.pl", "onet.pl", "onet.eu", "poczta.fm", "outlook.com"}
MONTHS = ["stycznia", "lutego", "marca", "kwietnia", "maja", "czerwca", "lipca", "sierpnia", "września", "października", "listopada", "grudnia"]


def today():
    return datetime.date.fromisoformat(E("FB_TODAY")) if E("FB_TODAY") else datetime.date.today()


def pl_date(d):
    return f"{d.day} {MONTHS[d.month-1]} {d.year}"


def _tsv(path):
    if not os.path.exists(path):
        return []
    return [l.split("\t") for l in open(path, encoding="utf-8").read().splitlines()[1:] if l.strip()]


def company_files():
    """slug -> treść pliku faktów firmy (bez -teksty/-mail/-zdjecia, bez plików szkieletu)."""
    out = {}
    for f in sorted(glob.glob(f"{WIKI}/firmy/*.md")):
        s = os.path.basename(f)[:-3]
        if s.startswith("_") or re.search(r"-(teksty|mail|zdjecia)$", s) or s in ("pending", "bez-strony"):
            continue
        out[s] = open(f, encoding="utf-8").read()
    return out


def load_firms():
    """Zwraca (firmy, testowe): firmy[slug] = {'mails': [{ts,to,deliv}]}; testowe = maile bez firmy w wiki."""
    deliv = {(r[0], r[1]): r for r in _tsv(f"{WIKI}/firmy/dostarczenie.tsv") if len(r) >= 4}
    facts = company_files()
    firms, test = {}, []
    for l in sorted(l for p in SENT for l in open(p, encoding="utf-8").read().splitlines()):
        m = re.match(r"(\S+ \S+) to=(\S+)", l)
        if not m:
            continue
        ts, to = m.groups()
        row = deliv.get((ts, to))
        slug = row[2] if row and row[2] not in ("?", "") else next((s for s, t in facts.items() if to.lower() in t.lower()), None)
        st = {"sent": "dostarczony", "bounced": "odbity"}.get(row[3] if row else None, "nieznane")
        mail = {"ts": ts, "to": to, "deliv": st}
        if slug: firms.setdefault(slug, {"mails": []})["mails"].append(mail)
        else: test.append(mail)
    return firms, test


def manifest(slug):
    """Ostatni opublikowany wpis dema firmy: (token, wygasa:date) albo None. Próbuje <slug> i <slug>-v1."""
    rows = [r for r in _tsv(MANIFEST) if len(r) >= 5 and r[0] in (slug, slug + "-v1") and r[4] == "published"]
    return (rows[-1][1], datetime.date.fromisoformat(rows[-1][3])) if rows else None


def _in_telegram(ip):
    try:
        return ipaddress.ip_network(ip + "/24").subnet_of(TELEGRAM_NET)
    except ValueError:
        return False


def visits():
    """Log odwiedzin dem (czas ISO UTC, token, kod, IP skrócone): (token -> [czasy 200], wykluczone wpisy 200 wg {vps, telegram, owner}, src -> liczba, token -> {src}) albo None, gdy log nie istnieje/pusty."""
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
            s = r[5] if len(r) == 6 else "-"  # src: 6. pole; stare linie bez src -> "-"
            srcs[s] = srcs.get(s, 0) + 1
            tok_src.setdefault(r[1], set()).add(s)
    return {t: sorted(v) for t, v in by.items()}, skipped, srcs, tok_src


def dnc(to):
    if not os.path.exists(DNC):
        return False
    keys = {to.lower(), to.lower().split("@")[1]}
    return any(r and r[0].strip().lower() in keys for r in csv.reader(open(DNC, encoding="utf-8")))


NOISE = re.compile(r"mailer-daemon|postmaster|no-?reply|dmarc|abuse|spam")  # DSN, raporty, spam
NOISE_SUBJ = re.compile(r"undeliver|delivery status|delivery failure|returned mail|nie dostarczono|raport|report domain|\[spam\]|^\W*test\b", re.I)


def inbox_senders():
    """Adresy nadawców w INBOX obu skrzynek (himalaya envelope list: IMAP FETCH bez BODY, flag nie zmienia). Wyjątek = brak danych."""
    out = []
    for acc in ACCOUNTS:
        if E("FB_INBOX_JSON"):
            data = json.load(open(E("FB_INBOX_JSON")))
        else:
            # shortcut: 1000 kopert na skrzynkę (domyślne 25 gubiło starsze odpowiedzi), przy większym ruchu dodać paginację
            r = subprocess.run(["himalaya", "-a", acc, "envelope", "list", "--json", "-s", "1000"], capture_output=True, text=True,
                               env={**os.environ, "HIMALAYA_CONFIG": HCONF}, timeout=60)
            if r.returncode != 0: raise RuntimeError(f"{acc}: " + (r.stderr.strip()[-200:] or "himalaya exit %d" % r.returncode))
            data = json.loads(r.stdout)
        for e in data.get("envelopes", []) if isinstance(data, dict) else data:
            f = e.get("from")  # himalaya 2.1: lista {name,email}; starsze/atrapy: słownik {addr}
            f = f[0] if isinstance(f, list) and f else f
            a = ((f.get("email") or f.get("addr") or "") if isinstance(f, dict) else "").lower()
            if a and a not in OWN and not NOISE.search(a) and not NOISE_SUBJ.search(e.get("subject") or ""):
                out.append(a)
        if E("FB_INBOX_JSON"): break  # atrapa to jeden plik, nie czytamy go dwa razy
    return out


def replied(mails, senders):
    """Odpowiedź = nadawca ma adres, na który pisaliśmy, albo (poza pocztą ogólną) jego domenę."""
    to = {m["to"].lower() for m in mails}
    dom = {a.split("@")[1] for a in to} - FREEMAIL
    return [s for s in senders if s in to or (s and s.split("@")[-1] in dom and not re.search(r"mailer-daemon|postmaster|no-?reply", s))]


def variant(slug):
    """Wariant A/B z firmy/<slug>-draft.env (WARIANT="a"|"b") albo None (draft sprzed testu, v4)."""
    try:
        m = re.search(r'^WARIANT="([ab])"', open(f"{WIKI}/firmy/{slug}-draft.env", encoding="utf-8").read(), re.M)
    except OSError:
        return None
    return m and m.group(1)


def cert_oferta(slug):
    """True, gdy mail v3 ma akapit z ofertą naprawy https (CERT_OFERTA=1 w firmy/<slug>-draft.env)."""
    try:
        return bool(re.search(r"^CERT_OFERTA=1", open(f"{WIKI}/firmy/{slug}-draft.env", encoding="utf-8").read(), re.M))
    except OSError:
        return False
