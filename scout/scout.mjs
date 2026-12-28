// tools/scout CLI: find | check | shot | run | (--list-categories)
import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { CATEGORIES, describeSelector, findFirms, checkUrl, shotUrl, launchBrowser, pool, normalizeUrl, hostOf, isDirectoryHost, dncMatch, ScoutError } from './lib.mjs';

const USAGE = `scout find <kategoria> --near "<miejscowość>" [--radius 20000] [--limit 30] [--lat X --lon Y] [--no-cache]
scout check <url|plik z URL-ami> [--mobile]
scout shot <url> [<url> ...] [--out katalog]
scout run <kategoria> --near "<miejscowość>" [--radius 20000] [--limit 60] [--no-mobile] [--out plik.json]
scout find --list-categories`;

const OPTS = {
  near: { type: 'string' }, radius: { type: 'string', default: '20000' }, limit: { type: 'string' },
  lat: { type: 'string' }, lon: { type: 'string' }, mobile: { type: 'boolean', default: false }, 'no-mobile': { type: 'boolean', default: false },
  out: { type: 'string' }, 'list-categories': { type: 'boolean', default: false }, 'no-cache': { type: 'boolean', default: false },
  concurrency: { type: 'string', default: '4' }, help: { type: 'boolean', short: 'h', default: false },
};
const line = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const info = (s) => process.stderr.write(`scout: ${s}\n`);
const usageErr = (m) => { process.stderr.write(`${m}\n${USAGE}\n`); process.exit(1); };

function intOpt(v, name, def) {
  if (v === undefined) return def;
  const n = Number(v); if (!Number.isFinite(n) || n <= 0) usageErr(`--${name}: oczekiwano dodatniej liczby`);
  return Math.round(n);
}
function loadInputs(args) {
  const urls = [];
  for (const a of args) {
    if (!/^https?:\/\//i.test(a) && fs.existsSync(a) && fs.statSync(a).isFile()) {
      for (const l of fs.readFileSync(a, 'utf8').split(/\r?\n/)) { const t = l.trim(); if (t && !t.startsWith('#')) urls.push(t.split(/[\s,;]/)[0]); }
    } else urls.push(a);
  }
  return urls;
}

const compactFind = (f) => ({ name: f.name, city: f.city, distance_km: f.distance_km, website: f.website, email: f.email, phone: f.phone, osm_url: f.osm_url });

async function cmdFind(pos, v) {
  if (v['list-categories']) {
    for (const [k, sel] of Object.entries(CATEGORIES)) line({ category: k, osm: sel.map(describeSelector) });
    return 0;
  }
  if (!pos[0]) usageErr('podaj kategorię');
  const r = await findFirms({ category: pos[0], near: v.near, lat: v.lat, lon: v.lon, radius: intOpt(v.radius, 'radius', 20000), limit: intOpt(v.limit, 'limit', 30), cache: !v['no-cache'], log: info });
  for (const f of r.firms) line(compactFind(f));
  info(`${r.category}: ${r.firms.length}/${r.total} firm w promieniu ${intOpt(v.radius, 'radius', 20000) / 1000} km od ${r.center.display.split(',')[0]} (mirror: ${r.mirror})`);
  return 0;
}

async function cmdCheck(pos, v) {
  const urls = loadInputs(pos);
  if (!urls.length) usageErr('podaj URL albo plik z URL-ami');
  let browserP = null;
  const getBrowser = () => (browserP ??= launchBrowser()); // Chromium startuje dopiero przy --mobile albo gdy trafi się SPA
  const browser = v.mobile ? await getBrowser() : null;
  try {
    const results = await pool(urls, intOpt(v.concurrency, 'concurrency', 4), (u) => checkUrl(u, { browser, getBrowser }));
    for (const r of results) line(shortCheck(r));
  } finally { if (browserP) await (await browserP.catch(() => null))?.close(); }
  return 0;
}

// Pola wymagane w specyfikacji, bez pól roboczych.
function shortCheck(r) {
  const { outdated_reason, legacy_html, ...rest } = r;
  return rest;
}

async function cmdShot(pos, v) {
  if (!pos.length) usageErr('podaj co najmniej jeden URL');
  const browser = await launchBrowser();
  try { for (const u of pos) line(await shotUrl(browser, u, v.out || './scout-shots')); } finally { await browser.close(); }
  return 0;
}

