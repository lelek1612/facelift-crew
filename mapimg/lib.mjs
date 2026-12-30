// mapimg: static OSM map with a pin. Node stdlib only; the image is composed by Chromium from playwright-core (check).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { L } from '../lib/locale.mjs';
import { SENDER_EMAIL } from '../lib/config.mjs';
import '../lib/browsers.mjs';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CONTACT_EMAIL = SENDER_EMAIL;
export const UA = `facelift-crew-mapimg/1.0 (${CONTACT_EMAIL})`;
export const TILE_SIZE = 256;
export const MAX_TILES = 24; // 1200x600 at z16 is 15-24 tiles; more = image/zoom too large, not downloaded
export const MAX_BYTES = 150 * 1024;
export const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
// Attribution and alt text shown on the demo websites.
export const ATTRIBUTION_TEXT = `© ${L.mapCredit}`;
export const DEFAULT_PIN = '#d9342b';
export const NOMINATIM_MIN_INTERVAL_MS = 1100; // policy: max 1 request/s, with a margin
const TILE_TTL_MS = 7 * 24 * 3600 * 1000;
const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));

export class MapError extends Error {
  constructor(msg, code = 2) { super(msg); this.code = code; }
}

// ───────────────────────── tile geometry ─────────────────────────
export function clampLat(lat) { return Math.max(-85.0511287798, Math.min(85.0511287798, lat)); }

/** Point position in “world” pixels (256 px tiles) at the given zoom. */
export function worldPixel(lat, lon, zoom) {
  const n = TILE_SIZE * 2 ** zoom;
  const s = Math.sin((clampLat(lat) * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}

export function lonLatToTile(lat, lon, zoom) {
  const p = worldPixel(lat, lon, zoom);
  return { z: zoom, x: Math.floor(p.x / TILE_SIZE), y: Math.floor(p.y / TILE_SIZE), px: p.x % TILE_SIZE, py: p.y % TILE_SIZE };
}

export function parseSize(s) {
  const m = /^(\d{2,4})x(\d{2,4})$/i.exec(String(s).trim());
  if (!m) throw new MapError(`--size: expected WIDTHxHEIGHT, e.g. 1200x600 (got "${s}")`, 1);
  const width = Number(m[1]), height = Number(m[2]);
  if (width < 100 || height < 100 || width > 2400 || height > 1600) throw new MapError('--size: range 100x100 .. 2400x1600', 1);
  return { width, height };
}

/**
 * Tile plan: which tiles cover a width x height rectangle centred on the point.
 * Also returns the pin position in the image (centre) and the offset of the top left tile.
 */
export function planTiles({ lat, lon, zoom, width, height }) {
  if (!Number.isInteger(zoom) || zoom < 0 || zoom > 19) throw new MapError('--zoom: integer 0..19', 1);
  const c = worldPixel(lat, lon, zoom);
  const left = Math.round(c.x - width / 2), top = Math.round(c.y - height / 2);
  const x0 = Math.floor(left / TILE_SIZE), x1 = Math.floor((left + width - 1) / TILE_SIZE);
  const y0 = Math.floor(top / TILE_SIZE), y1 = Math.floor((top + height - 1) / TILE_SIZE);
  const count = (x1 - x0 + 1) * (y1 - y0 + 1);
  if (count > MAX_TILES) throw new MapError(`the plan needs ${count} tiles (limit ${MAX_TILES}): reduce --size or --zoom`, 1);
  const n = 2 ** zoom;
  const tiles = [];
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const wrappedX = ((tx % n) + n) % n; // wrap across the 180° meridian
      tiles.push({ z: zoom, x: wrappedX, y: ty, dx: tx * TILE_SIZE - left, dy: ty * TILE_SIZE - top, valid: ty >= 0 && ty < n });
    }
  }
  return { tiles, width, height, pinX: c.x - left, pinY: c.y - top, cols: x1 - x0 + 1, rows: y1 - y0 + 1 };
}

