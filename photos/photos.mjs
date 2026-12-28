import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { L } from '../lib/locale.mjs';

const UA = 'Mozilla/5.0 (compatible; local-web-photos/1.0)';
const MAX_BYTES = 40 * 1024 * 1024;
const MIN_WIDTH = 1280;
const BLUR_STDEV = 6; // Laplacian standard deviation (0-255 scale) below this = suspected blur

export const slugify = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/gi, 'l')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'photo';

// "Materials" section: list items starting with a URL; "Excluded:" items do not start with a URL, so they drop out.
export function parseFacts(md) {
  const sec = md.split(/^## /m).find((s) => new RegExp(`^(${L.materialsHeading})`).test(s)) ?? '';
  const urls = sec.split('\n').map((l) => l.match(/^-\s+(https?:\/\/\S+)/)?.[1]).filter(Boolean)
    .filter((u) => !/fotolia|logo/i.test(u));
  const hosts = new Set([...md.matchAll(new RegExp(`^- (?:${L.websiteLabel}):\\s*(https?://[^\\s/]+)`, 'gm'))].map((m) => new URL(m[1]).hostname));
  for (const u of urls) hosts.add(new URL(u).hostname);
  return { urls, hosts };
}

const bare = (h) => h.replace(/^www\./, '');
const allowed = (u, hosts) => /^https?:$/.test(u.protocol) && [...hosts].some((h) => bare(h) === bare(u.hostname));

// Download candidates: the original without the -WIDTHxHEIGHT suffix, then the URL with the suffix.
export function candidates(url) {
  const base = url.replace(/-\d+x\d+(\.[A-Za-z0-9]+)$/, '$1');
  return base === url ? [url] : [base, url];
}

async function download(url, hosts) {
  let u = new URL(url);
  for (let hop = 0; hop < 5; hop++) {
    if (!allowed(u, hosts)) throw new Error(`domain not allowed: ${u.hostname}`);
    const r = await fetch(u, { redirect: 'manual', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { u = new URL(r.headers.get('location'), u); continue; }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error('file > 40 MB');
    return buf;
  }
  throw new Error('too many redirects');
}

const oriented = (m) => (m.orientation ?? 1) >= 5 ? { w: m.height, h: m.width } : { w: m.width, h: m.height };

// rotate() applies EXIF; no withMetadata = EXIF/GPS/ICC stripped.
export async function encode(buf, { maxEdge, quality, format }) {
  const p = sharp(buf).rotate().resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true });
  const out = await (format === 'jpeg' ? p.jpeg({ quality, mozjpeg: true }) : p.webp({ quality })).toBuffer({ resolveWithObject: true });
  return { data: out.data, w: out.info.width, h: out.info.height };
}

export async function sharpness(buf) {
  const g = await sharp(buf).rotate().greyscale().resize({ width: 800, withoutEnlargement: true })
    .convolve({ width: 3, height: 3, kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0], offset: 128 }).stats();
  return g.channels[0].stdev;
}

export async function processImage(buf, { maxEdge = 1920, quality = 82 } = {}) {
  const m = await sharp(buf).metadata();
  const o = oriented(m);
  let r = await encode(buf, { maxEdge, quality, format: 'webp' });
  let format = 'webp';
  if (r.data.length > buf.length) { r = await encode(buf, { maxEdge, quality, format: 'jpeg' }); format = 'jpeg'; }
  const warn = [];
  if (o.w < MIN_WIDTH) warn.push(`original < ${MIN_WIDTH} px: do not use at full width`);
  if (await sharpness(buf) < BLUR_STDEV) warn.push('possibly blurry');
  return { orig: { ...o, bytes: buf.length, format: m.format }, demo: { w: r.w, h: r.h, bytes: r.data.length, format }, data: r.data, warn };
}

function fmtRow(cols) { return cols.join('  '); }

