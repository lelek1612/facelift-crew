#!/usr/bin/env python3
"""tools/seo-check: checks 7-19 from wiki-local-web/seo-checklist.md (+ a few related ones) without a model.
Usage: seo-check <dir> [--staging <dir>] [--url https://...]
Exit code: 0 = no FAIL, 1 = FAILs present, 2 = usage error."""
import json, os, re, struct, subprocess, sys
from html.parser import HTMLParser
from urllib.parse import urlsplit, unquote

sys.path.insert(0, os.path.join(os.path.dirname(os.path.realpath(__file__)), "..", "lib"))
from site_locale import L

APEX = "https://example.com/"
HOST = "example.com"
CURL = os.environ.get("SEO_CHECK_CURL", "curl")  # replaceable in tests
ISO = re.compile(r"^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$")
VOID_SKIP = {"script", "style"}


class Page(HTMLParser):
    def __init__(self, name):
        super().__init__(convert_charrefs=True)
        self.name, self.lang, self.title, self.metas, self.links = name, None, None, [], []
        self.heads, self.imgs, self.anchors, self.ids, self.scripts = [], [], [], set(), []
        self._in = None
        self._buf = ""
        self._ln = 0

    def handle_starttag(self, tag, attrs):
        a = dict((k, v if v is not None else "") for k, v in attrs)
        ln = self.getpos()[0]
        if "id" in a: self.ids.add(a["id"])
        if tag == "html": self.lang = a.get("lang")
        elif tag == "meta": self.metas.append((a, ln))
        elif tag == "link": self.links.append((a, ln))
        elif tag == "img": self.imgs.append((a, ln))
        elif tag == "a" and "href" in a: self.anchors.append((a["href"], ln))
        elif tag in ("h1", "h2", "h3", "h4", "h5", "h6"): self.heads.append((int(tag[1]), ln))
        if tag in ("title", "script"):
            self._in, self._buf, self._ln, self._attrs = tag, "", ln, a

    def handle_data(self, d):
        if self._in: self._buf += d

    def handle_endtag(self, tag):
        if tag == self._in:
            if tag == "title" and self.title is None: self.title = self._buf.strip()
            if tag == "script": self.scripts.append((self._attrs, self._buf, self._ln))
            self._in = None

    def meta(self, key):
        for a, ln in self.metas:
            if a.get("name") == key or a.get("property") == key:
                return a.get("content", ""), ln
        return None, 0


def load_pages(root):
    pages = []
    for d, _, fs in os.walk(root):
        for f in sorted(fs):
            if f.endswith(".html") and f != "404.html":
                p = Page(os.path.relpath(os.path.join(d, f), root))
                with open(os.path.join(d, f), encoding="utf-8") as fh:
                    p.feed(fh.read()); p.close()
                pages.append(p)
    return sorted(pages, key=lambda p: p.name)


def image_size(path):
    """(format, w, h) for PNG/JPEG, otherwise None."""
    with open(path, "rb") as f:
        b = f.read()
    if b[:8] == b"\x89PNG\r\n\x1a\n":
        return ("png",) + struct.unpack(">II", b[16:24])
    if b[:2] == b"\xff\xd8":
        i = 2
        while i + 9 < len(b):
            if b[i] != 0xFF: i += 1; continue
            m = b[i + 1]
            if m in range(0xC0, 0xD0) and m not in (0xC4, 0xC8, 0xCC):
                h, w = struct.unpack(">HH", b[i + 5:i + 9]); return ("jpeg", w, h)
            i += 2 + struct.unpack(">H", b[i + 2:i + 4])[0]
    return None


def local_path(root, page, url):
    """URL/path -> file in the site directory, or None if external."""
    u = urlsplit(url)
    if u.scheme or u.netloc:
        if (u.scheme, u.netloc) != ("https", HOST): return None
        rel = u.path.lstrip("/")
    elif url.startswith("/"): rel = u.path.lstrip("/")
    else: rel = os.path.join(os.path.dirname(page.name), u.path)
    p = os.path.normpath(os.path.join(root, unquote(rel)))
    if os.path.isdir(p): p = os.path.join(p, "index.html")
    return p


