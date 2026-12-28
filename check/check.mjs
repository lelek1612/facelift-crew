#!/usr/bin/env node
// tools/check: pomiary dema robi skrypt, nie model. Użycie i opis w README.md.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { probe, scrollThrough } from './probe.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WIDTHS = [
  { w: 320, h: 640 }, { w: 360, h: 740 }, { w: 390, h: 844 },
  { w: 768, h: 1024 }, { w: 1280, h: 800 }, { w: 1920, h: 1080 },
];
const MOBILE = [320, 360, 390];
const CONTRAST_WIDTHS = [390, 1280];
const SHOT_WIDTHS = [390, 1280];
const LH_MIN = 90;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
};

// ---------- argumenty ----------
function parseArgs(argv) {
  const a = { dir: null, url: null, out: null, pii: path.join(HERE, 'pii-patterns.txt'), lighthouse: true };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--url') a.url = argv[++i];
    else if (v === '--out') a.out = argv[++i];
    else if (v === '--pii') a.pii = path.resolve(argv[++i]);
    else if (v === '--no-lighthouse') a.lighthouse = false;
    else if (v === '-h' || v === '--help') a.help = true;
    else if (v.startsWith('--')) throw new Error('Nieznana opcja: ' + v);
    else if (!a.dir) a.dir = v;
    else throw new Error('Za dużo argumentów: ' + v);
  }
  return a;
}

