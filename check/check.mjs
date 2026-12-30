#!/usr/bin/env node
// check: the demo is measured by a script, not a model. Usage and description in README.md.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../lib/browsers.mjs'; // must stay above playwright-core
import { chromium } from 'playwright-core';
import { probe, scrollThrough } from './probe.mjs';
import { L } from '../lib/locale.mjs';
import { SENDER_EMAIL } from '../lib/config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WIDTHS = [
  { w: 320, h: 640 }, { w: 360, h: 740 }, { w: 390, h: 844 },
  { w: 768, h: 1024 }, { w: 1280, h: 800 }, { w: 1920, h: 1080 },
];
const MOBILE = [320, 360, 390];
const CONTRAST_WIDTHS = [390, 1280];
const SHOT_WIDTHS = [390, 1280];
const LH_MIN = 90;
// A hung Chrome (small /dev/shm, no init process) must end in an error, not wait for ever.
const LH_TIMEOUT_S = Number(process.env.CHECK_LH_TIMEOUT_S) || 90; // one Lighthouse run
const CHECK_TIMEOUT_S = Number(process.env.CHECK_TIMEOUT_S) || 600; // the whole check
const running = {};
const within = (s, promise) => {
  let t;
  return Promise.race([promise, new Promise((_, no) => { t = setTimeout(() => no(new Error(`timed out after ${s} s (see check/README.md, containers)`)), s * 1000); })]).finally(() => clearTimeout(t));
};
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
};

// ---------- arguments ----------
function parseArgs(argv) {
  const a = { dir: null, url: null, out: null, pii: path.join(HERE, 'pii-patterns.txt'), lighthouse: true };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--url') a.url = argv[++i];
    else if (v === '--out') a.out = argv[++i];
    else if (v === '--pii') a.pii = path.resolve(argv[++i]);
    else if (v === '--no-lighthouse') a.lighthouse = false;
    else if (v === '-h' || v === '--help') a.help = true;
    else if (v.startsWith('--')) throw new Error('Unknown option: ' + v);
    else if (!a.dir) a.dir = v;
    else throw new Error('Too many arguments: ' + v);
  }
  return a;
}

// ---------- static server ----------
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

// ---------- helpers ----------
const norm = (s) => s.replace(/[\s\u00a0]+/g, ' ').trim();
const fmt = (n, d = 2) => (typeof n === 'number' ? n.toFixed(d) : String(n));
const mask = (s) => s.slice(0, 1) + '*'.repeat(Math.max(2, s.length - 1));
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const hasNoindex = (metaRobots, header) => /noindex/i.test(metaRobots || '') || /noindex/i.test(header || '');

function mkCheck(id, key, name) {
  return { id, key, name, status: 'PASS', summary: '', issues: [], details: {} };
}
function fail(c, priority, text) { c.status = 'FAIL'; c.issues.push({ priority, text }); }