R = []  # (id, name, status, details)


def add(pid, name, items, info=False):
    """items = list of error messages; empty = PASS."""
    R.append((pid, name, ("INFO" if info else "FAIL") if items else "PASS", items))


def info(pid, name, msgs):
    R.append((pid, name, "INFO", msgs))


def per_page(pages, fn):
    out = []
    for p in pages:
        out += [f"{p.name}:{ln} {m}" if ln else f"{p.name} {m}" for ln, m in fn(p)]
    return out


def check_head(pages, root):
    seen = {}
    def title(p):
        t = p.title
        if not t: return [(0, "missing <title>")]
        errs = [(0, f"title {len(t)} characters (max 60)")] if len(t) > 60 else []
        if t in seen: errs.append((0, f"title same as in {seen[t]}"))
        seen.setdefault(t, p.name)
        return errs
    add("7", "title ≤60 and unique", per_page(pages, title))

    def desc(p):
        c, ln = p.meta("description")
        if c is None: return [(0, "missing meta description")]
        return [(ln, f"description {len(c)} characters (120-155)")] if not 120 <= len(c.strip()) <= 155 else []
    add("8", "meta description 120-155", per_page(pages, desc))

    def h1(p):
        n = sum(1 for l, _ in p.heads if l == 1)
        return [(0, f"h1: {n} (should be 1)")] if n != 1 else []
    add("2a", "exactly one h1", per_page(pages, h1))

    def hier(p):
        prev, errs = 0, []
        for l, ln in p.heads:
            if l > prev + 1: errs.append((ln, f"h{l} after h{prev}" if prev else f"h{l} without a preceding h1"))
            prev = l
        return errs
    add("2b", "heading hierarchy without gaps", per_page(pages, hier))

    def canon(p):
        hs = [(a["href"], ln) for a, ln in p.links if a.get("rel") == "canonical"]
        if not hs: return [(0, "missing canonical")]
        h, ln = hs[0]
        u = urlsplit(h)
        if p.name == "index.html": ok = h == APEX
        else: ok = (u.scheme, u.netloc) == ("https", HOST) and not u.query and not u.fragment
        return [] if ok else [(ln, f"canonical “{h}” (apex https://example.com/, no parameters)")]
    add("9", "canonical = apex", per_page(pages, canon))

    def tech(p):
        e = [] if p.lang == L["htmlLang"] else [(0, f"lang={p.lang!r} (should be {L['htmlLang']})")]
        if p.meta("viewport")[0] is None: e.append((0, "missing meta viewport"))
        if not any("charset" in a for a, _ in p.metas): e.append((0, "missing meta charset"))
        return e
    add("10", f"lang={L['htmlLang']}, viewport, charset", per_page(pages, tech))
    miss = [p.name for p in pages if p.meta("theme-color")[0] is None]
    if miss: info("10b", "theme-color", [f"{n} without theme-color" for n in miss])

    def og(p):
        e = []
        for k in ("type", "url", "site_name", "locale", "title", "description", "image"):
            if not p.meta("og:" + k)[0]: e.append((0, f"missing og:{k}"))
        if not p.meta("twitter:card")[0]: e.append((0, "missing twitter:card"))
        img, ln = p.meta("og:image")
        if img:
            path = local_path(root, p, img)
            if path is None or not os.path.isfile(path): e.append((ln, f"og:image “{img}”: file does not exist"))
            elif not (s := image_size(path)): e.append((ln, f"og:image “{img}”: not PNG/JPG"))
            elif s[1:] != (1200, 630): e.append((ln, f"og:image {s[1]}x{s[2]} (should be 1200x630)"))
        return e
    add("11", "og:* + twitter:card, og:image 1200x630", per_page(pages, og))

    def icons(p):
        e = []
        for label, test in (("favicon", lambda r: "icon" in r.split() and "apple-touch-icon" not in r.split()),
                            ("apple-touch-icon", lambda r: "apple-touch-icon" in r.split())):
            hs = [a["href"] for a, _ in p.links if test(a.get("rel", ""))]
            if not hs: e.append((0, f"missing {label} link"))
            for h in hs:
                f = local_path(root, p, h)
                if f is None or not os.path.isfile(f): e.append((0, f"{label} “{h}”: file does not exist"))
        return e
    add("12", "favicon and apple-touch-icon exist", per_page(pages, icons))