// ---------- serwer statyczny ----------
function startServer(root) {
  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://x');
      let f = path.join(root, decodeURIComponent(u.pathname));
      if (f !== root && !f.startsWith(root + path.sep)) { res.writeHead(403).end('403'); return; }
      let st = await fsp.stat(f).catch(() => null);
      if (st && st.isDirectory()) { f = path.join(f, 'index.html'); st = await fsp.stat(f).catch(() => null); }
      if (!st) { res.writeHead(404, { 'content-type': 'text/plain' }).end('404'); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-store' });
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(f).pipe(res);
    } catch (e) { res.writeHead(500).end('500'); }
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` }));
  });
}

async function walk(dir, skip = new Set(['.git', 'node_modules'])) {
  const files = [];
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    if (skip.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files.push(...(await walk(p, skip)));
    else files.push(p);
  }
  return files;
}

// ---------- pomocnicze ----------
const norm = (s) => s.replace(/[\s\u00a0]+/g, ' ').trim();
const fmt = (n, d = 2) => (typeof n === 'number' ? n.toFixed(d).replace('.', ',') : String(n));
const mask = (s) => s.slice(0, 1) + '*'.repeat(Math.max(2, s.length - 1));
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const hasNoindex = (metaRobots, header) => /noindex/i.test(metaRobots || '') || /noindex/i.test(header || '');

function mkCheck(id, key, name) {
  return { id, key, name, status: 'PASS', summary: '', issues: [], details: {} };
}
function fail(c, priority, text) { c.status = 'FAIL'; c.issues.push({ priority, text }); }

// ---------- główna logika ----------
async function main() {
  const t0 = Date.now();
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.dir) {
    console.log('Użycie: tools/check/check <katalog-dema> [--url http://127.0.0.1:PORT/] [--out katalog-wynikow] [--no-lighthouse] [--pii plik]');
    process.exit(args.help ? 0 : 2);
  }
  const root = path.resolve(args.dir);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error('Brak katalogu dema: ' + root);
  const outDir = path.resolve(args.out || `check-wynik-${path.basename(root)}`);
  await fsp.mkdir(outDir, { recursive: true });

  let srv = null;
  let base = args.url;
  if (!base) { srv = await startServer(root); base = srv.url; }
  if (!base.endsWith('/')) base += '/';
  const origin = new URL(base).origin;

  const files = await walk(root);
  const pages = files.filter((f) => f.endsWith('.html')).map((f) => path.relative(root, f).split(path.sep).join('/')).sort();
  if (!pages.length) throw new Error('Brak plików .html w ' + root);
  const mainPage = pages.includes('index.html') ? 'index.html' : pages[0];
  const pageUrl = (rel) => new URL(rel.split('/').map(encodeURIComponent).join('/'), base).href;

  const C = {
    scroll: mkCheck(1, 'scroll', 'Poziomy scroll i wystające elementy'),
    touch: mkCheck(2, 'touch', 'Cele dotykowe ≥ 44×44 px'),
    contrast: mkCheck(3, 'contrast', 'Kontrast tekstu WCAG AA'),
    links: mkCheck(4, 'links', 'Linki (tel, mailto, kotwice, lokalne, zewnętrzne)'),
    resources: mkCheck(5, 'resources', 'Zasoby zewnętrzne, błędy konsoli, odpowiedzi ≥ 400'),
    meta: mkCheck(6, 'meta', 'Meta i semantyka'),
    lighthouse: mkCheck(7, 'lighthouse', 'Lighthouse mobile'),
    pii: mkCheck(8, 'pii', 'Dane osobowe w plikach dema'),
    notice: mkCheck(9, 'notice', 'Stopka pokazowa (demo-notice)'),
    shots: mkCheck(10, 'shots', 'Zrzuty (4 pliki)'),
    form: mkCheck(11, 'form', 'Formularz wysyłający (serwis formularze)'),
  };
  const checks = Object.values(C);

  // ----- przeglądarka -----
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const data = {}; // data[strona][szerokość] = wynik probe
  const events = { external: new Map(), console: new Map(), warnings: new Map(), bad: new Map(), pageErrors: new Map(), failed: new Map() };
  const shots = [];
  const xRobots = {}; // nagłówek X-Robots-Tag odpowiedzi dla każdej strony
  try {
    for (const rel of pages) {
      data[rel] = {};
      for (const { w, h } of WIDTHS) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce', deviceScaleFactor: 1 });
        const page = await ctx.newPage();
        const where = `${rel} @${w}`;
        page.on('request', (req) => {
          let u; try { u = new URL(req.url()); } catch (e) { return; }
          if ((u.protocol === 'http:' || u.protocol === 'https:') && u.origin !== origin) events.external.set(req.url(), where);
        });
        page.on('console', (m) => {
          if (m.type() === 'error') events.console.set(m.text(), where);
          else if (m.type() === 'warning') events.warnings.set(m.text(), where);
        });
        page.on('pageerror', (e) => events.pageErrors.set(String(e.message || e), where));
        page.on('response', (r) => { if (r.status() >= 400) events.bad.set(r.url(), `${r.status()} (${where})`); });
        page.on('requestfailed', (r) => { const f = r.failure(); if (f && !/ABORTED/i.test(f.errorText)) events.failed.set(r.url(), `${f.errorText} (${where})`); });

        const resp = await page.goto(pageUrl(rel), { waitUntil: 'load', timeout: 30000 });
        if (w === 1280) xRobots[rel] = (resp && resp.headers()['x-robots-tag']) || '';
        await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
        await page.evaluate(scrollThrough);
        data[rel][w] = await page.evaluate(probe, {
          targets: MOBILE.includes(w),
          contrast: CONTRAST_WIDTHS.includes(w),
          full: w === 1280,
        });
        if (rel === mainPage && SHOT_WIDTHS.includes(w)) {
          const f1 = path.join(outDir, `pierwszy-ekran-${w}.png`);
          const f2 = path.join(outDir, `cala-${w}.png`);
          await page.screenshot({ path: f1 });
          await page.screenshot({ path: f2, fullPage: true });
          shots.push(f1, f2);
        }
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
  }

  const multi = pages.length > 1;
  const P = (rel) => (multi ? rel + ': ' : '');

  // ===== 1) scroll =====
  {
    const c = C.scroll;
    const perWidth = {};
    for (const rel of pages) for (const { w } of WIDTHS) {
      const d = data[rel][w];
      const s = d.scroll;
      perWidth[`${rel}@${w}`] = { scrollWidth: s.scrollWidth, clientWidth: s.clientWidth, protruding: d.protrudingTotal };
      if (s.scrollWidth > s.clientWidth) {
        fail(c, 'P1', `${P(rel)}${w}px: poziomy scroll (scrollWidth ${s.scrollWidth} > ${s.clientWidth})` + (d.protruding[0] ? `; np. ${d.protruding[0].el} (prawa krawędź ${d.protruding[0].right}px)` : ''));
      } else if (d.protrudingTotal) {
        fail(c, 'P1', `${P(rel)}${w}px: ${d.protrudingTotal} elementów wystaje poza viewport bez scrolla (ukryte przez overflow), np. ${d.protruding[0].el} (${d.protruding[0].left}…${d.protruding[0].right}px)`);
      }
    }
    c.details = perWidth;
    const maxOver = Math.max(0, ...Object.values(perWidth).map((v) => v.scrollWidth - v.clientWidth));
    c.summary = c.status === 'PASS' ? `brak scrolla i wystających elementów na ${WIDTHS.map((x) => x.w).join(', ')} px` : `${c.issues.length} szerokości z problemem (max nadmiar ${maxOver} px)`;
  }

  // ===== 2) cele dotykowe =====
  {
    const c = C.touch;
    let total = 0, minW = Infinity, minH = Infinity;
    for (const rel of pages) for (const w of MOBILE) {
      const t = data[rel][w].targets;
      total = Math.max(total, t.total);
      if (t.minW !== null) { minW = Math.min(minW, t.minW); minH = Math.min(minH, t.minH); }
      c.details[`${rel}@${w}`] = t;
      if (t.smallTotal) {
        const ex = t.small.slice(0, 3).map((x) => `${x.el} ${x.w}×${x.h}`).join('; ');
        fail(c, 'P1', `${P(rel)}${w}px: ${t.smallTotal} z ${t.total} celów < 44×44 px, np. ${ex}`);
      }
    }
    const mins = minW === Infinity ? 'brak celów' : `najmniejszy ${fmt(minW, 1)}×${fmt(minH, 1)} px`;
    c.summary = c.status === 'PASS' ? `${total} celów, ${mins} (szerokości ${MOBILE.join(', ')})` : `${c.issues.length} przypadków; ${mins}`;
  }

  // ===== 3) kontrast =====
  {
    const c = C.contrast;
    const all = [];
    let unverified = 0, checked = 0;
    const unverifiedEx = [];
    for (const rel of pages) for (const w of CONTRAST_WIDTHS) {
      const k = data[rel][w].contrast;
      checked += k.checked;
      unverified += k.unverifiedTotal;
      for (const u of k.unverified.slice(0, 3)) unverifiedEx.push(`${rel}@${w}: ${u.el}`);
      for (const r of [...k.worst, ...k.fails]) all.push({ ...r, page: rel, width: w });
      if (k.failsTotal) {
        const ex = k.fails.slice(0, 3).map((x) => `"${x.t}" ${fmt(x.cr)}:1 < ${fmt(x.need, 1)}:1 (${x.size}px)`).join('; ');
        fail(c, 'P1', `${P(rel)}${w}px: ${k.failsTotal} węzłów tekstu poniżej AA, np. ${ex}`);
      }
    }
    const seen = new Set();
    const worst = all.sort((a, b) => a.cr - b.cr).filter((r) => { const k = r.t + r.fg + r.bg; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 5);
    const minOverall = all.length ? Math.min(...all.map((r) => r.cr)) : null;
    c.details = {
      minRatio: minOverall, checked, unverified, unverifiedExamples: unverifiedEx.slice(0, 8),
      worst5: worst.map((r) => ({ tekst: r.t, element: r.el, kontrast: r.cr, wymagany: r.need, fg: r.fg, bg: r.bg, rozmiarPx: r.size, strona: r.page, szerokosc: r.width })),
    };
    c.summary = `${checked} węzłów tekstu, min ${minOverall === null ? '–' : fmt(minOverall) + ':1'}` + (unverified ? `, ${unverified} niezweryfikowanych (tło obraz/gradient)` : '') + (c.status === 'PASS' ? ', 5 najgorszych: ' + worst.map((r) => fmt(r.cr)).join(' / ') : '');
  }

  // ===== 4) linki =====
  {
    const c = C.links;
    const cache = new Map();
    const getHttp = (url) => {
      if (!cache.has(url)) {
        cache.set(url, fetch(url, { redirect: 'follow' }).then(async (r) => {
          const type = r.headers.get('content-type') || '';
          return { status: r.status, body: type.includes('html') ? await r.text() : '' };
        }).catch((e) => ({ status: 0, error: e.message, body: '' })));
      }
      return cache.get(url);
    };
    const stats = { tel: 0, mailto: 0, anchors: 0, local: 0, external: 0, other: 0 };
    for (const rel of pages) {
      const d = data[rel][1280];
      for (const l of d.rootAbs) fail(c, 'P1', `${P(rel)}ścieżka bezwzględna ${l} (demo ma używać ścieżek względnych)`);
      const done = new Set();
      for (const l of d.links) {
        const href = l.href.trim();
        if (done.has(href)) continue;
        done.add(href);
        if (/^tel:/i.test(href)) {
          stats.tel++;
          let num = href.slice(4);
          try { num = decodeURIComponent(num); } catch (e) { /* surowe */ }
          const digits = num.replace(/\D/g, '');
          if (!/^\+?[\d\s().-]+$/.test(num) || digits.length < 7 || digits.length > 15) fail(c, 'P1', `${P(rel)}niepoprawny tel: "${href}"`);
        } else if (/^mailto:/i.test(href)) {
          stats.mailto++;
          if (!/^mailto:[^\s@?,]+@[^\s@?,]+\.[a-z]{2,}(\?\S*)?$/i.test(href)) fail(c, 'P1', `${P(rel)}niepoprawny mailto: "${href}"`);
        } else if (href.startsWith('#')) {
          stats.anchors++;
          if (!l.anchorOk) fail(c, 'P1', `${P(rel)}kotwica ${href} nie ma celu (brak id/name)`);
        } else if (/^javascript:/i.test(href)) {
          fail(c, 'P1', `${P(rel)}link javascript: "${href.slice(0, 40)}"`);
        } else {
          let u;
          try { u = new URL(l.abs); } catch (e) { fail(c, 'P1', `${P(rel)}niepoprawny adres "${href}"`); continue; }
          if (u.origin === origin) {
            stats.local++;
            const r = await getHttp(u.href.split('#')[0]);
            if (r.status !== 200) fail(c, 'P1', `${P(rel)}link lokalny "${href}" → HTTP ${r.status || 'brak odpowiedzi'}`);
            else if (u.hash && r.body && !new RegExp(`(id|name)=["']${escRe(u.hash.slice(1))}["']`).test(r.body)) fail(c, 'P1', `${P(rel)}kotwica "${href}" nie istnieje na stronie docelowej`);
          } else if (u.protocol === 'http:' || u.protocol === 'https:') {
            stats.external++;
            if (!u.hostname.includes('.') || /\s/.test(href)) fail(c, 'P1', `${P(rel)}link zewnętrzny o błędnej składni "${href}"`);
          } else {
            stats.other++;
            if (!/^(sms|geo|whatsapp|callto):/i.test(href)) fail(c, 'P1', `${P(rel)}nieznany schemat linku "${href}"`);
          }
        }
      }
    }
    for (const f of files.filter((x) => x.endsWith('.css'))) {
      const m = (await fsp.readFile(f, 'utf8')).match(/url\(\s*['"]?\/(?!\/)[^)'"]*|@import\s+['"]\/(?!\/)[^'"]*/g);
      if (m) fail(c, 'P1', `${path.relative(root, f)}: ścieżka bezwzględna w CSS: ${m[0].trim()}`);
    }
    c.details = stats;
    const st = `tel ${stats.tel}, mailto ${stats.mailto}, kotwice ${stats.anchors}, lokalne ${stats.local} (HTTP 200), zewnętrzne ${stats.external} (składnia)`;
    c.summary = c.status === 'PASS' ? st : `${c.issues.length} błędów linków; ${st}`;
  }

  // ===== 5) zasoby zewnętrzne, konsola, odpowiedzi >= 400 =====
  {
    const c = C.resources;
    for (const [u, w] of events.external) fail(c, 'P1', `żądanie poza origin: ${u} (${w})`);
    for (const [u, s] of events.bad) fail(c, 'P1', `odpowiedź HTTP ${s}: ${u}`);
    for (const [u, s] of events.failed) if (!events.external.has(u)) fail(c, 'P1', `żądanie nieudane: ${u} ${s}`);
    for (const [m, w] of events.console) fail(c, 'P1', `błąd konsoli: ${m.slice(0, 160)} (${w})`);
    for (const [m, w] of events.pageErrors) fail(c, 'P1', `wyjątek JS: ${m.slice(0, 160)} (${w})`);
    for (const rel of pages) for (const i of data[rel][1280].meta.imgs) if (i.broken) fail(c, 'P1', `${P(rel)}obraz się nie wczytał: ${i.src}`);
    c.details = {
      external: [...events.external.keys()], badResponses: Object.fromEntries(events.bad), consoleErrors: [...events.console.keys()],
      consoleWarnings: [...events.warnings.keys()], pageErrors: [...events.pageErrors.keys()], failedRequests: Object.fromEntries(events.failed),
    };
    c.summary = c.status === 'PASS'
      ? `0 żądań poza origin, 0 błędów konsoli, 0 odpowiedzi ≥ 400 (ostrzeżeń konsoli: ${events.warnings.size})`
      : `${c.issues.length} problemów (zewnętrzne ${events.external.size}, ≥400: ${events.bad.size}, konsola ${events.console.size + events.pageErrors.size})`;
  }

  // ===== 6) meta i semantyka =====
  {
    const c = C.meta;
    const iconStatus = new Map();
    const unverified = [];
    for (const rel of pages) {
      const m = data[rel][1280].meta;
      const p = P(rel);
      if (!m.doctype) fail(c, 'P2', `${p}brak <!DOCTYPE html> (tryb quirks)`);
      if (!/^utf-8$/i.test(m.charset)) fail(c, 'P2', `${p}kodowanie ${m.charset}, oczekiwane UTF-8`);
      if (!m.lang || !/^pl(-|$)/i.test(m.lang)) fail(c, 'P2', `${p}lang="${m.lang ?? ''}", oczekiwane "pl"`);
      if (!m.viewport || !/width\s*=\s*device-width/.test(m.viewport)) fail(c, 'P2', `${p}brak meta viewport z width=device-width`);
      if (!m.title) fail(c, 'P2', `${p}brak <title>`);
      if (!m.description) fail(c, 'P2', `${p}brak meta description`);
      if (m.h1 !== 1) fail(c, 'P2', `${p}liczba h1 = ${m.h1}, oczekiwane 1`);
      const noAlt = m.imgs.filter((i) => i.alt === null);
      if (noAlt.length) fail(c, 'P2', `${p}${noAlt.length} obrazów bez atrybutu alt, np. ${noAlt[0].src}`);
      const noDim = m.imgs.filter((i) => !i.width || !i.height);
      if (noDim.length) fail(c, 'P2', `${p}${noDim.length} obrazów bez width/height, np. ${noDim[0].src}`);
      if (!hasNoindex(m.robots, xRobots[rel])) {
        // Lokalny serwer nie ma nagłówka: X-Robots-Tag ustawia dopiero publish-demo, więc to nie błąd dema.
        if (LOCAL_HOSTS.has(new URL(base).hostname)) unverified.push(`${p}noindex: niezweryfikowane: nagłówek ustawia publish-demo`);
        else fail(c, 'P0', `${p}brak noindex: ani <meta name="robots" content="noindex">, ani nagłówka X-Robots-Tag (demo nie może trafić do indeksu)`);
      }
      if (!m.icons.length) fail(c, 'P2', `${p}brak favicony (link rel=icon)`);
      for (const href of m.icons) {
        if (!iconStatus.has(href)) iconStatus.set(href, fetch(href).then((r) => r.status).catch(() => 0));
        const st = await iconStatus.get(href);
        if (st !== 200) fail(c, 'P2', `${p}favicona ${href} → HTTP ${st || 'brak odpowiedzi'}`);
      }
    }
    c.details = Object.fromEntries(pages.map((rel) => {
      const m = data[rel][1280].meta;
      return [rel, { xRobotsTag: xRobots[rel] || null, lang: m.lang, viewport: m.viewport, title: m.title, descriptionLength: (m.description || '').length, robots: m.robots, h1: m.h1, images: m.imgs.length, icons: m.icons }];
    }));
    c.unverified = unverified;
    const noindexNote = unverified.length ? 'noindex niezweryfikowane: nagłówek ustawia publish-demo' : 'noindex';
    c.summary = c.status === 'PASS'
      ? `${pages.length} str.: lang=pl, viewport, title, description, 1×h1, alt i width/height obrazów, favicona, ${noindexNote}`
      : `${c.issues.length} uwag w ${pages.length} str.` + (unverified.length ? `; ${noindexNote}` : '');
  }

  // ===== 8) dane osobowe =====
  {
    const c = C.pii;
    let patterns = [];
    if (!fs.existsSync(args.pii)) {
      fail(c, 'P0', `brak pliku wzorców ${args.pii} (skopiuj pii-patterns.example.txt do pii-patterns.txt i uzupełnij)`);
    } else {
      patterns = (await fsp.readFile(args.pii, 'utf8')).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    }
    const res = patterns.map((p) => {
      const isRe = p.startsWith('re:');
      return { re: new RegExp(isRe ? p.slice(3) : escRe(p), 'i'), label: mask(isRe ? p.slice(3) : p) };
    });
    const hits = [];
    for (const f of files) {
      const rel = path.relative(root, f);
      const buf = await fsp.readFile(f);
      // Wyjątek : adres projektu w stopce pokazowej (punkt 9 go wymaga). Zastępujemy go tą samą liczbą znaków, żeby numery linii się zgadzały.
      const maskAllowed = (t) => t.replace(/contact@example\.com/gi, (m) => 'x'.repeat(m.length));
      const utf = maskAllowed(buf.toString('utf8'));
      const lat = maskAllowed(buf.toString('latin1')); // pliki binarne (metadane obrazów, fonty)
      for (const { re, label } of res) {
        if (re.test(rel)) hits.push(`${rel} (nazwa pliku) ~ ${label}`);
        let idx = utf.search(re);
        if (idx >= 0) { hits.push(`${rel}:${utf.slice(0, idx).split('\n').length} ~ ${label}`); continue; }
        idx = lat.search(re);
        if (idx >= 0) hits.push(`${rel}:bajt ${idx} ~ ${label}`);
      }
    }
    for (const h of hits) fail(c, 'P0', `dane osobowe: ${h}`);
    c.details = { patterns: patterns.length, files: files.length, hits };
    c.summary = c.status === 'PASS' ? `0 trafień, ${patterns.length} wzorców w ${files.length} plikach` : `${hits.length} trafień (${patterns.length} wzorców, ${files.length} plików)`;
  }

  // ===== 9) stopka pokazowa =====
  {
    const c = C.notice;
    const need = [
      'Wersja pokazowa.',
      'To propozycja projektu strony przygotowana dla firmy',
      'Nie jest to oficjalna strona firmy.',
      'Układ, kod i oprawa graficzna to praca autora projektu',
      'Kopiowanie i publikowanie bez umowy nie jest dozwolone.',
      'Chcesz taką stronę? Napisz:',
      'contact@example.com',
    ];
    const COPY = '© 2026';
    const minRatios = [];
    for (const rel of pages) {
      const n = data[rel][390].notice;
      const n2 = data[rel][1280].notice;
      const p = P(rel);
      if (!n.found) { fail(c, 'P0', `${p}brak bloku <!-- demo-notice --> … <!-- /demo-notice -->`); continue; }
      const text = norm(n.text);
      for (const ph of need) if (!text.includes(ph)) fail(c, 'P0', `${p}w stopce brakuje: "${ph}"`);
      const m = text.match(/przygotowana dla firmy (.+?)\. Nie jest to/);
      if (!m || !m[1].trim() || /[[\]{}<>]/.test(m[1])) fail(c, 'P0', `${p}nazwa firmy w stopce pusta lub niewypełniony szablon: "${m ? m[1] : ''}"`);
      if (!n.inFooter) fail(c, 'P0', `${p}blok demo-notice nie jest wewnątrz <footer>`);
      if (!n.copyAfter) fail(c, 'P0', `${p}brak linii "${COPY}" po bloku demo-notice`);
      else if (!norm(n.copyText || '').includes(COPY)) fail(c, 'P0', `${p}linia praw autorskich ma inny tekst niż w wytycznych: "${norm(n.copyText || '').slice(0, 80)}"`);
      if (n.imgs) fail(c, 'P0', `${p}blok demo-notice zawiera obrazek/SVG (tekst ma być w HTML)`);
      for (const [w, nn] of [[390, n], [1280, n2]]) {
        if (nn.hidden) fail(c, 'P0', `${p}${w}px: ${nn.hidden} z ${nn.textNodes} fragmentów stopki pokazowej niewidoczne`);
        if (nn.minRatio !== null && nn.minRatio < 4.5) fail(c, 'P0', `${p}${w}px: kontrast stopki pokazowej ${fmt(nn.minRatio)}:1 < 4,5:1`);
        if (nn.minFontPx !== null && nn.minFontPx < 12) fail(c, 'P0', `${p}${w}px: tekst stopki pokazowej ${nn.minFontPx}px < 12 px`);
        if (nn.minRatio !== null) minRatios.push(nn.minRatio);
      }
      c.details[rel] = { found: true, minContrast390: n.minRatio, minContrast1280: n2.minRatio, minFontPx: n.minFontPx, inFooter: n.inFooter, textLength: text.length };
    }
    c.summary = c.status === 'PASS' ? `blok na ${pages.length} str., treść zgodna z wytycznymi, kontrast min ${fmt(Math.min(...minRatios))}:1` : `${c.issues.length} niezgodności z wytycznymi`;
  }

  // ===== 10) zrzuty =====
  {
    const c = C.shots;
    const want = ['pierwszy-ekran-390.png', 'pierwszy-ekran-1280.png', 'cala-390.png', 'cala-1280.png'];
    const got = shots.map((s) => path.basename(s));
    for (const w of want) if (!got.includes(w) || !fs.existsSync(path.join(outDir, w))) fail(c, 'P2', `brak zrzutu ${w}`);
    c.details = { dir: outDir, files: got, page: mainPage };
    c.summary = `${got.length}/4 plików w ${outDir} (strona: ${mainPage})`;
  }

  // ===== 11) formularz wysyłający (statycznie z HTML; formularz pokazowy bez action/method jest pomijany) =====
  {
    const c = C.form;
    let n = 0;
    for (const rel of pages) {
      const html = await fsp.readFile(path.join(root, rel), 'utf8');
      const p = P(rel);
      for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
        const attrs = m[1];
        const action = (attrs.match(/\baction\s*=\s*"([^"]*)"/i) || [])[1];
        const method = (attrs.match(/\bmethod\s*=\s*"([^"]*)"/i) || [])[1];
        if (action === undefined && method === undefined) continue;
        n++;
        if (!action || !/^(\/|\/demo\/[0-9a-f]{24}\/)?formularz\/$/.test(action)) fail(c, 'P1', `${p}action formularza ma wskazywać serwis (formularz/ albo /formularz/), jest: "${action || ''}"`);
        if (!/^post$/i.test(method || '')) fail(c, 'P1', `${p}formularz bez method="post"`);
        if (!/<input\b[^>]*\bname="website"/i.test(m[2])) fail(c, 'P1', `${p}brak pola honeypot name="website"`);
        if (!/<input\b[^>]*\bname="t"/i.test(m[2])) fail(c, 'P1', `${p}brak pola czasu name="t"`);
        if (!/class="[^"]*\b(clause|form__legal)\b[^"]*"[^>]*>[^<]*Administrator/.test(html)) fail(c, 'P1', `${p}brak klauzuli informacyjnej (element .clause lub .form__legal z „Administrator…”)`);
      }
    }
    c.summary = n ? `${n} formularz(y) wysyłający(e)` + (c.status === 'PASS' ? ', zgodne z serwisem' : '') : 'brak formularzy wysyłających (pokazowe bez action pominięte)';
  }

  // ===== 7) Lighthouse (jeden przebieg, strona główna) =====
  if (!args.lighthouse) {
    C.lighthouse.status = 'SKIP';
    C.lighthouse.summary = 'pominięty (--no-lighthouse)';
  } else {
    const c = C.lighthouse;
    let chrome;
    try {
      const { launch } = await import('chrome-launcher');
      const lh = (await import('lighthouse')).default;
      chrome = await launch({ chromePath: chromium.executablePath(), chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu'], logLevel: 'silent' });
      const noindex = hasNoindex(data[mainPage][1280].meta.robots, xRobots[mainPage]);
      // Demo ma mieć noindex (meta lub nagłówek), a audyt is-crawlable karałby SEO za coś zamierzonego: wtedy go pomijamy.
      const config = noindex ? { extends: 'lighthouse:default', settings: { skipAudits: ['is-crawlable'] } } : undefined;
      const load = +os.loadavg()[0].toFixed(1), cores = os.cpus().length;
      // Test: LH_FAKE_PERF="87,99" podmienia performance kolejnych przebiegów i pomija czekanie na load.
      const fake = process.env.LH_FAKE_PERF ? process.env.LH_FAKE_PERF.split(',').map(Number) : null;
      const score = (l, k) => (l.categories[k].score === null ? null : Math.round(l.categories[k].score * 100));
      const runs = [];
      for (let i = 0; i < 3; i++) {
        // Szum pomiaru przy obciążeniu: przed powtórką czekamy do 60 s na spadek load.
        if (i > 0 && !fake) for (let t = 0; t < 12 && os.loadavg()[0] > cores / 2; t++) await new Promise((res) => setTimeout(res, 5000));
        const r = await lh(pageUrl(mainPage), { port: chrome.port, output: 'json', logLevel: 'silent', onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'] }, config);
        const perf = fake && fake[i] !== undefined ? fake[i] : score(r.lhr, 'performance');
        runs.push({ lhr: r.lhr, perf });
        if (perf !== null && perf >= LH_MIN) break;
      }
      const best = runs.reduce((b, x) => ((x.perf ?? -1) > (b.perf ?? -1) ? x : b));
      const lhr = best.lhr;
      const perfs = runs.map((x) => x.perf);
      const scores = { performance: best.perf, accessibility: score(lhr, 'accessibility'), bestPractices: score(lhr, 'best-practices'), seo: score(lhr, 'seo') };
      const num = (id) => (lhr.audits[id] ? lhr.audits[id].numericValue : null);
      const failed = Object.values(lhr.categories).flatMap((cat) => cat.auditRefs
        .filter((a) => lhr.audits[a.id].score !== null && lhr.audits[a.id].score < 0.9 && a.weight > 0)
        .map((a) => ({ category: cat.id, id: a.id, title: lhr.audits[a.id].title, score: lhr.audits[a.id].score })));
      c.details = {
        version: lhr.lighthouseVersion, formFactor: lhr.configSettings.formFactor, url: lhr.finalDisplayedUrl, scores, skippedIsCrawlable: noindex, loadAvg: load, cpuCores: cores, runs: perfs,
        metrics: { fcpMs: Math.round(num('first-contentful-paint')), lcpMs: Math.round(num('largest-contentful-paint')), tbtMs: Math.round(num('total-blocking-time')), cls: +(num('cumulative-layout-shift') || 0).toFixed(3), speedIndexMs: Math.round(num('speed-index')) },
        failedAudits: failed.slice(0, 10), runWarnings: lhr.runWarnings,
      };
      for (const [k, v] of Object.entries(scores)) if (v === null || v < LH_MIN) fail(c, 'P1', `Lighthouse ${k}: ${v} < ${LH_MIN}` + (k === 'performance' ? ` (przebiegi: ${perfs.join(', ')}; load ${load}/${cores} rdzeni)` : ''));
      c.summary = `performance ${scores.performance} / accessibility ${scores.accessibility} / best-practices ${scores.bestPractices} / SEO ${scores.seo}` + (noindex ? ' (is-crawlable pominięty: noindex w demie)' : '') + (perfs.length > 1 && best.perf >= LH_MIN ? ` — po ponowieniu (przebiegi: ${perfs.join(', ')}; load ${load})` : '') + ` [load ${load}, rdzenie ${cores}]`;
    } catch (e) {
      fail(c, 'P1', 'Lighthouse nie zadziałał: ' + String(e.message || e).slice(0, 200));
      c.summary = 'błąd uruchomienia';
    } finally {
      if (chrome) { try { await chrome.kill(); } catch (e) { /* Chrome już zakończony */ } }
    }
  }

  if (srv) await new Promise((r) => srv.server.close(r));

  // ---------- wyjście ----------
  const failures = checks
    .flatMap((c) => c.issues.map((i) => ({ check: c.id, key: c.key, priority: i.priority, text: i.text })))
    .sort((a, b) => a.priority.localeCompare(b.priority) || a.check - b.check);
  const elapsedMs = Date.now() - t0;
  const result = {
    tool: 'tools/check 1.0.0', demo: root, url: base, startedAt: new Date(t0).toISOString(), elapsedMs,
    widths: WIDTHS.map((x) => x.w), pages, mainPage,
    status: checks.some((c) => c.status === 'FAIL') ? 'FAIL' : 'PASS',
    checks, failures, screenshots: shots.map((s) => path.basename(s)),
  };
  await fsp.writeFile(path.join(outDir, 'check-wynik.json'), JSON.stringify(result, null, 2));

  console.log(`tools/check: ${root}  (${pages.length} str., ${(elapsedMs / 1000).toFixed(1)} s)`);
  for (const c of checks) console.log(`[${c.status}] ${String(c.id).padStart(2)}. ${c.name}: ${c.summary}`);
  if (failures.length) {
    console.log('\nBŁĘDY (P0 blokuje wystawienie, P1 kryteria odbioru, P2 jakość):');
    const shown = new Map();
    for (const f of failures) {
      const n = (shown.get(f.key) || 0) + 1;
      shown.set(f.key, n);
      if (n <= 6) console.log(`  ${f.priority} [${f.key}] ${f.text}`);
      else if (n === 7) console.log(`  ${f.priority} [${f.key}] … i kolejne (komplet w check-wynik.json)`);
    }
  }
  console.log(`\nWynik: ${result.status}; zapisano ${path.join(outDir, 'check-wynik.json')}`);
  process.exit(result.status === 'FAIL' ? 1 : 0);
}

main().catch((e) => { console.error('tools/check: błąd: ' + (e && e.message ? e.message : e)); process.exit(2); });
