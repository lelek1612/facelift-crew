// Code executed IN THE PAGE (page.evaluate). The function must be self-contained:
// Playwright serialises its source, so it must not use anything outside its own body.
export function probe(opts) {
  const out = {};
  const de = document.documentElement;
  const vw = de.clientWidth;

  const desc = (el) => {
    const cls = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.');
    const txt = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28);
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (cls ? '.' + cls : '') + (txt ? ' "' + txt + '"' : '');
  };
  const visible = (el) => {
    try { return el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: false }); } catch (e) { return true; }
  };

  // 1) horizontal scroll and elements protruding beyond the viewport
  out.scroll = { scrollWidth: de.scrollWidth, clientWidth: vw, innerWidth: innerWidth, bodyScrollWidth: document.body ? document.body.scrollWidth : 0 };
  // Clipping by html/body (overflow-x:hidden) does NOT excuse protrusion: it is a hidden layout bug.
  const clippedByAncestor = (el) => {
    for (let p = el.parentElement; p && p !== document.body && p !== de; p = p.parentElement) {
      if (getComputedStyle(p).overflowX !== 'visible') return true;
    }
    return false;
  };
  const protruding = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) continue;
    const sticksOut = r.right > vw + 1 || (r.left < -1 && r.right > 1);
    if (sticksOut && !clippedByAncestor(el)) {
      protruding.push({ el: desc(el), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) });
    }
  }
  out.protruding = protruding.slice(0, 10);
  out.protrudingTotal = protruding.length;

  // 2) touch targets
  if (opts.targets) {
    const sel = 'a[href], button, input:not([type=hidden]), select, textarea, [role=button]';
    const all = [];
    for (const el of document.querySelectorAll(sel)) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue; // sr-only
      all.push({ el: desc(el), w: +r.width.toFixed(1), h: +r.height.toFixed(1) });
    }
    const small = all.filter((t) => t.w < 43.95 || t.h < 43.95);
    out.targets = {
      total: all.length,
      minW: all.length ? Math.min(...all.map((t) => t.w)) : null,
      minH: all.length ? Math.min(...all.map((t) => t.h)) : null,
      small: small.slice(0, 15),
      smallTotal: small.length,
    };
  }

  // 3) contrast and 9) visibility of the demo footer
  if (opts.contrast) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const cache = new Map();
    const rgba = (s) => {
      if (cache.has(s)) return cache.get(s);
      let res;
      const m = s.match(/^rgba?\(([^)]+)\)$/);
      if (m) {
        const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
        res = { r: p[0], g: p[1], b: p[2], a: p[3] === undefined ? 1 : p[3] };
      } else {
        // modern formats (color(), lab(), oklch()): normalise via canvas
        cx.clearRect(0, 0, 1, 1);
        cx.fillStyle = '#000';
        cx.fillStyle = s;
        cx.fillRect(0, 0, 1, 1);
        const d = cx.getImageData(0, 0, 1, 1).data;
        res = { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
      }
      cache.set(s, res);
      return res;
    };
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
    const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    const over = (top, base) => ({ r: top.r * top.a + base.r * (1 - top.a), g: top.g * top.a + base.g * (1 - top.a), b: top.b * top.a + base.b * (1 - top.a), a: 1 });

    const background = (el) => {
      const layers = [];
      let image = false;
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.backgroundImage !== 'none') image = true;
        const c = rgba(cs.backgroundColor);
        if (c.a > 0) layers.push(c);
        if (c.a >= 1) break;
      }
      let base = { r: 255, g: 255, b: 255, a: 1 };
      for (const c of layers.reverse()) base = over(c, base);
      return { color: base, image };
    };
    const opacityChain = (el) => { let o = 1; for (let e = el; e; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity); return o; };

    const rows = [];
    const unverified = [];
    const notice = { found: false, text: '', textNodes: 0, hidden: 0, minRatio: null, minFontPx: null, inFooter: false, copyAfter: false, imgs: 0 };
    let inNotice = false;
    let noticeEl = null;
    let noticeEnded = false;
    const seen = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT);
    while (walker.nextNode()) {
      const n = walker.currentNode;
      if (n.nodeType === Node.COMMENT_NODE) {
        const d = n.data.trim();
        if (d === 'demo-notice') { inNotice = true; notice.found = true; noticeEl = n.parentElement; notice.inFooter = !!(noticeEl && noticeEl.closest('footer')); }
        else if (d === '/demo-notice') { inNotice = false; noticeEnded = true; }
        continue;
      }
      const raw = n.textContent;
      if (!raw.trim()) continue;
      const el = n.parentElement;
      if (!el) continue;
      if (inNotice) notice.text += ' ' + raw;
      if (noticeEnded && !notice.copyAfter && /©\s*2026/.test(raw.replace(/\u00a0/g, ' '))) { notice.copyAfter = true; notice.copyText = el.textContent; }
      if (/^(script|style|noscript|template|option)$/i.test(el.tagName)) continue;
      const vis = visible(el);
      const r = el.getBoundingClientRect();
      const rendered = vis && r.width > 1 && r.height > 1;
      if (inNotice) { notice.textNodes++; if (!rendered) notice.hidden++; }
      if (!rendered) continue;
      if (el.closest('[disabled]')) continue; // WCAG: inactive elements are exempt from the requirement
      if (seen.has(el)) continue;
      seen.add(el);

      const cs = getComputedStyle(el);
      const size = parseFloat(cs.fontSize);
      const weight = cs.fontWeight === 'bold' ? 700 : parseInt(cs.fontWeight, 10) || 400;
      const bg = background(el);
      const fg0 = rgba(cs.color);
      const fg = over({ ...fg0, a: fg0.a * opacityChain(el) }, bg.color);
      const cr = ratio(fg, bg.color);
      const large = size >= 24 || (size >= 18.66 && weight >= 700);
      const row = {
        t: raw.trim().replace(/\s+/g, ' ').slice(0, 30),
        el: desc(el),
        fg: [Math.round(fg.r), Math.round(fg.g), Math.round(fg.b)],
        bg: [Math.round(bg.color.r), Math.round(bg.color.g), Math.round(bg.color.b)],
        size, weight, large, need: large ? 3 : 4.5, cr: +cr.toFixed(3),
      };
      if (inNotice) {
        notice.minRatio = notice.minRatio === null ? row.cr : Math.min(notice.minRatio, row.cr);
        notice.minFontPx = notice.minFontPx === null ? size : Math.min(notice.minFontPx, size);
      }
      if (bg.image) { unverified.push({ t: row.t, el: row.el, size }); continue; }
      rows.push(row);
    }
    if (notice.found && noticeEl) notice.imgs = noticeEl.querySelectorAll('img, svg, picture').length;
    notice.text = notice.text.replace(/[\s\u00a0]+/g, ' ').trim();
    rows.sort((a, b) => (a.cr - a.need) - (b.cr - b.need));
    out.contrast = {
      checked: rows.length,
      fails: rows.filter((r) => r.cr < r.need).slice(0, 20),
      failsTotal: rows.filter((r) => r.cr < r.need).length,
      worst: rows.slice(0, 8),
      unverified: unverified.slice(0, 10),
      unverifiedTotal: unverified.length,
    };
    out.notice = notice;
  }

  // 4), 6) links and meta (once per page)
  if (opts.full) {
    const q = (s) => document.querySelector(s);
    out.meta = {
      doctype: !!document.doctype && document.doctype.name.toLowerCase() === 'html',
      charset: document.characterSet,
      lang: de.getAttribute('lang'),
      viewport: q('meta[name=viewport]') ? q('meta[name=viewport]').getAttribute('content') : null,
      title: document.title.trim(),
      description: q('meta[name=description]') ? (q('meta[name=description]').getAttribute('content') || '').trim() : null,
      robots: q('meta[name=robots]') ? (q('meta[name=robots]').getAttribute('content') || '') : null,
      h1: document.querySelectorAll('h1').length,
      imgs: [...document.images].map((i) => ({ src: i.getAttribute('src'), alt: i.getAttribute('alt'), width: i.getAttribute('width'), height: i.getAttribute('height'), broken: i.complete && i.naturalWidth === 0 && !!i.currentSrc })),
      icons: [...document.querySelectorAll('link[rel~=icon]')].map((l) => l.href),
    };
    const hasId = (frag) => {
      if (frag === '' || frag.toLowerCase() === 'top') return true; // HTML spec: #top scrolls to the top
      let f = frag;
      try { f = decodeURIComponent(frag); } catch (e) { /* keep raw */ }
      return !!(document.getElementById(f) || document.getElementsByName(f).length);
    };
    out.links = [...document.querySelectorAll('a[href]')].map((a) => {
      const href = a.getAttribute('href');
      return { href, abs: a.href, text: (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40), anchorOk: href.startsWith('#') ? hasId(href.slice(1)) : null };
    });
    const rootAbs = [];
    for (const el of document.querySelectorAll('[href],[src],[srcset]')) {
      for (const attr of ['href', 'src']) {
        const v = el.getAttribute(attr);
        if (v && v.startsWith('/') && !v.startsWith('//')) rootAbs.push(el.tagName.toLowerCase() + ' ' + attr + '="' + v + '"');
      }
      const ss = el.getAttribute('srcset');
      if (ss) for (const part of ss.split(',')) { const u = part.trim().split(/\s+/)[0]; if (u.startsWith('/') && !u.startsWith('//')) rootAbs.push(el.tagName.toLowerCase() + ' srcset="' + u + '"'); }
    }
    out.rootAbs = rootAbs;
  }
  return out;
}

// Scrolls the page to the end (lazy-loaded images), then returns to the top.
export async function scrollThrough() {
  const step = Math.max(200, innerHeight - 100);
  for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 40));
  }
  window.scrollTo(0, 0);
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
}
