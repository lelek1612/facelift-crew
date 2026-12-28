// tools/mapimg CLI: mapimg "<adres>" | --lat X --lon Y  [--zoom 16] [--size 1200x600] [--out mapa.webp] [--pin "#d9342b"]
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { MapError, geocode, planTiles, fetchTiles, composeMap, parseSize, imageSize, buildHtml, defaultCacheDir, DEFAULT_PIN, MAX_BYTES } from './lib.mjs';

const USAGE = `mapimg "<adres>" [--zoom 16] [--size 1200x600] [--out mapa.webp|mapa.png] [--pin "#d9342b"] [--src ścieżka-w-HTML] [--no-cache] [--json]
mapimg --lat 52.5348 --lon 17.5826 [--label "<adres do alt>"] [opcje jak wyżej]
stdout: gotowy fragment HTML (<figure> z <a><img> i podpisem © autorzy OpenStreetMap); stderr: jedna linia JSON z wynikiem.`;

const OPTS = {
  lat: { type: 'string' }, lon: { type: 'string' }, zoom: { type: 'string', default: '16' }, size: { type: 'string', default: '1200x600' },
  out: { type: 'string', default: 'mapa.webp' }, pin: { type: 'string', default: DEFAULT_PIN }, label: { type: 'string' }, src: { type: 'string' },
  'no-cache': { type: 'boolean', default: false }, json: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false },
};
const info = (s) => process.stderr.write(`mapimg: ${s}\n`);
const usageErr = (m) => { process.stderr.write(`${m}\n${USAGE}\n`); process.exit(1); };

function num(v, name, min, max) {
  const n = Number(v);
  if (v === undefined || !Number.isFinite(n) || n < min || n > max) usageErr(`--${name}: oczekiwano liczby ${min}..${max}`);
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
  if (!address && !haveCoords) usageErr('podaj adres albo --lat i --lon');
  const ext = path.extname(v.out).toLowerCase().slice(1);
  if (!['webp', 'png'].includes(ext)) usageErr('--out: rozszerzenie .webp albo .png');
  const zoom = Number(v.zoom);
  if (!Number.isInteger(zoom) || zoom < 0 || zoom > 19) usageErr('--zoom: liczba całkowita 0..19');
  const { width, height } = parseSize(v.size);

  const cacheDir = defaultCacheDir();
  const cache = !v['no-cache'];
  let lat, lon, geo = null;
  if (haveCoords) {
    if (v.lat === undefined || v.lon === undefined) usageErr('--lat i --lon podaje się razem');
    lat = num(v.lat, 'lat', -85, 85); lon = num(v.lon, 'lon', -180, 180);
  } else {
    geo = await geocode(address, { cacheDir, cache, log: info });
    lat = geo.lat; lon = geo.lon;
    if (geo.approximate) info(`UWAGA: adres nie znaleziony dokładnie (bez numeru domu), użyto "${geo.query}" (${geo.type}); pinezka wskazuje ulicę/miejscowość, nie budynek`);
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
  if (img.buf.length > MAX_BYTES) info(`UWAGA: ${img.buf.length} B > ${MAX_BYTES} B (${img.format}); użyj .webp albo mniejszego --size`);
  process.stderr.write(JSON.stringify(meta) + '\n');
  process.stdout.write((v.json ? JSON.stringify({ ...meta, html }) : html) + '\n');
  return 0;
}

try { process.exit(await main()); }
catch (e) {
  process.stderr.write(JSON.stringify({ error: e instanceof MapError ? e.message : `błąd narzędzia: ${e.message}` }) + '\n');
  process.exit(e instanceof MapError ? e.code : 2);
}
