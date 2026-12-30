// Check 7: header on one line (logo + Menu button on narrow screens, horizontal menu at 1280). No model.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { L } from '../lib/locale.mjs';
import '../lib/browsers.mjs';

const CHECK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'check');
export const NARROW = [320, 360, 390, 430, 768];
const Y_TOL = 8; // px: difference between the vertical centres of logo and button
const H_MAX = 1.3; // multiple of the header height at 768 px
const TOP_TOL = 2; // px: common `top` of horizontal menu items

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));

// In-page measurement: returns numbers, the verdict is made in Node (easier to test and report).
function measure(menuHint) {
  const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const header = document.querySelector('header') || document.querySelector('[role=banner]');
  if (!header || !vis(header)) return { noHeader: true };
  const hint = new RegExp(menuHint, 'i');
  const btn = [...header.querySelectorAll('button,[role=button]')].find((e) => vis(e) && (e.hasAttribute('aria-controls') || hint.test(`${e.className} ${e.textContent} ${e.getAttribute('aria-label') || ''}`)));
  const ok = (e) => vis(e) && !e.contains(btn) && !e.closest('nav') && !(e.getAttribute('href') || '').startsWith('tel:');
  const logo = [...header.querySelectorAll('[class*=logo i],[class*=brand i],[class*=wordmark i]')].find(ok) || [...header.querySelectorAll('a')].find(ok);
  const mid = (e) => { const b = e.getBoundingClientRect(); return b.top + b.height / 2; };
  const links = [...header.querySelectorAll('nav a')].filter(vis);
  const wrapped = links.map((a) => {
    const w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT), mids = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) { if (!n.textContent.trim()) continue; const r = document.createRange(); r.selectNodeContents(n); for (const q of r.getClientRects()) if (q.width) mids.push(q.top + q.height / 2); }
    return mids.length > 0 && Math.max(...mids) - Math.min(...mids) > 0.6 * parseFloat(getComputedStyle(a).fontSize);
  });
  return {
    height: header.getBoundingClientRect().height,
    btn: !!btn, logo: !!logo, dy: btn && logo ? Math.abs(mid(btn) - mid(logo)) : null,
    tops: links.map((a) => a.getBoundingClientRect().top), wrapped,
  };
}

// Returns { fails: ['page @ width: description'], unv: [...], pages }
export async function headerCheck(root) {
  const res = { fails: [], unv: [], pages: 0 };
  const pages = walk(root).filter((f) => /\.html?$/i.test(f)).map((f) => path.relative(root, f)).sort();
  res.pages = pages.length;
  let chromium;
  try { const req = createRequire(import.meta.url); chromium = req(req.resolve('playwright-core', { paths: [CHECK] })).chromium; } catch (e) {
    res.unv.push(`measurement skipped: playwright-core missing in check/node_modules (${e.code || e.message})`);
    return res;
  }
  const server = await new Promise((ok) => {
    const s = http.createServer((q, p) => {
      const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
      if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { p.writeHead(404); return p.end(); }
      p.writeHead(200, { 'content-type': { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff' }[path.extname(f).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(p);
    }).listen(0, '127.0.0.1', () => ok(s));
  });
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  try {
    for (const pg of pages) {
      const url = `http://127.0.0.1:${server.address().port}/${pg.split(path.sep).map(encodeURIComponent).join('/')}`;
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      try {
        const at = {};
        for (const w of [...NARROW, 1280]) {
          await page.setViewportSize({ width: w, height: 800 });
          await page.goto(url, { waitUntil: 'load' }); // fresh load at each width: a JS-driven menu starts from the right state
          await page.evaluate(() => document.fonts.ready);
          at[w] = await page.evaluate(measure, L.menuHint);
        }
        if (at[768].noHeader) { res.unv.push(`${pg} @ 768: no visible <header>`); continue; }
        const ref = at[768].height;
        let anyBtn = false;
        for (const w of NARROW) {
          const m = at[w];
          if (!m.btn) continue; // no visible Menu button, nothing to compare at this width
          anyBtn = true;
          if (!m.logo) { res.unv.push(`${pg} @ ${w}: no logo found in the header`); continue; }
          if (m.dy > Y_TOL) res.fails.push(`${pg} @ ${w}: logo and Menu button on different lines (centre difference ${m.dy.toFixed(1)} px > ${Y_TOL})`);
          if (m.height > ref * H_MAX) res.fails.push(`${pg} @ ${w}: header ${Math.round(m.height)} px > ${H_MAX}× ${Math.round(ref)} px (height at 768)`);
        }
        if (!anyBtn && !at[1280].tops.length) res.unv.push(`${pg}: neither a Menu button (320–768) nor a horizontal menu (1280)`);
        const d = at[1280];
        if (d.tops.length) {
          const spread = Math.max(...d.tops) - Math.min(...d.tops);
          if (spread > TOP_TOL) res.fails.push(`${pg} @ 1280: menu items on several lines (top spread ${spread.toFixed(1)} px)`);
          d.wrapped.forEach((x, i) => { if (x) res.fails.push(`${pg} @ 1280: menu link no. ${i + 1} wraps onto two lines`); });
        }
      } catch (e) { res.unv.push(`${pg}: measurement failed: ${e.message.split('\n')[0]}`); }
      await ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  return res;
}

// CLI: node header.mjs <demo-dir>...  (no facts or check; exit code 1 = FAIL)
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let code = 0;
  for (const d of process.argv.slice(2)) {
    const root = path.resolve(d);
    if (!fs.existsSync(root)) { console.error(`directory not found: ${d}`); code = 2; continue; }
    const r = await headerCheck(root);
    const st = r.fails.length ? 'FAIL' : r.unv.length ? '??' : 'PASS';
    console.log(`[${st}] ${path.basename(root)} (pages: ${r.pages})`);
    for (const x of [...r.fails, ...r.unv]) console.log(`       - ${x}`);
    if (r.fails.length) code = code || 1;
  }
  process.exit(code);
}
