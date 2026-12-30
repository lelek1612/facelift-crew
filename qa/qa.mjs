// qa: the mechanical part of demo QA for the Reviewer. No model; short PASS/FAIL/unverified report.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { headerCheck, NARROW } from './header.mjs';
import { L } from '../lib/locale.mjs';
import '../lib/browsers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHECK = path.join(HERE, '..', 'check');
const MAX_DIR = 4 * 1024 * 1024; // directory size limit (approx. 4 MB)
const MAX_FILE = 300 * 1024; // single file size limit
const STRETCH = 1.01; // displayed/natural width above this = stretched image
// Generic alt texts (from the language pack).
const GENERIC_ALT = new RegExp(`^(${L.genericAlt})(\\s*\\d+)?\\.?$`, 'i');

function parseArgs(argv) {
  const a = { dir: null, facts: null, forbid: '', out: null, lighthouse: true, check: true };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--facts') a.facts = argv[++i];
    else if (v === '--forbid') a.forbid = argv[++i] || '';
    else if (v === '--out') a.out = argv[++i];
    else if (v === '--no-lighthouse') a.lighthouse = false;
    else if (v === '--no-check') a.check = false; // for tests only: skips check
    else if (!a.dir && !v.startsWith('--')) a.dir = v;
    else { a.help = true; }
  }
  return a;
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.dir || !args.facts) {
  console.log('Usage: qa/qa <demo-dir> --facts <facts-file.md> [--forbid "phrase1|phrase2"] [--out dir] [--no-lighthouse]');
  process.exit(args.help && !args.dir ? 0 : 2);
}
const root = path.resolve(args.dir);
const outDir = path.resolve(args.out || `qa-result-${path.basename(root)}`);
if (!fs.existsSync(path.join(root, 'index.html'))) { console.error(`qa: ${root}/index.html not found`); process.exit(2); }
if (!fs.existsSync(args.facts)) { console.error(`qa: facts file ${args.facts} not found`); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(root);
const rel = (f) => path.relative(root, f);
const read = (f) => fs.readFileSync(f, 'utf8');
const html = read(path.join(root, 'index.html'));
const facts = read(args.facts);
const textFiles = files.filter((f) => /\.(html|css|js|mjs|svg|json|txt|webmanifest)$/i.test(f));
const cssText = textFiles.filter((f) => f.endsWith('.css')).map(read).join('\n') + [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
const lineOf = (s, i) => s.slice(0, i).split('\n').length;
// comments blanked with spaces (same indexes/lines) so that tags inside comments do not count as elements
const bare = html.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
const sectionOf = (md, re) => { const m = md.match(new RegExp(`^##\\s+${re}[^\\n]*\\n([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, 'm')); return m ? m[1] : ''; };

const results = []; // { id, name, status: PASS|FAIL|??, items: [] , note }
function check(id, name) { const r = { id, name, status: 'PASS', items: [], note: '' }; results.push(r); return r; }
const fail = (r, t) => { r.status = 'FAIL'; r.items.push(t); };
const unv = (r, t) => { if (r.status === 'PASS') r.status = '??'; r.items.push(t); };

// ---- 1. tel:
function checkTel() {
  const r = check(1, 'tel:');
  const nat = L.nationalDigits; // 0 = no fixed national length
  const norm = (d) => (nat && d.length === L.dialCode.length + nat && d.startsWith(L.dialCode) ? d.slice(L.dialCode.length) : d);
  const want = new Set();
  for (const line of facts.split('\n').filter((l) => new RegExp(`^\\s*-\\s*(?:${L.phoneLabel})`, 'i').test(l))) {
    // all numbers in the line (also several in one sentence): digit groups with spaces/hyphens
    for (const g of line.replace(/^[^:]*:/, '').replace(/\([^)]*\)/g, '').matchAll(/\+?\d[\d\s-]{6,}\d/g)) {
      const d = norm(g[0].replace(/\D/g, ''));
      if (nat ? d.length === nat : d.length >= 7) want.add(d);
    }
  }
  if (!want.size) unv(r, 'the facts file has no “Phone” line with a number to compare');
  const seen = new Set();
  let n = 0;
  for (const m of bare.matchAll(/href\s*=\s*"(tel:[^"]*)"/gi)) {
    n++;
    const href = m[1], ln = lineOf(html, m.index), num = href.slice(4);
    if (!/^\+?\d+$/.test(num)) { fail(r, `l.${ln} href has characters other than digits and + (length ${num.length})`); continue; }
    const d = norm(num.replace(/\D/g, ''));
    const okNum = nat ? new RegExp(`^(\\+${L.dialCode})?\\d{${nat}}$`) : /^\+?\d{7,15}$/;
    if (!okNum.test(num)) fail(r, `l.${ln} href has ${num.length} characters, expected ${nat ? `${nat} digits or +${L.dialCode} and ${nat} digits` : '7-15 digits, optionally with +'}`);
    else if (want.size && !want.has(d)) fail(r, `l.${ln} number in href (ends with …${num.slice(-3)}) is not in the facts file`);
    seen.add(d);
  }
  if (!n) fail(r, 'no tel: links');
  for (const w of want) if (!seen.has(w)) unv(r, `number from the facts (ends with …${w.slice(-3)}) has no tel: link`);
  r.note = `${n} links, numbers in facts: ${want.size}; numbers are not printed (tool output masks them with asterisks: asterisks in the report are NOT a file error)`;
}

// ---- 3 (forbidden phrases) helpers
function forbiddenPatterns() {
  const pats = [];
  for (const s of args.forbid.split('|').map((x) => x.trim()).filter(Boolean)) pats.push({ re: new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), src: `--forbid “${s}”` });
  const lines = facts.split('\n').filter((l) => new RegExp(`^\\s*-?\\s*(${L.excludedPrefix})`, 'i').test(l));
  for (const l of lines) {
    for (const m of l.matchAll(/`([^`]+)`|\(([^)]*\/[^)]*)\)/g)) { // paths/files
      const p = (m[1] || m[2] || '').split(/\s+/)[0].replace(/[.,;]+$/, '');
      if (/\.\w{2,4}$/.test(p) && !/^\*/.test(p) && path.basename(p).length > 3) pats.push({ re: new RegExp(path.basename(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\.\\\.\\\./, '.*'), 'i'), src: `Excluded: ${path.basename(p)}` });
    }
    for (const m of l.matchAll(/[„“"]([^„“”"]+)[”"]/g)) pats.push({ re: new RegExp(m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), src: `facts: “${m[1]}”` });
    if (/Fotolia/i.test(l)) pats.push({ re: /Fotolia/i, src: 'Excluded: Fotolia' });
    for (const id of L.companyIds) if (new RegExp(`\\b${id}\\b`).test(l)) pats.push({ re: new RegExp(`\\b${id}\\b`), src: `Excluded: ${id}` });
    if (new RegExp(L.accountWords, 'i').test(l)) pats.push({ re: new RegExp(L.accountPattern), src: 'Excluded: account number' });
  }
  return pats;
}
function checkForbidden() {
  const r = check(3, 'forbidden phrases and footer');
  const pats = forbiddenPatterns();
  if (!pats.length) unv(r, 'no patterns: the facts file has no “Excluded” line and --forbid was not given (only the footer was checked)');
  for (const f of textFiles) {
    const lines = read(f).split('\n');
    lines.forEach((ln, i) => {
      for (const p of pats) if (p.re.test(ln)) fail(r, `${rel(f)}:${i + 1} ${p.src}`);
    });
  }
  const foot = bare.match(/<footer[\s\S]*?<\/footer>/i);
  const fl = foot ? lineOf(html, foot.index) : 0;
  const copies = foot ? [...foot[0].matchAll(/<[^>]*>([^<]*©[^<]*)</g)] : [];
  if (!foot) fail(r, 'no <footer>');
  else if (!copies.length) fail(r, `l.${fl} footer without a “© 2026” line`);
  for (const c of copies) {
    const t = c[1].replace(/&nbsp;|\s+/g, ' ').trim();
    const want = `© ${new Date().getFullYear()}`;
    if (t !== want) fail(r, `l.${lineOf(html, foot.index + c.index)} footer: “${t}”, must be just “${want}”`);
  }
  r.note = `${pats.length} patterns, ${textFiles.length} files`;
}

// ---- 4 + 5 (static parts of the form and the map)
function checkFormStatic() {
  const r = check(4, 'demo form');
  const f = bare.match(/<form\b[^>]*>[\s\S]*?<\/form>/i);
  if (!f) { fail(r, 'no <form>'); return r; }
  const fl = lineOf(html, f.index), tag = f[0].match(/<form\b[^>]*>/i)[0];
  for (const a of ['action', 'method', 'enctype']) if (new RegExp(`\\s${a}\\s*=`, 'i').test(tag)) fail(r, `l.${fl} <form> has the ${a} attribute`);
  if (!new RegExp(L.demoFormNotice, 'i').test(f[0])) fail(r, `l.${fl} the form lacks the permanent “${L.demoFormNotice}…” notice`);
  if (!/\[hidden\]\s*\{[^}]*display\s*:\s*none/i.test(cssText)) fail(r, 'CSS: missing [hidden]{display:none}');
  if (!/role\s*=\s*"status"/i.test(bare)) fail(r, 'no element with role=status');
  if (!/role\s*=\s*"alert"|aria-live/i.test(f[0])) fail(r, `l.${fl} errors without role=alert/aria-live`);
  const mm = f[0].match(/mailto:/i);
  if (mm) fail(r, `l.${lineOf(html, f.index + mm.index)} mailto: inside the form (fallback; mailto must be a separate link in the contact section)`);
  for (const jf of files.filter((x) => /\.m?js$/.test(x))) { const i = read(jf).search(/mailto:/i); if (i >= 0) fail(r, `${rel(jf)}:${lineOf(read(jf), i)} mailto: in JS`); }
}
function checkMap() {
  const r = check(5, 'OSM map');
  const m = [...bare.matchAll(/<img\b[^>]*>/gi)].find((x) => isMapImg(x[0]));
  if (!m) fail(r, 'no map image (alt “Mapa…”/“Map…” or a mapa*/map* file)' + (/\(mapimg failed: ([\s\S]*?)\) -->/.exec(html) ? `: ${/\(mapimg failed: ([\s\S]*?)\) -->/.exec(html)[1]}` : ''));
  else {
    const ln = lineOf(html, m.index);
    const start = Math.max(bare.lastIndexOf('<figure', m.index), m.index - 800);
    const end = (bare.indexOf('</figure>', m.index) + 1 || m.index + 1200) + 9;
    const seg = bare.slice(start, end).replace(/&nbsp;/g, ' ');
    if (!new RegExp(`©\\s*(<[^>]*>\\s*)*${L.mapCredit.replace(/ /g, '\\s+')}`, 'i').test(seg)) fail(r, `l.${ln} no “© ${L.mapCredit}” caption next to the map`);
    if (!/href\s*=\s*"https:\/\/(www\.)?openstreetmap\.org/i.test(seg)) fail(r, `l.${ln} no link to openstreetmap.org next to the map`);
  }
  for (const [re, nm] of [[/<iframe/i, 'iframe'], [/leaflet/i, 'Leaflet'], [/google\.[a-z.]+\/maps|maps\.googleapis|maps\.google/i, 'Google Maps']]) {
    for (const f of textFiles) { const t = read(f), i = t.search(re); if (i >= 0) fail(r, `${rel(f)}:${lineOf(t, i)} ${nm}`); }
  }
}
const isMapImg = (tag) => /\balt\s*=\s*"\s*(?:mapa|map\b)/i.test(tag) || /\bsrc\s*=\s*"(?:[^"]*\/?mapa[^"\/]*|(?:[^"]*\/)?map[-_.][^"\/]*)"/i.test(tag);

// ---- 2 (static parts of photos); geometry after measuring in the browser
function factsUrls() {
  // URL list in a separate file next to the facts: <slug>-photos.txt (when there are too many photos for the Materials section)
  const sib = args.facts.replace(/\.md$/, '') + '-photos.txt';
  const mat = sectionOf(facts, `(?:${L.materialsHeading})`) + (fs.existsSync(sib) ? '\n' + read(sib) : '');
  const set = new Set();
  for (const m of mat.matchAll(/(https?:\/\/[^\s)]*?\/)([\p{L}\d_-]*?)-(\d+)\.(\w+)\s*(?:…|\.\.\.)\s*\2-(\d+)\.\4/gu)) {
    for (let i = +m[3]; i <= +m[5]; i++) set.add(`${m[1]}${m[2]}-${i}.${m[4]}`);
  }
  for (const m of mat.matchAll(/https?:\/\/[^\s)<>`,]+/g)) set.add(m[0].replace(/[.;]+$/, ''));
  for (const m of mat.matchAll(/([\p{L}\d_-]+-\d+\.\w+)/gu)) set.add(m[1]); // files given without a domain (e.g. extra-1.jpg)
  const wp = (u) => u.replace(/-\d+x\d+(?=\.\w+$)/, ''); // WordPress: original = thumbnail without -WIDTHxHEIGHT
  const norm = new Set([...set].map(wp));
  return { set: { has: (u) => norm.has(wp(u)) }, hasSection: !!mat.trim() };
}
function checkImagesStatic(r) {
  const { set, hasSection } = factsUrls();
  const imgs = [];
  for (const m of bare.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0], ln = lineOf(html, m.index), at = (n) => (tag.match(new RegExp(`\\s${n}\\s*=\\s*"([^"]*)"`, 'i')) || [])[1];
    const map = isMapImg(tag);
    const o = { ln, src: at('src') || '', map };
    imgs.push(o);
    if (!map) {
      const before = html.slice(0, m.index).trimEnd(), after = html.slice(m.index + tag.length).trimStart();
      const c = (before.endsWith('-->') ? before.slice(before.lastIndexOf('<!--')) : '').match(/<!--\s*PHOTO-FROM-BUSINESS-SITE:\s*(\S+)\s*-->/)
        || (after.startsWith('<!--') ? after.slice(0, after.indexOf('-->') + 3) : '').match(/<!--\s*PHOTO-FROM-BUSINESS-SITE:\s*(\S+)\s*-->/);
      if (!c) fail(r, `l.${ln} <img ${o.src}> without an adjacent PHOTO-FROM-BUSINESS-SITE comment`);
      else if (!hasSection) fail(r, `l.${ln} PHOTO: the facts file has no Materials section`);
      else if (!set.has(c[1]) && !set.has(c[1].split('/').pop())) fail(r, `l.${ln} PHOTO: ${c[1]} is not in the Materials section of the facts`);
      const alt = (at('alt') ?? '').trim();
      if (!alt || alt.length < 5 || GENERIC_ALT.test(alt) || alt.toLowerCase() === path.basename(o.src).toLowerCase()) fail(r, `l.${ln} empty or generic alt: “${alt}”`);
    }
    if (!at('width') || !at('height')) fail(r, `l.${ln} <img ${o.src}> without width/height`);
    o.lazy = (at('loading') || '').toLowerCase() === 'lazy';
  }
  const total = files.reduce((s, f) => s + fs.statSync(f).size, 0);
  const big = files.filter((f) => fs.statSync(f).size > MAX_FILE);
  if (total > MAX_DIR) fail(r, `directory size ${(total / 1048576).toFixed(2)} MB > 4 MB`);
  for (const f of big) fail(r, `file ${rel(f)} ${(fs.statSync(f).size / 1024).toFixed(0)} KB > ${MAX_FILE / 1024} KB`);
  r.note = `${imgs.length} <img>, directory ${(total / 1048576).toFixed(2)} MB`;
  return imgs;
}

// ---- static server + browser measurements
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff' };
function serve() {
  return new Promise((res) => {
    const s = http.createServer((q, p) => {
      const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
      if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { p.writeHead(404); return p.end(); }
      p.writeHead(200, { 'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(p);
    }).listen(0, '127.0.0.1', () => res(s));
  });
}

async function browserPhase(imgs, imgR, formR) {
  const r6 = check(6, '768 px screen');
  let chromium;
  try { chromium = createRequire(import.meta.url)(createRequire(import.meta.url).resolve('playwright-core', { paths: [CHECK] })).chromium; } catch (e) {
    for (const x of [imgR, formR, r6]) unv(x, `browser measurement skipped: playwright-core missing in check/node_modules (${e.code || e.message})`);
    return;
  }
  const server = await serve();
  const url = `http://127.0.0.1:${server.address().port}/index.html`;
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    // photos: position and sharpness
    const measure = async (w, h) => {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      const pg = await ctx.newPage();
      await pg.goto(url, { waitUntil: 'load' });
      // loading=lazy: scroll each image into view, otherwise naturalWidth = 0
      await pg.evaluate(async () => { for (const i of document.images) { i.scrollIntoView(); for (let k = 0; k < 20 && !i.complete; k++) await new Promise((r) => setTimeout(r, 100)); } scrollTo(0, 0); });
      const rows = await pg.evaluate(() => [...document.images].map((i) => { const b = i.getBoundingClientRect(); return { src: i.getAttribute('src'), top: b.top + scrollY, w: b.width, nat: i.naturalWidth }; }));
      return { ctx, pg, rows };
    };
    const rowsBy = {};
    for (const [w, h] of [[1280, 800], [768, 1024]]) {
      const m = await measure(w, h);
      rowsBy[w] = { rows: m.rows, h };
      if (w === 768) {
        // 768 px screen: screenshot + right edges
        const shot = path.join(outDir, 'first-screen-768.png');
        await m.pg.screenshot({ path: shot });
        const bad = await m.pg.evaluate(() => {
          const out = [];
          const clipped = (el) => { for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o !== 'visible' && p.getBoundingClientRect().right <= innerWidth + 0.5) return true; } return false; };
          for (const el of document.body.querySelectorAll('*')) {
            const b = el.getBoundingClientRect(), cs = getComputedStyle(el);
            if (!b.width || !b.height || cs.visibility === 'hidden' || cs.display === 'none') continue;
            if (b.right > innerWidth + 0.5 && !clipped(el)) out.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/)[0] : ''} right edge ${Math.round(b.right)} px`);
          }
          return { out, sw: document.documentElement.scrollWidth, ov: [getComputedStyle(document.documentElement).overflowX, getComputedStyle(document.body).overflowX] };
        });
        if (bad.out.length) fail(r6, `${bad.out.length} elements outside the 768 px viewport: ${bad.out.slice(0, 4).join('; ')}${bad.out.length > 4 ? '; …' : ''}`);
        if (bad.sw > 768) fail(r6, `scrollWidth ${bad.sw} > 768`);
        r6.note = `screenshot: ${shot}`;
      }
      await m.ctx.close();
    }
    // document.images order = <img> order in HTML (comments blanked), so match by index; the same file may appear twice
    for (const [k, im] of imgs.entries()) {
      const a = rowsBy[1280].rows[k], b = rowsBy[768].rows[k];
      if (!a || !b) { unv(imgR, `l.${im.ln} ${im.src} not found in the DOM`); continue; }
      const first = a.top < rowsBy[1280].h || b.top < rowsBy[768].h;
      if (!first && !im.lazy) fail(imgR, `l.${im.ln} ${im.src} below the first screen without loading=lazy`);
      for (const [w, v] of [[1280, a], [768, b]]) {
        if (v.w > 0 && v.nat > 0 && v.w / v.nat > STRETCH) fail(imgR, `l.${im.ln} ${im.src} stretched ${(v.w / v.nat).toFixed(2)}x at ${w} px (natural ${v.nat}, displayed ${Math.round(v.w)})`);
        if (v.w > 0 && !v.nat) fail(imgR, `l.${im.ln} ${im.src} failed to load`);
      }
    }
    // form: "abc" in the phone field
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pg = await ctx.newPage();
    await pg.goto(url, { waitUntil: 'load' });
    const fill = async (phone) => {
      await pg.goto(url, { waitUntil: 'load' });
      return pg.evaluate((phone) => {
        const f = document.querySelector('form'); if (!f) return 'none';
        for (const el of f.elements) {
          if (el.type === 'tel' || /tel/i.test(el.name)) el.value = phone;
          else if (el.tagName === 'SELECT') el.selectedIndex = el.options.length - 1;
          else if (el.type === 'checkbox') el.checked = true;
          else if (el.tagName === 'TEXTAREA') el.value = 'Hello, I would like a quote.';
          else if (el.type === 'text' || el.type === 'email') el.value = el.type === 'email' ? 'john@example.com' : 'John Smith';
        }
        f.querySelector('[type=submit], button:not([type])').click();
        const st = [...document.querySelectorAll('[role=status]')].find((e) => !e.hidden && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0);
        return st ? 'sent' : 'not sent';
      }, phone);
    };
    const good = await fill('123456789'), bad = await fill('abc');
    if (good === 'none') fail(formR, 'Chromium test: no <form>');
    else if (good !== 'sent') unv(formR, 'Chromium test: a valid phone did not show the role=status message (the “abc” test is meaningless)');
    else if (bad === 'sent') fail(formR, 'the phone field accepts “abc” (role=status message shown)');
    await ctx.close();
  } finally { await browser.close(); server.close(); }
}

// ---- check
function runCheck() {
  const cdir = path.join(outDir, 'check');
  const a = [path.join(CHECK, 'check'), root, '--out', cdir];
  if (!args.lighthouse) a.push('--no-lighthouse');
  const p = spawnSync(a[0], a.slice(1), { encoding: 'utf8', timeout: 240000 });
  const lines = [];
  const jf = path.join(cdir, 'check-result.json');
  if (p.status === 2 || p.error || !fs.existsSync(jf)) return { lines: [`[??] check gave no result (code ${p.status}): ${(p.stderr || p.error || '').toString().trim().split('\n').pop()}`], shots: [], fail: false };
  const j = JSON.parse(fs.readFileSync(jf, 'utf8'));
  const p01 = j.failures.filter((f) => /^P[01]$/.test(f.priority));
  for (const f of p01) lines.push(`[FAIL] ${f.priority} [${f.key}] ${f.text}`);
  const lh = j.checks.find((c) => c.key === 'lighthouse');
  lines.push(`${lh.status === 'FAIL' ? '[FAIL]' : lh.status === 'SKIP' ? '[??]  ' : '[PASS]'} Lighthouse: ${lh.summary}`);
  const p2 = j.failures.length - p01.length;
  lines.push(`check: ${j.checks.filter((c) => c.status === 'PASS').length}/${j.checks.length} checks PASS${p2 ? `, ${p2}× P2 (details in check-result.json)` : ''}`);
  return { lines, shots: j.screenshots.map((s) => path.join(cdir, s)), fail: p01.length > 0 };
}

// ---- run
checkTel();
const imgR = check(2, 'photos');
const imgs = checkImagesStatic(imgR);
checkForbidden();
const formR = (checkFormStatic(), results.find((x) => x.id === 4));
checkMap();
try { await browserPhase(imgs, imgR, formR); } catch (e) {
  for (const x of [imgR, formR]) unv(x, `browser measurement failed: ${e.message.split('\n')[0]}`);
  unv(results.find((x) => x.id === 6) || check(6, '768 px screen'), `browser error: ${e.message.split('\n')[0]}`);
}
const hdrR = check(7, 'header on one line');
try {
  const h = await headerCheck(root);
  h.fails.forEach((t) => fail(hdrR, t)); h.unv.forEach((t) => unv(hdrR, t));
  hdrR.note = `${h.pages} pages × ${NARROW.join('/')}/1280 px`;
} catch (e) { unv(hdrR, `measurement failed: ${e.message.split('\n')[0]}`); }
results.sort((a, b) => a.id - b.id);
const ck = args.check ? runCheck() : null;

const out = [`qa: ${root}`, `facts: ${args.facts}`];
const mark = { PASS: '[PASS]', FAIL: '[FAIL]', '??': '[??]  ' };
for (const r of results) {
  out.push(`${mark[r.status]} ${r.id}. ${r.name}${r.note ? ` (${r.note})` : ''}`);
  for (const it of r.items.slice(0, 5)) out.push(`       - ${it}`);
  if (r.items.length > 5) out.push(`       - … and ${r.items.length - 5} more`);
}
if (ck) { out.push('--- check ---', ...ck.lines); }
const anyFail = results.some((r) => r.status === 'FAIL') || (ck && ck.fail);
const unvCount = results.filter((r) => r.status === '??').length;
out.push(`RESULT: ${anyFail ? 'FAIL' : 'PASS'}${unvCount ? `, ${unvCount}× unverified` : ''}`);
out.push(`screenshots: ${path.join(outDir, 'first-screen-768.png')}`);
if (ck) for (const s of ck.shots) out.push(`             ${s}`);
console.log(out.join('\n'));
process.exit(anyFail ? 1 : 0);