// ───────────────────────── cache ─────────────────────────
export function defaultCacheDir() {
  if (process.env.MAPIMG_CACHE_DIR) return process.env.MAPIMG_CACHE_DIR;
  return path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'facelift-crew', 'mapimg');
}

// ───────────────────────── Nominatim ─────────────────────────
/** Query variants: full address, then without “ul.”, without the house number (villages often have none in OSM), finally the place alone. exact = house number kept. */
export function addressVariants(address) {
  const a = String(address).replace(/\s+/g, ' ').trim();
  const parts = a.split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return [{ q: a, exact: true }];
  const rest = parts.slice(1);
  const noPrefix = L.streetPrefix ? parts[0].replace(new RegExp(L.streetPrefix, 'i'), '') : parts[0]; // some geocoders get lost on street prefixes
  const noNumber = noPrefix.replace(/\s+\d+[A-Za-z]?(\/\d+[A-Za-z]?)?$/, '');
  const noPostal = rest.map((p) => p.replace(/^\d{2}-\d{3}\s*/, '')).filter(Boolean);
  const all = [[a, true], [[noPrefix, ...rest].join(', '), true], [[noNumber, ...rest].join(', '), noNumber === noPrefix], [[noNumber, ...noPostal].join(', '), noNumber === noPrefix]];
  const seen = new Set();
  return all.filter(([q]) => !seen.has(q) && seen.add(q)).map(([q, exact]) => ({ q, exact }));
}
export const addressQueries = (address) => addressVariants(address).map((v) => v.q);

async function nominatimThrottle({ cacheDir, now, sleep }) {
  const f = path.join(cacheDir, 'nominatim.last');
  let last = 0;
  try { last = Number(fs.readFileSync(f, 'utf8')) || 0; } catch { /* first time */ }
  const wait = last + NOMINATIM_MIN_INTERVAL_MS - now();
  if (wait > 0) await sleep(wait);
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(f, String(now()));
}

/**
 * Nominatim geocoding with a disk cache (outside the repo) and a limit of 1 request/s (also across processes).
 * Returns { lat, lon, display_name, type, query, approximate } or throws MapError.
 */
export async function geocode(address, { fetchImpl = fetch, cacheDir = defaultCacheDir(), cache = true, now = Date.now, sleep = sleepReal, log = () => {} } = {}) {
  const variants = addressVariants(address);
  const queries = variants.map((v) => v.q);
  for (let i = 0; i < queries.length; i++) {
    const q = queries[i];
    const key = crypto.createHash('sha1').update(q.toLowerCase()).digest('hex').slice(0, 20);
    const file = path.join(cacheDir, 'geocode', `${key}.json`);
    let entry = null;
    if (cache) { try { entry = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none */ } }
    let fromCache = !!entry;
    if (!entry) {
      await nominatimThrottle({ cacheDir, now, sleep });
      const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q, format: 'jsonv2', limit: '1', 'accept-language': L.nominatimLanguage })}`;
      log(`Nominatim: ${q}`);
      let res;
      try { res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) }); }
      catch (e) { throw new MapError(`Nominatim does not respond: ${e.message}`); }
      if (res.status === 403) throw new MapError(`Nominatim HTTP 403: OpenStreetMap refused the request. It blocks placeholder contact addresses (such as @example.org) in the User-Agent "${UA}": set sender.email in config.toml to a real address`);
      if (!res.ok) throw new MapError(`Nominatim HTTP ${res.status} (not retrying; OSM policy)`);
      const data = await res.json();
      entry = data[0] ? { lat: Number(data[0].lat), lon: Number(data[0].lon), display_name: data[0].display_name, type: data[0].addresstype || data[0].type } : { miss: true };
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(entry));
      fromCache = false;
    }
    if (!entry.miss) return { ...entry, query: q, approximate: !variants[i].exact, from_cache: fromCache };
  }
  throw new MapError(`Nominatim found nothing for "${address}" (tried: ${queries.map((q) => `"${q}"`).join(' | ')}); pass --lat and --lon`, 2);
}

// ───────────────────────── tiles ─────────────────────────
/** Tile from cache (7 days) or from tile.openstreetmap.org. Sequential, own User-Agent, no retries on 429/5xx. */
export async function getTile({ z, x, y }, { fetchImpl = fetch, cacheDir = defaultCacheDir(), cache = true, now = Date.now } = {}) {
  const file = path.join(cacheDir, 'tiles', String(z), String(x), `${y}.png`);
  if (cache) {
    try {
      const st = fs.statSync(file);
      if (now() - st.mtimeMs < TILE_TTL_MS) return { buf: fs.readFileSync(file), from_cache: true };
    } catch { /* none */ }
  }
  let res;
  try { res = await fetchImpl(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`, { headers: { 'User-Agent': UA, Accept: 'image/png' }, signal: AbortSignal.timeout(20000) }); }
  catch (e) { throw new MapError(`tile ${z}/${x}/${y}: ${e.message}`); }
  if (!res.ok) throw new MapError(`tile ${z}/${x}/${y}: HTTP ${res.status} (not retrying; OSM policy)`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) throw new MapError(`tile ${z}/${x}/${y}: response is not PNG`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
  return { buf, from_cache: false };
}

