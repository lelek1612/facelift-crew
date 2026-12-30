"""One configuration file for every tool: config.toml in the repo root (or env FACELIFT_CONFIG). Stdlib only."""
import csv, os, tomllib

REPO = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
PATH = os.environ.get("FACELIFT_CONFIG") or os.path.join(REPO, "config.toml")
try:
    with open(PATH, "rb") as f:
        C = tomllib.load(f)
except FileNotFoundError:
    C = {}
PROFILE_NAMES = ("orchestrator", "scout", "copywriter", "designer", "reviewer", "publisher", "mailer")
BOARD = "facelift-crew"


def get(section, key, default=""):
    v = C.get(section, {}).get(key)
    return default if v in (None, "") else v


def path(value):
    return os.path.normpath(os.path.join(REPO, os.path.expanduser(value)))


DATA = path(get("paths", "data", "data"))
WEBROOT = path(get("paths", "webroot", "data/public"))
STATE = os.path.join(DATA, "state")          # sent log, approvals, unsubscribe tokens: never committed
SENT_LOG = os.path.join(STATE, "sent-log.txt")
MANIFEST = os.path.join(DATA, "manifest.tsv")
DNC = os.path.join(REPO, "do-not-contact.csv")
_domain = get("server", "domain", "example.com").rstrip("/")
DEMO_BASE = _domain if "://" in _domain else "https://" + _domain
SENDER_NAME = get("sender", "name", "First Last")
SENDER_EMAIL = get("sender", "email", "sender@example.com")


def profile(name):
    return get("profiles", "prefix") + name


def hermes_root():
    """Profiles and boards live in the root Hermes home, also when called from inside a profile."""
    h = os.path.realpath(os.path.expanduser(os.environ.get("HERMES_HOME") or "~/.hermes"))
    parent = os.path.dirname(h)
    return os.path.dirname(parent) if os.path.basename(parent) == "profiles" else h


def clean_env():
    """Environment for `hermes` calls: an inherited board/db override would send cards to another board."""
    return {k: v for k, v in os.environ.items() if k not in ("HERMES_KANBAN_DB", "HERMES_KANBAN_BOARD")}


def blocked(address, dnc=None):
    """True when the address or its domain is on the do-not-contact list (entries: address, domain or @domain)."""
    a = address.strip().lower()
    want = {a, a.rsplit("@", 1)[-1]}
    with open(dnc or DNC, encoding="utf-8") as f:
        return any(row and row[0].strip().lower().lstrip("@") in want for row in csv.reader(f))
