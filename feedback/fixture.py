"""Atrapy danych dla testów feedback i followup: tymczasowa wiki, sent-log, manifest, skrzynka (plik JSON zamiast himalaya)."""
import json, os, subprocess, tempfile

HERE = os.path.dirname(os.path.realpath(__file__))


def make(inbox=()):
    d = tempfile.mkdtemp()
    w = f"{d}/wiki"; os.makedirs(f"{w}/firmy")
    subprocess.run(["git", "-C", w, "init", "-q"], check=True)
    w_ = lambda p, t: open(f"{d}/{p}", "w", encoding="utf-8").write(t)
    w_("wiki/status.md", "| Firma | Status | Strona | Demo | Ostatni kontakt |\n|---|---|---|---|---|\n"
       "| Alfa (alfa) | demo wystawione; mail nie wysłany | http://a.example/ | - | - |\n"
       "| Beta (beta) | zamknięta (właściciel) | http://b.example/ | - | - |\n")
    w_("wiki/mail.md", "# Mail\n\n## Follow-up\nStatus: zatwierdzony\n\n## Dalej\n")
    for s, a in (("alfa", "biuro@alfa.example"), ("beta", "x@wp.pl")):
        w_(f"wiki/firmy/{s}.md", f"- Mail firmowy: {a}\n")
        w_(f"wiki/firmy/{s}-mail.txt", f"Adres znalazłem na publicznej stronie firmy Alfa Sp. (a.example/). Dalej\n")
    w_("wiki/firmy/dostarczenie.tsv", "wyslano\tadres\tslug\tstatus\tszczegoly\tsprawdzono\n"
       "2026-11-01 10:00:00\tbiuro@alfa.example\talfa\tsent\t250\t-\n2026-11-01 10:05:00\tx@wp.pl\tbeta\tbounced\t550\t-\n")
    w_("sent.txt", "2026-11-01 10:00:00 to=biuro@alfa.example approved=t_1\n2026-11-01 10:05:00 to=x@wp.pl approved=t_2\n2026-11-01 10:06:00 to=test@gmail.com approved=t_3\n")
    w_("manifest.tsv", "slug\ttoken\tissued\texpires\tstatus\nalfa\ttok123\t2026-11-01\t2026-11-22\tpublished\nbeta\ttokb\t2026-11-01\t2026-11-22\tpublished\n")
    w_("dnc.csv", "email,data,uwagi\n")
    w_("inbox.json", json.dumps({"envelopes": [{"id": 1, "from": {"addr": a}} for a in inbox]}))
    w_("send.sh", "#!/bin/sh\necho \"$@\" > \"$(dirname \"$0\")/send.args\"\n")
    os.chmod(f"{d}/send.sh", 0o755)
    subprocess.run(["git", "-C", w, "add", "-A"], check=True)
    subprocess.run(["git", "-C", w, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"], check=True)
    env = {**os.environ, "FB_WIKI": w, "FB_SENTLOG": f"{d}/sent.txt", "FB_MANIFEST": f"{d}/manifest.tsv", "FB_DNC": f"{d}/dnc.csv",
           "FB_INBOX_JSON": f"{d}/inbox.json", "FB_SEND": f"{d}/send.sh", "FB_TODAY": "2026-11-09",
           "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
    return d, w, env


def run(tool, env, *args):
    r = subprocess.run([f"{HERE}/../{tool}/{tool}", *args], env=env, capture_output=True, text=True)
    return r.returncode, r.stdout + r.stderr