export async function fetchTiles(plan, opts = {}) {
  const out = [];
  let network = 0;
  for (const t of plan.tiles) {
    if (!t.valid) { out.push({ ...t, buf: null }); continue; }
    const r = await getTile(t, opts);
    if (!r.from_cache) network++;
    out.push({ ...t, buf: r.buf });
  }
  return { tiles: out, network };
}

// ───────────────────────── composing (Chromium) ─────────────────────────
export function launchBrowser() {
  const req = createRequire(path.resolve(HERE, '../check/package.json'));
  let pw;
  try { pw = req('playwright-core'); } catch { throw new MapError('playwright-core missing: run `npm ci` in check'); }
  return pw.chromium.launch({ args: ['--no-sandbox'] });
}

export function normalizePinColor(c) {
  const s = String(c || DEFAULT_PIN).trim();
  if (!/^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|(rgb|hsl)a?\([0-9 ,.%]+\))$/.test(s)) throw new MapError(`--pin: invalid colour "${c}"`, 1);
  return s;
}

/* Code run in Chromium (no network): draws the tiles, the pin (Path2D) and the attribution bar. */
function drawInPage({ tiles, width, height, pinX, pinY, pinColor, format, maxBytes, attribution }) {
  return (async () => {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#e5e3df'; ctx.fillRect(0, 0, width, height);
    for (const t of tiles) {
      if (!t.b64) continue;
      const img = new Image();
      img.src = `data:image/png;base64,${t.b64}`;
      await img.decode();
      ctx.drawImage(img, t.dx, t.dy);
    }
    // pin: a drop with its tip exactly at point (pinX, pinY)
    const H = Math.round(Math.max(48, width * 0.055));
    const r = H * 0.34;
    const d = H - r;
    const phi = Math.acos(r / d);
    const cy = pinY - d;
    ctx.save();
    ctx.translate(pinX, 0);
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.beginPath(); ctx.ellipse(0, pinY, r * 0.55, r * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    const drop = new Path2D();
    drop.moveTo(0, pinY);
    drop.lineTo(r * Math.sin(phi), cy + r * Math.cos(phi));
    drop.arc(0, cy, r, Math.PI / 2 - phi, Math.PI / 2 + phi, true);
    drop.closePath();
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = H * 0.12; ctx.shadowOffsetY = H * 0.04;
    ctx.fillStyle = pinColor; ctx.fill(drop);
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = Math.max(2, H * 0.05); ctx.strokeStyle = '#fff'; ctx.lineJoin = 'round'; ctx.stroke(drop);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, cy, r * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // attribution bar in the bottom right corner (ODbL licence requirement)
    const fontPx = Math.round(Math.max(12, width / 70));
    ctx.font = `${fontPx}px "DejaVu Sans", "Liberation Sans", Arial, sans-serif`;
    const tw = Math.ceil(ctx.measureText(attribution).width);
    const bw = tw + fontPx, bh = Math.round(fontPx * 1.6);
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(width - bw, height - bh, bw, bh);
    ctx.fillStyle = '#222'; ctx.textBaseline = 'middle'; ctx.fillText(attribution, width - bw + fontPx / 2, height - bh / 2 + 1);
    if (format === 'png') return { data: canvas.toDataURL('image/png').split(',')[1], quality: null };
    let q = null, data = '';
    for (const quality of [0.85, 0.78, 0.7, 0.6, 0.5, 0.4, 0.3]) {
      q = quality;
      const url = canvas.toDataURL('image/webp', quality);
      if (!url.startsWith('data:image/webp')) throw new Error('Chromium cannot encode WebP');
      data = url.split(',')[1];
      if (Math.floor((data.length * 3) / 4) <= maxBytes) break;
    }
    return { data, quality: q };
  })();
}

export async function composeMap(plan, tiles, { pinColor = DEFAULT_PIN, format = 'webp', maxBytes = MAX_BYTES, browser = null } = {}) {
  if (!['webp', 'png'].includes(format)) throw new MapError(`format "${format}" not supported (webp, png)`, 1);
  const color = normalizePinColor(pinColor);
  const own = !browser;
  const b = browser || await launchBrowser();
  try {
    const ctx = await b.newContext({ viewport: { width: 400, height: 300 }, deviceScaleFactor: 1 });
    await ctx.route('**/*', (r) => r.abort()); // composing is fully offline
    const page = await ctx.newPage();
    await page.setContent('<!doctype html><meta charset="utf-8"><body></body>');
    const res = await page.evaluate(`(${drawInPage.toString()})(${JSON.stringify({
      tiles: tiles.map((t) => ({ dx: t.dx, dy: t.dy, b64: t.buf ? t.buf.toString('base64') : null })),
      width: plan.width, height: plan.height, pinX: plan.pinX, pinY: plan.pinY, pinColor: color, format, maxBytes, attribution: ATTRIBUTION_TEXT,
    })})`);
    await ctx.close();
    return { buf: Buffer.from(res.data, 'base64'), format, quality: res.quality };
  } finally { if (own) await b.close(); }
}

// ───────────────────────── image size ─────────────────────────
export function imageSize(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { format: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const kind = buf.toString('ascii', 12, 16);
    if (kind === 'VP8 ') return { format: 'webp', width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') { const b = buf.readUInt32LE(21); return { format: 'webp', width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }; }
    if (kind === 'VP8X') return { format: 'webp', width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  }
  throw new MapError('unrecognised image format (webp/png)');
}

// ───────────────────────── HTML ─────────────────────────
export function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function osmLink(lat, lon, zoom) {
  const la = lat.toFixed(5), lo = lon.toFixed(5);
  return `https://www.openstreetmap.org/?mlat=${la}&amp;mlon=${lo}#map=${zoom}/${la}/${lo}`;
}

export function buildHtml({ lat, lon, zoom, label, src, width, height }) {
  const alt = label ? `${L.mapAlt}: ${label}` : L.mapAlt;
  return [
    '<figure class="location-map" style="margin:0">',
    `  <a href="${osmLink(lat, lon, zoom)}" target="_blank" rel="noopener">`,
    `    <img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" width="${width}" height="${height}" loading="lazy" decoding="async" style="display:block;max-width:100%;height:auto">`,
    '  </a>',
    `  <figcaption style="font-size:.8em">© <a href="${OSM_COPYRIGHT_URL}" target="_blank" rel="noopener" style="display:inline-block;min-height:44px;line-height:44px">${L.mapCredit}</a></figcaption>`,
    '</figure>',
  ].join('\n');
}