async function cmdFetch(a) {
  if (!a.facts || !a.out) throw new Error('usage: photos fetch --facts <file.md> --out <dir> [--max-edge N] [--quality N]');
  const maxEdge = +(a['max-edge'] ?? 1920), quality = +(a.quality ?? 82);
  const { urls, hosts } = parseFacts(fs.readFileSync(a.facts, 'utf8'));
  if (!urls.length) throw new Error('no photo URLs in the "Materials" section');
  const out = path.resolve(a.out);
  fs.mkdirSync(path.join(out, 'orig'), { recursive: true });
  fs.mkdirSync(path.join(out, 'demo'), { recursive: true });
  const items = [], used = new Set(), errors = [];
  for (const url of urls) {
    let buf, fetched, err;
    for (const c of candidates(url)) {
      try { buf = await download(c, hosts); await sharp(buf).metadata(); fetched = c; break; } catch (e) { err = `${c}: ${e.message}`; buf = null; }
    }
    if (!buf) { errors.push(err); continue; }
    let name = slugify(path.basename(decodeURIComponent(new URL(url).pathname)).replace(/\.[^.]+$/, '').replace(/-\d+x\d+$/, ''));
    for (let i = 2; used.has(name); i++) name = `${name.replace(/-\d+$/, '')}-${i}`;
    used.add(name);
    const r = await processImage(buf, { maxEdge, quality });
    const origFile = `${name}.${r.orig.format === 'jpeg' ? 'jpg' : r.orig.format}`, demoFile = `${name}.${r.demo.format === 'jpeg' ? 'jpg' : 'webp'}`;
    fs.writeFileSync(path.join(out, 'orig', origFile), buf);
    fs.writeFileSync(path.join(out, 'demo', demoFile), r.data);
    const warn = [...r.warn];
    if (fetched !== candidates(url)[0]) warn.push('only the size-suffixed version (original unavailable)');
    items.push({ name, url, fetchedUrl: fetched, origFile: `orig/${origFile}`, demoFile: `demo/${demoFile}`, orig: r.orig, demo: r.demo, warnings: warn });
  }
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ facts: path.resolve(a.facts), maxEdge, quality, items, errors }, null, 2));
  const lines = items.map((i) => fmtRow([i.demoFile.slice(5).padEnd(34), `${i.orig.w}x${i.orig.h}`.padEnd(10), `${i.demo.w}x${i.demo.h}`.padEnd(10),
    `${(i.demo.bytes / 1024).toFixed(0)} KB`.padStart(7), i.url.replace(/^https?:\/\//, ''), ...(i.warnings.length ? [`| note: ${i.warnings.join('; ')}`] : [])]));
  console.log(fmtRow(['file'.padEnd(34), 'original'.padEnd(10), 'demo'.padEnd(10), 'KB'.padStart(7), 'source']));
  console.log(lines.slice(0, 25).join('\n'));
  if (lines.length > 25) console.log(`… +${lines.length - 25} items, see manifest.json`);
  for (const e of errors) console.log(`ERROR ${e}`);
  console.log(`manifest: ${path.join(out, 'manifest.json')}`);
  return errors.length ? 1 : 0;
}

async function cmdBudget(a) {
  if (!a.dir) throw new Error('usage: photos budget --dir <demo>/img [--limit-mb 4]');
  const limit = +(a['limit-mb'] ?? 4) * 1024 * 1024;
  const files = fs.readdirSync(a.dir).filter((f) => /\.(webp|jpe?g)$/i.test(f)).map((f) => {
    const p = path.join(a.dir, f);
    return { f, p, buf: fs.readFileSync(p) };
  });
  const total = (xs) => xs.reduce((s, x) => s + x.bytes, 0);
  const mb = (n) => (n / 1048576).toFixed(2);
  for (const x of files) { const m = await sharp(x.buf).metadata(); x.w = m.width; x.h = m.height; x.bytes = x.buf.length; x.fmt = m.format === 'jpeg' ? 'jpeg' : 'webp'; }
  console.log(`start: ${files.length} files, ${mb(total(files))} MB, limit ${a['limit-mb'] ?? 4} MB`);
  // Successive steps: quality 78→74→70 at the current size, then long edge 1800→1700→1600 at quality 70.
  const steps = [[78], [74], [70], [70, 1800], [70, 1700], [70, 1600]];
  let cur = files.map((x) => ({ ...x, data: x.buf, bytes: x.buf.length }));
  let done = total(cur) <= limit, last = 'no changes';
  for (const [q, edge] of steps) {
    if (done) break;
    cur = await Promise.all(files.map(async (x) => {
      let e = edge ?? Math.max(x.w, x.h);
      // Never below 1280 px width for images that already have it.
      if (x.w >= MIN_WIDTH) e = Math.max(e, Math.ceil(MIN_WIDTH * Math.max(x.w, x.h) / x.w));
      const r = await encode(x.buf, { maxEdge: e, quality: q, format: x.fmt });
      return r.data.length < x.buf.length ? { ...x, data: r.data, bytes: r.data.length, nw: r.w, nh: r.h } : { ...x, data: x.buf };
    }));
    last = `quality ${q}${edge ? `, long edge ${edge}` : ''}`;
    console.log(`step: ${last} → ${mb(total(cur))} MB`);
    done = total(cur) <= limit;
  }
  if (done) {
    for (const x of cur) if (x.data !== x.buf) { fs.writeFileSync(x.p, x.data); console.log(`${x.f}: ${x.w}x${x.h} → ${x.nw}x${x.nh}, ${(x.bytes / 1024).toFixed(0)} KB (width="${x.nw}" height="${x.nh}")`); }
    console.log(`OK: ${mb(total(cur))} MB (${last})`);
    return 0;
  }
  console.log(`LIMIT STILL EXCEEDED (${mb(total(cur))} MB > ${a['limit-mb'] ?? 4} MB) after: ${last}. Files were not changed. Largest:`);
  for (const x of [...cur].sort((p, q) => q.bytes - p.bytes).slice(0, 5)) console.log(`  ${x.f}  ${(x.bytes / 1024).toFixed(0)} KB  ${x.nw ?? x.w}x${x.nh ?? x.h}`);
  console.log('A human decides which photos to drop. Hard hosting limit: 10 MB' + (total(cur) > 10485760 ? ' — EXCEEDED.' : '.'));
  return 1;
}

async function cmdComments(a) {
  if (!a.manifest || !a.pick || !a.to) throw new Error('usage: photos comments --manifest <manifest.json> --pick a,b --to <demo>/img/');
  const mf = JSON.parse(fs.readFileSync(a.manifest, 'utf8'));
  const dir = path.dirname(path.resolve(a.manifest));
  fs.mkdirSync(a.to, { recursive: true });
  for (const n of a.pick.split(',').map((s) => s.trim().replace(/\.(webp|jpe?g)$/i, ''))) {
    const it = mf.items.find((i) => i.name === n);
    if (!it) throw new Error(`not in the manifest: ${n}`);
    const dest = path.join(a.to, path.basename(it.demoFile));
    fs.copyFileSync(path.join(dir, it.demoFile), dest);
    console.log(`<!-- PHOTO-FROM-BUSINESS-SITE: ${it.url} -->`);
    console.log(`<img src="img/${path.basename(dest)}" width="${it.demo.w}" height="${it.demo.h}" alt="">`);
  }
  return 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2);
  const cmds = { fetch: cmdFetch, budget: cmdBudget, comments: cmdComments };
  try {
    if (!cmds[cmd]) throw new Error('usage: photos <fetch|budget|comments> ... (see README.md)');
    const { values } = parseArgs({ args: rest, options: { facts: { type: 'string' }, out: { type: 'string' }, 'max-edge': { type: 'string' }, quality: { type: 'string' },
      dir: { type: 'string' }, 'limit-mb': { type: 'string' }, manifest: { type: 'string' }, pick: { type: 'string' }, to: { type: 'string' } } });
    process.exitCode = await cmds[cmd](values);
  } catch (e) { console.error(`photos: ${e.message}`); process.exitCode = 2; }
}
