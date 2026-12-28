// tools/mapimg CLI: mapimg "<address>" | --lat X --lon Y  [--zoom 16] [--size 1200x600] [--out map.webp] [--pin "#d9342b"]
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { MapError, geocode, planTiles, fetchTiles, composeMap, parseSize, imageSize, buildHtml, defaultCacheDir, DEFAULT_PIN, MAX_BYTES } from './lib.mjs';

const USAGE = `mapimg "<address>" [--zoom 16] [--size 1200x600] [--out map.webp|map.png] [--pin "#d9342b"] [--src path-in-HTML] [--no-cache] [--json]
mapimg --lat 52.5348 --lon 17.5826 [--label "<address for alt>"] [options as above]
stdout: ready HTML fragment (<figure> with <a><img> and an OpenStreetMap attribution caption); stderr: one JSON line with the result.`;

const OPTS = {
  lat: { type: 'string' }, lon: { type: 'string' }, zoom: { type: 'string', default: '16' }, size: { type: 'string', default: '1200x600' },
  out: { type: 'string', default: 'map.webp' }, pin: { type: 'string', default: DEFAULT_PIN }, label: { type: 'string' }, src: { type: 'string' },
  'no-cache': { type: 'boolean', default: false }, json: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false },
};
const info = (s) => process.stderr.write(`mapimg: ${s}\n`);
const usageErr = (m) => { process.stderr.write(`${m}\n${USAGE}\n`); process.exit(1); };

function num(v, name, min, max) {
  const n = Number(v);
  if (v === undefined || !Number.isFinite(n) || n < min || n > max) usageErr(`--${name}: expected a number ${min}..${max}`);
  return n;
}

async function main() {
  let parsed;
  try { parsed = parseArgs({ args: process.argv.slice(2), options: OPTS, allowPositionals: true }); }
  catch (e) { usageErr(e.message); }
  const { values: v, positionals } = parsed;
  if (v.help) { process.stdout.write(USAGE + '\n'); return 0; }
  const address = positionals.join(' ').trim();
  const haveCoords = v.lat !== undefined || v.lon !== undefined;
  if (!address && !haveCoords) usageErr('pass an address or --lat and --lon');
  const ext = path.extname(v.out).toLowerCase().slice(1);
  if (!['webp', 'png'].includes(ext)) usageErr('--out: extension must be .webp or .png');
  const zoom = Number(v.zoom);
  if (!Number.isInteger(zoom) || zoom < 0 || zoom > 19) usageErr('--zoom: integer 0..19');
  const { width, height } = parseSize(v.size);

  const cacheDir = defaultCacheDir();
  const cache = !v['no-cache'];
  let lat, lon, geo = null;
  if (haveCoords) {
    if (v.lat === undefined || v.lon === undefined) usageErr('--lat and --lon must be passed together');
    lat = num(v.lat, 'lat', -85, 85); lon = num(v.lon, 'lon', -180, 180);
  } else {
    geo = await geocode(address, { cacheDir, cache, log: info });
    lat = geo.lat; lon = geo.lon;
    if (geo.approximate) info(`WARNING: address not found exactly (no house number), used "${geo.query}" (${geo.type}); the pin points at the street/place, not the building`);
  }
  const label = v.label ?? (address || null);

  const plan = planTiles({ lat, lon, zoom, width, height });
  const { tiles, network } = await fetchTiles(plan, { cacheDir, cache });
  const img = await composeMap(plan, tiles, { pinColor: v.pin, format: ext });
  fs.mkdirSync(path.dirname(path.resolve(v.out)), { recursive: true });
  fs.writeFileSync(v.out, img.buf);
  const size = imageSize(img.buf);
  const html = buildHtml({ lat, lon, zoom, label, src: v.src ?? path.basename(v.out), width: size.width, height: size.height });
  const meta = {
    out: v.out, format: img.format, bytes: img.buf.length, width: size.width, height: size.height, quality: img.quality, lat: +lat.toFixed(6), lon: +lon.toFixed(6), zoom,
    tiles: tiles.length, tiles_from_network: network, ...(geo ? { geocode: { query: geo.query, approximate: geo.approximate, type: geo.type, display_name: geo.display_name, from_cache: geo.from_cache } } : {}),
  };
  if (img.buf.length > MAX_BYTES) info(`WARNING: ${img.buf.length} B > ${MAX_BYTES} B (${img.format}); use .webp or a smaller --size`);
  process.stderr.write(JSON.stringify(meta) + '\n');
  process.stdout.write((v.json ? JSON.stringify({ ...meta, html }) : html) + '\n');
  return 0;
}

try { process.exit(await main()); }
catch (e) {
  process.stderr.write(JSON.stringify({ error: e instanceof MapError ? e.message : `tool error: ${e.message}` }) + '\n');
  process.exit(e instanceof MapError ? e.code : 2);
}