async function cmdRun(pos, v) {
  if (!pos[0]) usageErr('podaj kategorię');
  const radius = intOpt(v.radius, 'radius', 20000);
  const r = await findFirms({ category: pos[0], near: v.near, lat: v.lat, lon: v.lon, radius, limit: intOpt(v.limit, 'limit', 60), cache: !v['no-cache'], log: info });
  const withSite = [], noSite = [];
  for (const f of r.firms) {
    const host = f.website ? hostOf(f.website) : null;
    if (f.website && !isDirectoryHost(host)) withSite.push(f); else noSite.push({ ...f, directory_only: f.website ? host : null });
  }
  const useMobile = !v['no-mobile'];
  let browserP = null;
  const getBrowser = () => (browserP ??= launchBrowser());
  const browser = useMobile && withSite.length ? await getBrowser() : null;
  let checked;
  try { checked = await pool(withSite, intOpt(v.concurrency, 'concurrency', 4), async (f) => ({ f, c: await checkUrl(f.website, { browser, getBrowser }) })); }
  finally { if (browserP) await (await browserP.catch(() => null))?.close(); }
  const ranked = [];
  for (const { f, c } of checked) {
    if (c.is_directory) { noSite.push({ ...f, directory_only: c.host }); continue; }
    const siteEmails = (c.emails || []).map((e) => e.address);
    const emails = [...new Set([...(f.email ? [f.email] : []), ...siteEmails])];
    const dnc = c.in_do_not_contact || !!dncMatch({ host: hostOf(f.website), emails });
    ranked.push({ f, c, emails, dnc });
  }
  ranked.sort((a, b) => (b.c.weakness_score ?? -1) - (a.c.weakness_score ?? -1) || a.f.distance_km - b.f.distance_km);
  const out = {
    query: { category: r.category, near: v.near || null, center: { lat: r.center.lat, lon: r.center.lon }, radius_m: radius, mirror: r.mirror, found_total: r.total, returned: r.firms.length },
    ranked: ranked.map(({ f, c, emails, dnc }) => ({ osm: compactFind(f), check: shortCheck(c), emails, in_do_not_contact: dnc })),
    no_website: noSite.map((f) => ({ ...compactFind(f), directory_only: f.directory_only || null })),
  };
  if (v.out) fs.writeFileSync(v.out, JSON.stringify(out, null, 2) + '\n');
  line({ section: 'summary', category: r.category, radius_km: radius / 1000, found: r.total, returned: r.firms.length, with_website: ranked.length, no_website: noSite.length, mirror: r.mirror, mobile: useMobile, ...(v.out ? { out: v.out } : {}) });
  ranked.forEach(({ f, c, emails, dnc }, i) => line({
    section: 'ranked', rank: i + 1, name: f.name, city: f.city, km: f.distance_km, website: c.final_url || f.website,
    score: c.weakness_score, alive: c.alive !== false, reasons: c.reasons, emails, phone: c.phone || f.phone || null,
    ...(useMobile ? { h_scroll: c.h_scroll ?? null } : {}), ...(dnc ? { in_do_not_contact: true } : {}),
  }));
  for (const f of noSite) line({ section: 'no_website', name: f.name, city: f.city, km: f.distance_km, phone: f.phone, ...(f.email ? { email: f.email } : {}), ...(f.directory_only ? { directory_only: f.directory_only } : {}) });
  return 0;
}

async function main() {
  let parsed;
  try { parsed = parseArgs({ args: process.argv.slice(2), options: OPTS, allowPositionals: true }); }
  catch (e) { usageErr(e.message); }
  const { values: v, positionals } = parsed;
  const [cmd, ...pos] = positionals;
  if (v.help || !cmd) { process.stdout.write(USAGE + '\n'); return cmd || v.help ? 0 : 1; }
  try {
    if (cmd === 'find') return await cmdFind(pos, v);
    if (cmd === 'check') return await cmdCheck(pos, v);
    if (cmd === 'shot') return await cmdShot(pos, v);
    if (cmd === 'run') return await cmdRun(pos, v);
    usageErr(`nieznana komenda "${cmd}"`);
  } catch (e) {
    if (e instanceof ScoutError) { process.stderr.write(JSON.stringify({ error: e.message }) + '\n'); return 2; }
    process.stderr.write(JSON.stringify({ error: `błąd narzędzia: ${e.message}` }) + '\n'); return 2;
  }
}
process.exit(await main());