// ---------- main logic ----------
async function main() {
  const t0 = Date.now();
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.dir) {
    console.log('Usage: check/check <demo-dir> [--url http://127.0.0.1:PORT/] [--out results-dir] [--no-lighthouse] [--pii file]');
    process.exit(args.help ? 0 : 2);
  }
  setTimeout(() => {
    console.error(`check: error: timed out after ${CHECK_TIMEOUT_S} s (see check/README.md, containers)`);
    running.chrome?.process?.kill('SIGKILL');
    process.exit(2);
  }, CHECK_TIMEOUT_S * 1000).unref();
  const root = path.resolve(args.dir);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error('Demo directory not found: ' + root);
  const outDir = path.resolve(args.out || `check-result-${path.basename(root)}`);
  await fsp.mkdir(outDir, { recursive: true });

  let srv = null;
  let base = args.url;
  if (!base) { srv = await startServer(root); base = srv.url; }
  if (!base.endsWith('/')) base += '/';
  const origin = new URL(base).origin;

  const files = await walk(root);
  const pages = files.filter((f) => f.endsWith('.html')).map((f) => path.relative(root, f).split(path.sep).join('/')).sort();
  if (!pages.length) throw new Error('No .html files in ' + root);
  const mainPage = pages.includes('index.html') ? 'index.html' : pages[0];
  const pageUrl = (rel) => new URL(rel.split('/').map(encodeURIComponent).join('/'), base).href;

  const C = {
    scroll: mkCheck(1, 'scroll', 'Horizontal scroll and protruding elements'),
    touch: mkCheck(2, 'touch', 'Touch targets ≥ 44×44 px'),
    contrast: mkCheck(3, 'contrast', 'WCAG AA text contrast'),
    links: mkCheck(4, 'links', 'Links (tel, mailto, anchors, local, external)'),
    resources: mkCheck(5, 'resources', 'External resources, console errors, responses ≥ 400'),
    meta: mkCheck(6, 'meta', 'Meta and semantics'),
    lighthouse: mkCheck(7, 'lighthouse', 'Lighthouse mobile'),
    pii: mkCheck(8, 'pii', 'Personal data in demo files'),
    notice: mkCheck(9, 'notice', 'Demo footer (demo-notice)'),
    shots: mkCheck(10, 'shots', 'Screenshots (4 files)'),
    form: mkCheck(11, 'form', 'Submitting form (form service)'),
  };
  const checks = Object.values(C);

  // ----- browser -----
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const data = {}; // data[page][width] = probe result
  const events = { external: new Map(), console: new Map(), warnings: new Map(), bad: new Map(), pageErrors: new Map(), failed: new Map() };
  const shots = [];
  const xRobots = {}; // X-Robots-Tag response header for each page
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
          const f1 = path.join(outDir, `first-screen-${w}.png`);
          const f2 = path.join(outDir, `full-${w}.png`);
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
        fail(c, 'P1', `${P(rel)}${w}px: horizontal scroll (scrollWidth ${s.scrollWidth} > ${s.clientWidth})` + (d.protruding[0] ? `; e.g. ${d.protruding[0].el} (right edge ${d.protruding[0].right}px)` : ''));
      } else if (d.protrudingTotal) {
        fail(c, 'P1', `${P(rel)}${w}px: ${d.protrudingTotal} elements protrude beyond the viewport without scroll (hidden by overflow), e.g. ${d.protruding[0].el} (${d.protruding[0].left}…${d.protruding[0].right}px)`);
      }
    }
    c.details = perWidth;
    const maxOver = Math.max(0, ...Object.values(perWidth).map((v) => v.scrollWidth - v.clientWidth));
    c.summary = c.status === 'PASS' ? `no scroll or protruding elements at ${WIDTHS.map((x) => x.w).join(', ')} px` : `${c.issues.length} widths with a problem (max excess ${maxOver} px)`;
  }

  // ===== 2) touch targets =====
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
        fail(c, 'P1', `${P(rel)}${w}px: ${t.smallTotal} of ${t.total} targets < 44×44 px, e.g. ${ex}`);
      }
    }
    const mins = minW === Infinity ? 'no targets' : `smallest ${fmt(minW, 1)}×${fmt(minH, 1)} px`;
    c.summary = c.status === 'PASS' ? `${total} targets, ${mins} (widths ${MOBILE.join(', ')})` : `${c.issues.length} cases; ${mins}`;
  }

  // ===== 3) contrast =====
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
        fail(c, 'P1', `${P(rel)}${w}px: ${k.failsTotal} text nodes below AA, e.g. ${ex}`);
      }
    }
    const seen = new Set();
    const worst = all.sort((a, b) => a.cr - b.cr).filter((r) => { const k = r.t + r.fg + r.bg; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 5);
    const minOverall = all.length ? Math.min(...all.map((r) => r.cr)) : null;
    c.details = {
      minRatio: minOverall, checked, unverified, unverifiedExamples: unverifiedEx.slice(0, 8),
      worst5: worst.map((r) => ({ text: r.t, element: r.el, contrast: r.cr, required: r.need, fg: r.fg, bg: r.bg, sizePx: r.size, page: r.page, width: r.width })),
    };
    c.summary = `${checked} text nodes, min ${minOverall === null ? '–' : fmt(minOverall) + ':1'}` + (unverified ? `, ${unverified} unverified (image/gradient background)` : '') + (c.status === 'PASS' ? ', 5 worst: ' + worst.map((r) => fmt(r.cr)).join(' / ') : '');
  }

  // ===== 4) links =====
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
      for (const l of d.rootAbs) fail(c, 'P1', `${P(rel)}absolute path ${l} (the demo must use relative paths)`);
      const done = new Set();
      for (const l of d.links) {
        const href = l.href.trim();
        if (done.has(href)) continue;
        done.add(href);
        if (/^tel:/i.test(href)) {
          stats.tel++;
          let num = href.slice(4);
          try { num = decodeURIComponent(num); } catch (e) { /* raw */ }
          const digits = num.replace(/\D/g, '');
          if (!/^\+?[\d\s().-]+$/.test(num) || digits.length < 7 || digits.length > 15) fail(c, 'P1', `${P(rel)}invalid tel: "${href}"`);
        } else if (/^mailto:/i.test(href)) {
          stats.mailto++;
          if (!/^mailto:[^\s@?,]+@[^\s@?,]+\.[a-z]{2,}(\?\S*)?$/i.test(href)) fail(c, 'P1', `${P(rel)}invalid mailto: "${href}"`);
        } else if (href.startsWith('#')) {
          stats.anchors++;
          if (!l.anchorOk) fail(c, 'P1', `${P(rel)}anchor ${href} has no target (no id/name)`);
        } else if (/^javascript:/i.test(href)) {
          fail(c, 'P1', `${P(rel)}link javascript: "${href.slice(0, 40)}"`);
        } else {
          let u;
          try { u = new URL(l.abs); } catch (e) { fail(c, 'P1', `${P(rel)}invalid address "${href}"`); continue; }
          if (u.origin === origin) {
            stats.local++;
            const r = await getHttp(u.href.split('#')[0]);
            if (r.status !== 200) fail(c, 'P1', `${P(rel)}local link "${href}" → HTTP ${r.status || 'no response'}`);
            else if (u.hash && r.body && !new RegExp(`(id|name)=["']${escRe(u.hash.slice(1))}["']`).test(r.body)) fail(c, 'P1', `${P(rel)}anchor "${href}" does not exist on the target page`);
          } else if (u.protocol === 'http:' || u.protocol === 'https:') {
            stats.external++;
            if (!u.hostname.includes('.') || /\s/.test(href)) fail(c, 'P1', `${P(rel)}external link with bad syntax "${href}"`);
          } else {
            stats.other++;
            if (!/^(sms|geo|whatsapp|callto):/i.test(href)) fail(c, 'P1', `${P(rel)}unknown link scheme "${href}"`);
          }
        }
      }
    }
    for (const f of files.filter((x) => x.endsWith('.css'))) {
      const m = (await fsp.readFile(f, 'utf8')).match(/url\(\s*['"]?\/(?!\/)[^)'"]*|@import\s+['"]\/(?!\/)[^'"]*/g);
      if (m) fail(c, 'P1', `${path.relative(root, f)}: absolute path in CSS: ${m[0].trim()}`);
    }
    c.details = stats;
    const st = `tel ${stats.tel}, mailto ${stats.mailto}, anchors ${stats.anchors}, local ${stats.local} (HTTP 200), external ${stats.external} (syntax)`;
    c.summary = c.status === 'PASS' ? st : `${c.issues.length} link errors; ${st}`;
  }

  // ===== 5) external resources, console, responses >= 400 =====
  {
    const c = C.resources;
    for (const [u, w] of events.external) fail(c, 'P1', `request outside origin: ${u} (${w})`);
    for (const [u, s] of events.bad) fail(c, 'P1', `HTTP response ${s}: ${u}`);
    for (const [u, s] of events.failed) if (!events.external.has(u)) fail(c, 'P1', `request failed: ${u} ${s}`);
    for (const [m, w] of events.console) fail(c, 'P1', `console error: ${m.slice(0, 160)} (${w})`);
    for (const [m, w] of events.pageErrors) fail(c, 'P1', `JS exception: ${m.slice(0, 160)} (${w})`);
    for (const rel of pages) for (const i of data[rel][1280].meta.imgs) if (i.broken) fail(c, 'P1', `${P(rel)}image failed to load: ${i.src}`);
    c.details = {
      external: [...events.external.keys()], badResponses: Object.fromEntries(events.bad), consoleErrors: [...events.console.keys()],
      consoleWarnings: [...events.warnings.keys()], pageErrors: [...events.pageErrors.keys()], failedRequests: Object.fromEntries(events.failed),
    };
    c.summary = c.status === 'PASS'
      ? `0 requests outside origin, 0 console errors, 0 responses ≥ 400 (console warnings: ${events.warnings.size})`
      : `${c.issues.length} problems (external ${events.external.size}, ≥400: ${events.bad.size}, console ${events.console.size + events.pageErrors.size})`;
  }

  // ===== 6) meta and semantics =====
  {
    const c = C.meta;
    const iconStatus = new Map();
    const unverified = [];
    for (const rel of pages) {
      const m = data[rel][1280].meta;
      const p = P(rel);
      if (!m.doctype) fail(c, 'P2', `${p}missing <!DOCTYPE html> (quirks mode)`);
      if (!/^utf-8$/i.test(m.charset)) fail(c, 'P2', `${p}encoding ${m.charset}, expected UTF-8`);
      if (!m.lang || !new RegExp(`^${L.htmlLang}(-|$)`, 'i').test(m.lang)) fail(c, 'P2', `${p}lang="${m.lang ?? ''}", expected "${L.htmlLang}"`);
      if (!m.viewport || !/width\s*=\s*device-width/.test(m.viewport)) fail(c, 'P2', `${p}missing meta viewport with width=device-width`);
      if (!m.title) fail(c, 'P2', `${p}missing <title>`);
      if (!m.description) fail(c, 'P2', `${p}missing meta description`);
      if (m.h1 !== 1) fail(c, 'P2', `${p}h1 count = ${m.h1}, expected 1`);
      const noAlt = m.imgs.filter((i) => i.alt === null);
      if (noAlt.length) fail(c, 'P2', `${p}${noAlt.length} images without alt attribute, e.g. ${noAlt[0].src}`);
      const noDim = m.imgs.filter((i) => !i.width || !i.height);
      if (noDim.length) fail(c, 'P2', `${p}${noDim.length} images without width/height, e.g. ${noDim[0].src}`);
      if (!hasNoindex(m.robots, xRobots[rel])) {
        // The local server does not send the header: X-Robots-Tag is only set by publish-demo, so this is not a demo error.
        if (LOCAL_HOSTS.has(new URL(base).hostname)) unverified.push(`${p}noindex: unverified: header is set by publish-demo`);
        else fail(c, 'P0', `${p}missing noindex: neither <meta name="robots" content="noindex"> nor an X-Robots-Tag header (the demo must not be indexed)`);
      }
      if (!m.icons.length) fail(c, 'P2', `${p}missing favicon (link rel=icon)`);
      for (const href of m.icons) {
        if (!iconStatus.has(href)) iconStatus.set(href, fetch(href).then((r) => r.status).catch(() => 0));
        const st = await iconStatus.get(href);
        if (st !== 200) fail(c, 'P2', `${p}favicon ${href} → HTTP ${st || 'no response'}`);
      }
    }
    c.details = Object.fromEntries(pages.map((rel) => {
      const m = data[rel][1280].meta;
      return [rel, { xRobotsTag: xRobots[rel] || null, lang: m.lang, viewport: m.viewport, title: m.title, descriptionLength: (m.description || '').length, robots: m.robots, h1: m.h1, images: m.imgs.length, icons: m.icons }];
    }));
    c.unverified = unverified;
    const noindexNote = unverified.length ? 'noindex unverified: header is set by publish-demo' : 'noindex';
    c.summary = c.status === 'PASS'
      ? `${pages.length} pages: lang=${L.htmlLang}, viewport, title, description, 1×h1, image alt and width/height, favicon, ${noindexNote}`
      : `${c.issues.length} issues in ${pages.length} pages` + (unverified.length ? `; ${noindexNote}` : '');
  }

  // ===== 8) personal data =====
  {
    const c = C.pii;
    let patterns = [];
    if (!fs.existsSync(args.pii)) {
      fail(c, 'P0', `pattern file ${args.pii} not found (copy pii-patterns.example.txt to pii-patterns.txt and fill it in)`);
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
      // Exception: the project address in the demo footer (check 9 requires it). Replaced with the same number of characters so line numbers still match.
      const maskAllowed = (t) => t.replace(new RegExp(escRe(SENDER_EMAIL), 'gi'), (m) => 'x'.repeat(m.length));
      const utf = maskAllowed(buf.toString('utf8'));
      const lat = maskAllowed(buf.toString('latin1')); // binary files (image metadata, fonts)
      for (const { re, label } of res) {
        if (re.test(rel)) hits.push(`${rel} (file name) ~ ${label}`);
        let idx = utf.search(re);
        if (idx >= 0) { hits.push(`${rel}:${utf.slice(0, idx).split('\n').length} ~ ${label}`); continue; }
        idx = lat.search(re);
        if (idx >= 0) hits.push(`${rel}:byte ${idx} ~ ${label}`);
      }
    }
    for (const h of hits) fail(c, 'P0', `personal data: ${h}`);
    c.details = { patterns: patterns.length, files: files.length, hits };
    c.summary = c.status === 'PASS' ? `0 hits, ${patterns.length} patterns in ${files.length} files` : `${hits.length} hits (${patterns.length} patterns, ${files.length} files)`;
  }

  // ===== 9) demo footer =====
  {
    const c = C.notice;
    // Text that must appear in the footer of a demo (from the language pack).
    const need = [...L.footerPhrases, SENDER_EMAIL];
    const COPY = `© ${new Date().getFullYear()}`;
    const minRatios = [];
    for (const rel of pages) {
      const n = data[rel][390].notice;
      const n2 = data[rel][1280].notice;
      const p = P(rel);
      if (!n.found) { fail(c, 'P0', `${p}missing block <!-- demo-notice --> … <!-- /demo-notice -->`); continue; }
      const text = norm(n.text);
      for (const ph of need) if (!text.includes(ph)) fail(c, 'P0', `${p}footer is missing: "${ph}"`);
      const m = text.match(new RegExp(L.footerNamePattern));
      if (!m || !m[1].trim() || /[[\]{}<>]/.test(m[1])) fail(c, 'P0', `${p}business name in the footer is empty or an unfilled template: "${m ? m[1] : ''}"`);
      if (!n.inFooter) fail(c, 'P0', `${p}demo-notice block is not inside <footer>`);
      if (!n.copyAfter) fail(c, 'P0', `${p}missing line "${COPY}" after the demo-notice block`);
      else if (!norm(n.copyText || '').includes(COPY)) fail(c, 'P0', `${p}copyright line text differs from the guidelines: "${norm(n.copyText || '').slice(0, 80)}"`);
      if (n.imgs) fail(c, 'P0', `${p}demo-notice block contains an image/SVG (the text must be in HTML)`);
      for (const [w, nn] of [[390, n], [1280, n2]]) {
        if (nn.hidden) fail(c, 'P0', `${p}${w}px: ${nn.hidden} of ${nn.textNodes} demo footer fragments are invisible`);
        if (nn.minRatio !== null && nn.minRatio < 4.5) fail(c, 'P0', `${p}${w}px: demo footer contrast ${fmt(nn.minRatio)}:1 < 4.5:1`);
        if (nn.minFontPx !== null && nn.minFontPx < 12) fail(c, 'P0', `${p}${w}px: demo footer text ${nn.minFontPx}px < 12 px`);
        if (nn.minRatio !== null) minRatios.push(nn.minRatio);
      }
      c.details[rel] = { found: true, minContrast390: n.minRatio, minContrast1280: n2.minRatio, minFontPx: n.minFontPx, inFooter: n.inFooter, textLength: text.length };
    }
    c.summary = c.status === 'PASS' ? `block on ${pages.length} pages, text matches the guidelines, min contrast ${fmt(Math.min(...minRatios))}:1` : `${c.issues.length} mismatches with the guidelines`;
  }

  // ===== 10) screenshots =====
  {
    const c = C.shots;
    const want = ['first-screen-390.png', 'first-screen-1280.png', 'full-390.png', 'full-1280.png'];
    const got = shots.map((s) => path.basename(s));
    for (const w of want) if (!got.includes(w) || !fs.existsSync(path.join(outDir, w))) fail(c, 'P2', `missing screenshot ${w}`);
    c.details = { dir: outDir, files: got, page: mainPage };
    c.summary = `${got.length}/4 files in ${outDir} (page: ${mainPage})`;
  }

  // ===== 11) submitting form (static, from HTML; a demo form without action/method is skipped) =====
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
        if (!action || !new RegExp(`^(/|/demo/[0-9a-f]{24}/)?${L.formRoute}/$`).test(action)) fail(c, 'P1', `${p}form action must point to the service (${L.formRoute}/ or /${L.formRoute}/), got: "${action || ''}"`);
        if (!/^post$/i.test(method || '')) fail(c, 'P1', `${p}form without method="post"`);
        if (!/<input\b[^>]*\bname="website"/i.test(m[2])) fail(c, 'P1', `${p}missing honeypot field name="website"`);
        if (!/<input\b[^>]*\bname="t"/i.test(m[2])) fail(c, 'P1', `${p}missing time field name="t"`);
        if (!new RegExp(`class="[^"]*\\b(clause|form__legal)\\b[^"]*"[^>]*>[^<]*(${L.privacyController})`).test(html)) fail(c, 'P1', `${p}missing privacy notice (.clause or .form__legal element with “${L.privacyController}…”)`);
      }
    }
    c.summary = n ? `${n} submitting form(s)` + (c.status === 'PASS' ? ', compatible with the service' : '') : 'no submitting forms (demo forms without action skipped)';
  }

  // ===== 7) Lighthouse (one run, main page) =====
  if (!args.lighthouse) {
    C.lighthouse.status = 'SKIP';
    C.lighthouse.summary = 'skipped (--no-lighthouse)';
  } else {
    const c = C.lighthouse;
    let chrome;
    try {
      const { launch } = await import('chrome-launcher');
      const lh = (await import('lighthouse')).default;
      chrome = await launch({ chromePath: chromium.executablePath(), chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'], logLevel: 'silent' });
      running.chrome = chrome;
      const noindex = hasNoindex(data[mainPage][1280].meta.robots, xRobots[mainPage]);
      // A demo must be noindex (meta or header) and the is-crawlable audit would penalise SEO for something intentional, so skip it then.
      const config = noindex ? { extends: 'lighthouse:default', settings: { skipAudits: ['is-crawlable'] } } : undefined;
      const load = +os.loadavg()[0].toFixed(1), cores = os.cpus().length;
      // Test: LH_FAKE_PERF="87,99" overrides performance of successive runs and skips waiting for load.
      const fake = process.env.LH_FAKE_PERF ? process.env.LH_FAKE_PERF.split(',').map(Number) : null;
      const score = (l, k) => (l.categories[k].score === null ? null : Math.round(l.categories[k].score * 100));
      const runs = [];
      for (let i = 0; i < 3; i++) {
        // Measurement noise under load: before a retry, wait up to 60 s for the load to drop.
        if (i > 0 && !fake) for (let t = 0; t < 12 && os.loadavg()[0] > cores / 2; t++) await new Promise((res) => setTimeout(res, 5000));
        const r = await within(LH_TIMEOUT_S, lh(pageUrl(mainPage), { port: chrome.port, output: 'json', logLevel: 'silent', onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'] }, config));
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
      for (const [k, v] of Object.entries(scores)) if (v === null || v < LH_MIN) fail(c, 'P1', `Lighthouse ${k}: ${v} < ${LH_MIN}` + (k === 'performance' ? ` (runs: ${perfs.join(', ')}; load ${load}/${cores} cores)` : ''));
      c.summary = `performance ${scores.performance} / accessibility ${scores.accessibility} / best-practices ${scores.bestPractices} / SEO ${scores.seo}` + (noindex ? ' (is-crawlable skipped: noindex in the demo)' : '') + (perfs.length > 1 && best.perf >= LH_MIN ? ` — after retry (runs: ${perfs.join(', ')}; load ${load})` : '') + ` [load ${load}, cores ${cores}]`;
    } catch (e) {
      fail(c, 'P1', 'Lighthouse failed: ' + String(e.message || e).slice(0, 200));
      c.summary = 'launch error';
    } finally {
      if (chrome) { try { await chrome.kill(); } catch (e) { /* Chrome already exited */ } }
    }
  }

  if (srv) await new Promise((r) => srv.server.close(r));

  // ---------- output ----------
  const failures = checks
    .flatMap((c) => c.issues.map((i) => ({ check: c.id, key: c.key, priority: i.priority, text: i.text })))
    .sort((a, b) => a.priority.localeCompare(b.priority) || a.check - b.check);
  const elapsedMs = Date.now() - t0;
  const result = {
    tool: 'check 1.0.0', demo: root, url: base, startedAt: new Date(t0).toISOString(), elapsedMs,
    widths: WIDTHS.map((x) => x.w), pages, mainPage,
    status: checks.some((c) => c.status === 'FAIL') ? 'FAIL' : 'PASS',
    checks, failures, screenshots: shots.map((s) => path.basename(s)),
  };
  await fsp.writeFile(path.join(outDir, 'check-result.json'), JSON.stringify(result, null, 2));

  console.log(`check: ${root}  (${pages.length} pages, ${(elapsedMs / 1000).toFixed(1)} s)`);
  for (const c of checks) console.log(`[${c.status}] ${String(c.id).padStart(2)}. ${c.name}: ${c.summary}`);
  if (failures.length) {
    console.log('\nERRORS (P0 blocks publishing, P1 acceptance criteria, P2 quality):');
    const shown = new Map();
    for (const f of failures) {
      const n = (shown.get(f.key) || 0) + 1;
      shown.set(f.key, n);
      if (n <= 6) console.log(`  ${f.priority} [${f.key}] ${f.text}`);
      else if (n === 7) console.log(`  ${f.priority} [${f.key}] … and more (full list in check-result.json)`);
    }
  }
  console.log(`\nRESULT: ${result.status}; saved ${path.join(outDir, 'check-result.json')}`);
  process.exit(result.status === 'FAIL' ? 1 : 0);
}

main().catch((e) => { console.error('check: error: ' + (e && e.message ? e.message : e)); process.exit(2); });