def walk_types(o, out, agg):
    if isinstance(o, list):
        for x in o: walk_types(x, out, agg)
    elif isinstance(o, dict):
        t = o.get("@type")
        out.update([t] if isinstance(t, str) else t or [])
        if "aggregateRating" in o: agg.append(1)
        for v in o.values(): walk_types(v, out, agg)


def check_jsonld(pages):
    types, bad, agg = set(), [], []
    for p in pages:
        for a, body, ln in p.scripts:
            if a.get("type") != "application/ld+json": continue
            try: walk_types(json.loads(body), types, agg)
            except (ValueError, TypeError) as ex: bad.append(f"{p.name}:{ln} JSON-LD does not parse ({ex})")
            if "aggregateRating" in body and not agg: agg.append(1)
    add("14", "JSON-LD parses (json.loads)", bad)
    e = [f"missing type {t}" for t in ("WebSite", "Organization") if t not in types]
    if agg: e.append("aggregateRating present (forbidden)")
    add("13", "JSON-LD: WebSite, Organization, no aggregateRating", e)


def check_staging(staging, explicit, canonicals):
    def missing(pid, name, fname):
        if explicit: add(pid, name, [f"{fname} missing in {staging}"])
        else: info(pid, name, [f"skipped: no {fname} (pass --staging)"])
    def need(fname, pid, name, fn):
        path = os.path.join(staging, fname)
        if not os.path.isfile(path):
            missing(pid, name, fname)
            return
        with open(path, encoding="utf-8") as f: add(pid, name, fn(f.read()))
    def robots(s):
        urls = re.findall(r"^\s*Sitemap:\s*(\S+)", s, re.I | re.M)
        if not urls: return ["no Sitemap: line"]
        return [f"Sitemap “{u}” is not a full https URL" for u in urls if not re.match(r"https://[^/\s]+/\S+", u)]
    def sitemap(s):
        locs = re.findall(r"<loc>\s*([^<]*?)\s*</loc>", s)
        if not locs: return ["no <loc>"]
        e = [f"loc “{l}” ≠ canonical ({', '.join(sorted(canonicals)) or 'none'})" for l in locs if l not in canonicals]
        mods = re.findall(r"<lastmod>\s*([^<]*?)\s*</lastmod>", s)
        if len(mods) < len(locs): e.append("url without lastmod")
        return e + [f"lastmod “{m}” is not ISO" for m in mods if not ISO.match(m)]
    need("robots.txt", "15", "robots.txt with a full Sitemap:", robots)
    need("sitemap.xml", "16", "sitemap.xml: loc = canonical, lastmod ISO", sitemap)
    p404 = os.path.join(staging, "404.html")
    if not os.path.isfile(p404):
        missing("17", "404.html", "404.html")
    else:
        with open(p404, encoding="utf-8") as f: s = f.read()
        e = [] if re.search(r'href=["\'](/|index\.html|https://example\.com/?)["\']', s) else ["404.html has no link to the home page"]
        add("17", "404.html exists and links to the home page", e)
        if re.search(r"noindex", s, re.I): info("17b", "404.html contains noindex", ["normal for a 404; check that pages in the sitemap do not have it"])


def check_external(pages, root):
    def ext(p):
        e = []
        for a, _, ln in p.scripts:
            if re.match(r"(https?:)?//", a.get("src", "")): e.append((ln, f"external script {a['src']}"))
        for a, ln in p.links:
            if a.get("rel") in ("stylesheet", "preload", "preconnect", "dns-prefetch", "prefetch") and re.match(r"(https?:)?//", a.get("href", "")):
                e.append((ln, f"external resource {a['href']}"))
            elif a.get("rel") == "stylesheet" and (f := local_path(root, p, a.get("href", ""))) and os.path.isfile(f):
                css = open(f, encoding="utf-8", errors="replace").read()
                if re.search(r"@import|url\(\s*['\"]?(https?:)?//", css): e.append((0, f"{a['href']}: external @import/url()"))
        return e
    add("23", "no external scripts or fonts", per_page(pages, ext))

    def imgs(p):
        return [(ln, f"<img src=\"{a.get('src', '')}\" without {k}") for a, ln in p.imgs for k in ("alt", "width", "height") if k not in a]
    add("22", "images have alt/width/height", per_page(pages, imgs))

    byname = {p.name: p for p in pages}
    def links(p):
        e = []
        for h, ln in p.anchors:
            u = urlsplit(h)
            if u.scheme or u.netloc or h.startswith("//") or h == "": continue
            path = os.path.normpath(os.path.join(root, p.name)) if not u.path else local_path(root, p, h)
            if not os.path.isfile(path): e.append((ln, f"dead link {h}")); continue
            if u.fragment and u.fragment != "top":
                t = byname.get(os.path.relpath(path, root))
                if t is None or u.fragment not in t.ids: e.append((ln, f"dead anchor {h}"))
        return e
    add("5", "no dead internal links", per_page(pages, links))


def curl(args):
    p = subprocess.run([CURL, "-s", "--max-time", "15", *args], capture_output=True, text=True)
    return p.stdout


def check_url(url):
    host = urlsplit(url).netloc
    if not host:
        return info("18", "redirects", ["invalid --url"])
    def hop(u):
        o = curl(["-o", "/dev/null", "-w", "%{http_code} %{redirect_url}", u]).split(" ", 1) + [""]
        return o[0], o[1].strip()
    e = []
    for src in (f"http://{HOST}/", f"http://www.{HOST}/", f"https://www.{HOST}/"):
        code, to = hop(src)
        if code != "301" or to != APEX: e.append(f"{src} -> {code} {to or '-'} (expected 301 {APEX}, no chain)")
    add("18", "http→https and www→apex 301 without chains", e)
    h = curl(["-I", "-H", "Accept-Encoding: gzip", url]).lower()
    e = []
    if not re.search(r"^content-encoding:\s*(gzip|br)", h, re.M): e.append("no gzip/brotli")
    if "x-content-type-options: nosniff" not in h: e.append("missing X-Content-Type-Options: nosniff")
    if not re.search(r"^cache-control:", h, re.M): e.append("missing Cache-Control")
    add("19", "headers: compression, nosniff, cache", e)
    if "x-robots-tag" in h: info("19b", "X-Robots-Tag present", ["intentional until publication (check 20)"])


def main(argv):
    root = staging = url = None
    it = iter(argv)
    for a in it:
        if a == "--staging": staging = next(it, None)
        elif a == "--url": url = next(it, None)
        elif a.startswith("-") or root: return usage()
        else: root = a
    if not root or not os.path.isdir(root) or (staging and not os.path.isdir(staging)) or (url is not None and not url.startswith("https://")):
        return usage()
    pages = load_pages(root)
    if not pages: print("seo-check: no .html files in " + root, file=sys.stderr); return 2
    check_head(pages, root)
    check_jsonld(pages)
    canon = {a["href"] for p in pages for a, _ in p.links if a.get("rel") == "canonical"}
    check_staging(staging or root, bool(staging), canon)
    check_external(pages, root)
    if url: check_url(url)
    else:
        for pid, n in (("18", "redirects"), ("19", "server headers")): info(pid, n, ["skipped: no --url"])
    key = lambda r: (int(re.match(r"\d+", r[0]).group()), r[0])
    cnt = {"PASS": 0, "FAIL": 0, "INFO": 0}
    for pid, name, st, items in sorted(R, key=key):
        cnt[st] += 1
        print(f"[{st}] {pid}. {name}")
        for m in items[:5]: print(f"  - {m}")
        if len(items) > 5: print(f"  - … and {len(items) - 5} more")
    print(f"RESULT: {'FAIL' if cnt['FAIL'] else 'PASS'} (PASS {cnt['PASS']}, FAIL {cnt['FAIL']}, INFO {cnt['INFO']}; pages: {len(pages)})")
    return 1 if cnt["FAIL"] else 0


def usage():
    print("usage: seo-check <dir> [--staging <dir>] [--url https://...]", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
