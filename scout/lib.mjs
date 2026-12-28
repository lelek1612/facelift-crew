// tools/scout: logika bez modelu. Tylko stdlib Node; przeglądarka (tylko --mobile) z playwright-core z tools/check.
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CONTACT_EMAIL = 'contact@example.com';
export const UA = `local-web-scout/1.0 (${CONTACT_EMAIL})`;
const BROWSER_UA = `Mozilla/5.0 (compatible; local-web-scout/1.0; +mailto:${CONTACT_EMAIL})`;
export const DNC_PATH = process.env.SCOUT_DNC || path.resolve(HERE, '../../do-not-contact.csv');
export const CACHE_DIR = process.env.SCOUT_CACHE_DIR || path.join(HERE, '.cache');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────────────────────── kategorie ─────────────────────────
// Selektor: 'klucz=wartość', { tag: 'klucz=wartość' | 'klucz', name: 'regex po nazwie' }.
// Warianty z nazwą łapią firmy bez trafnego tagu, ale tylko z tagiem=wartość (regex po samym kluczu przekracza 60 s na mirrorach).
const TYRE_NAME = 'wulkaniz|opon[yaie]|ogumieni';
export const CATEGORIES = {
  wulkanizacja: ['shop=tyres', 'craft=tyres', { tag: 'shop=car_repair', name: TYRE_NAME }],
  hydraulik: ['craft=plumber'],
  elektryk: ['craft=electrician'],
  fryzjer: ['shop=hairdresser'],
  kosmetyczka: ['shop=beauty'],
  stolarz: ['craft=carpenter', 'craft=joiner', 'craft=cabinet_maker'],
  blacharz: [{ tag: 'shop=car_repair', name: 'blach' }, { tag: 'craft=metal_construction', name: 'blach' }],
  lakiernik: ['craft=car_painter', { tag: 'shop=car_repair', name: 'lakier' }],
  malarz: ['craft=painter'],
  dekarz: ['craft=roofer'],
  murarz: ['craft=builder'],
  glazurnik: ['craft=tiler'],
  tynkarz: ['craft=plasterer'],
  slusarz: ['craft=locksmith', 'craft=metal_construction'],
  szklarz: ['craft=glaziery'],
  okna: ['craft=window_construction'],
  klimatyzacja: ['craft=hvac'],
  kominiarz: ['craft=chimney_sweeper'],
  ogrodnik: ['craft=gardener'],
  tapicer: ['craft=upholsterer'],
  krawiec: ['craft=tailor'],
  szewc: ['craft=shoemaker', 'shop=shoe_repair'],
  zegarmistrz: ['craft=watchmaker'],
  fotograf: ['craft=photographer'],
  mechanik: ['shop=car_repair'],
  myjnia: ['amenity=car_wash'],
  autokomis: ['shop=car'],
  czesci_samochodowe: ['shop=car_parts'],
  szkola_jazdy: ['amenity=driving_school'],
  ksiegowy: ['office=accountant'],
  adwokat: ['office=lawyer'],
  dentysta: ['amenity=dentist'],
  weterynarz: ['amenity=veterinary'],
  optyk: ['shop=optician'],
  kwiaciarnia: ['shop=florist'],
  piekarnia: ['shop=bakery'],
  cukiernia: ['shop=pastry'],
  rzeznik: ['shop=butcher'],
  pralnia: ['shop=dry_cleaning', 'shop=laundry'],
  masaz: ['shop=massage'],
  silownia: ['leisure=fitness_centre'],
  pogrzebowy: ['shop=funeral_directors'],
  restauracja: ['amenity=restaurant'],
  hotel: ['tourism=hotel', 'tourism=guest_house'],
};
const CATEGORY_ALIASES = { 'wulkanizator': 'wulkanizacja', 'wulkanizacje': 'wulkanizacja', 'hydraulicy': 'hydraulik', 'elektryka': 'elektryk', 'fryzjerzy': 'fryzjer', 'stolarka': 'stolarz', 'blacharstwo': 'blacharz', 'lakiernictwo': 'lakiernik', 'ślusarz': 'slusarz', 'ksiegowa': 'ksiegowy', 'księgowy': 'ksiegowy', 'rzeźnik': 'rzeznik', 'szkoła_jazdy': 'szkola_jazdy', 'siłownia': 'silownia', 'masaż': 'masaz', 'części_samochodowe': 'czesci_samochodowe' };

export function resolveCategory(name) {
  const k = String(name || '').toLowerCase().trim().replace(/\s+/g, '_');
  const key = CATEGORIES[k] ? k : CATEGORY_ALIASES[k];
  return key ? { key, selectors: CATEGORIES[key] } : null;
}
export function describeSelector(s) { return typeof s === 'string' ? s : `${s.tag} + nazwa~${s.name}`; }

function selectorToOverpass(s, around) {
  const { tag, name } = typeof s === 'string' ? { tag: s } : s;
  const [k, v] = tag.split('=');
  const nameFilter = name ? `["name"~"${name}",i]` : '["name"]';
  return `nwr["${k}"${v === undefined ? '' : `="${v}"`}]${nameFilter}${around};`;
}

// ───────────────────────── geometria ─────────────────────────
export function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371.0088, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// ───────────────────────── HTTP (bez zależności) ─────────────────────────
// Jedno żądanie, bez podążania za przekierowaniami. headersOnly: zwraca po nagłówkach.
export function httpGet(urlStr, { insecure = false, timeout = 15000, maxBytes = 2_000_000, headersOnly = false, headers = {}, method = 'GET', body = null } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(urlStr); } catch (e) { return reject(Object.assign(new Error('bad url'), { code: 'EBADURL' })); }
    const lib = u.protocol === 'https:' ? https : http;
    const t0 = Date.now();
    const req = lib.request(u, {
      method,
      rejectUnauthorized: !insecure,
      headers: { 'user-agent': BROWSER_UA, accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'accept-language': 'pl,en;q=0.5', 'accept-encoding': 'gzip, deflate, br', ...headers },
    }, (res) => {
      const base = { status: res.statusCode, headers: res.headers, url: urlStr };
      if (headersOnly) { res.destroy(); clearTimeout(timer); return resolve({ ...base, body: Buffer.alloc(0), truncated: false, ms: Date.now() - t0 }); }
      let stream = res;
      const enc = String(res.headers['content-encoding'] || '').toLowerCase();
      try {
        if (enc === 'gzip' || enc === 'x-gzip') stream = res.pipe(zlib.createGunzip());
        else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
        else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
      } catch (e) { clearTimeout(timer); return reject(e); }
      const chunks = []; let size = 0, truncated = false, done = false;
      const finish = () => { if (done) return; done = true; clearTimeout(timer); resolve({ ...base, body: Buffer.concat(chunks), truncated, ms: Date.now() - t0 }); };
      stream.on('data', (c) => {
        if (done) return;
        size += c.length; chunks.push(c);
        if (size > maxBytes) { truncated = true; req.destroy(); finish(); }
      });
      stream.on('end', finish);
      stream.on('error', (e) => { if (!done) { done = true; clearTimeout(timer); reject(e); } });
      res.on('aborted', () => { if (!done) finish(); });
    });
    const timer = setTimeout(() => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), timeout);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    if (body) req.write(body);
    req.end();
  });
}

function errCode(e) { return (e && (e.code || (e.cause && e.cause.code))) || String(e && e.message || e).slice(0, 60); }
const TLS_ERRORS = new Set(['CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_NOT_YET_VALID', 'ERR_SSL_WRONG_VERSION_NUMBER', 'ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR', 'EPROTO']);

function decodeBody(res) {
  let cs = (/charset=([\w-]+)/i.exec(res.headers['content-type'] || '') || [])[1];
  if (!cs) cs = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(res.body.subarray(0, 4096).toString('latin1')) || [])[1];
  try { return new TextDecoder(cs || 'utf-8').decode(res.body); } catch { return res.body.toString('utf8'); }
}

// Podąża za przekierowaniami ręcznie, żeby widzieć łańcuch (https/http).
async function followChain(startUrl, opts) {
  let url = startUrl; const chain = [url];
  for (let i = 0; i < 8; i++) {
    const res = await httpGet(url, opts);
    if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location) {
      url = new URL(res.headers.location, url).href; chain.push(url);
      continue;
    }
    return { res, url, chain };
  }
  throw Object.assign(new Error('too many redirects'), { code: 'EREDIRECTLOOP' });
}

// ───────────────────────── parsowanie HTML ─────────────────────────
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '©' };
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return ENT[e.toLowerCase()] ?? m;
  });
}
function metaTags(html) {
  const out = [];
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = {};
    for (const a of m[0].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4];
    out.push(attrs);
  }
  return out;
}
export function visibleText(html) {
  return decodeEntities(html.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
}

const CMS_HINTS = [
  [/wp-content\/|wp-includes\/|wp-json/i, 'WordPress'], [/wixstatic\.com|wix\.com\/|X-Wix/i, 'Wix'], [/cdn\.shopify\.com/i, 'Shopify'],
  [/\/media\/jui\/|\/media\/system\/js\/|com_content/i, 'Joomla'], [/Drupal\.settings|\/sites\/default\/files/i, 'Drupal'],
  [/webwave\.me/i, 'WebWave'], [/squarespace/i, 'Squarespace'], [/prestashop/i, 'PrestaShop'], [/idosell|iai-shop/i, 'IdoSell'],
  [/\/_next\/static\//i, 'Next.js'], [/cdn\.jsdelivr\.net\/npm\/bootstrap|bootstrap(\.min)?\.css/i, null],
];
export function detectCms(generator, html) {
  if (generator) { const fam = /(wordpress|joomla|drupal|wix|prestashop|webwave|squarespace|shopify|typo3|magento|opencart|frontpage|microsoft word|webflow|elementor)/i.exec(generator); if (fam) return fam[1]; }
  for (const [re, name] of CMS_HINTS) if (name && re.test(html)) return name;
  return generator ? generator.split(/[\s0-9]/)[0] : null;
}
// Zwraca powód albo null.
export function outdatedReason(generator, html) {
  const g = generator || '';
  if (/FrontPage|Microsoft Word|Microsoft Publisher|NetObjects|PageMill|Dreamweaver [1-8]\b/i.test(g)) return `generator przestarzały: ${g}`;
  let m;
  if ((m = /Joomla!?\s*(\d+)(?:\.(\d+))?/i.exec(g)) && +m[1] <= 3) return `Joomla ${m[1]}.x (wycofana)`;
  if ((m = /Drupal\s*(\d+)/i.exec(g)) && +m[1] <= 7) return `Drupal ${m[1]} (wycofany)`;
  if ((m = /WordPress\s*(\d+)(?:\.(\d+))?/i.exec(g)) && +m[1] < 6) return `WordPress ${m[1]}.${m[2] ?? 0} (stary)`;
  if ((m = /PrestaShop\s*(\d+)\.(\d+)/i.exec(g)) && (+m[1] < 1 || (+m[1] === 1 && +m[2] <= 6))) return `PrestaShop ${m[1]}.${m[2]} (stary)`;
  if ((m = /Magento\s*(\d+)/i.exec(g)) && +m[1] < 2) return 'Magento 1 (wycofany)';
  return null;
}
export function legacyHtmlReason(html) {
  const hits = [];
  if (/<frameset\b/i.test(html)) hits.push('frameset');
  if (/<marquee\b|<blink\b/i.test(html)) hits.push('marquee/blink');
  if (/\.swf\b|<object[^>]+flash/i.test(html)) hits.push('Flash');
  if ((html.match(/<font\b/gi) || []).length >= 3) hits.push('<font>');
  if (/<center\b/i.test(html) && (html.match(/<table\b/gi) || []).length >= 5) hits.push('układ tabelami');
  return hits.length ? `przestarzały HTML (${hits.join(', ')})` : null;
}

// Strona główna bez treści w surowym HTML: skrypty + (bardzo mało tekstu albo pusty kontener root/app/__next).
export function looksLikeSpa(html) {
  if (!/<script\b/i.test(html)) return false;
  const text = visibleText(html.replace(/<head\b[\s\S]*?<\/head>/i, ' ')).trim();
  const emptyRoot = /<(div|main|section)\b[^>]*\bid=["'](?:root|app|__next|__nuxt|___gatsby)["'][^>]*>\s*<\/\1>/i.test(html);
  return text.length < 40 || (emptyRoot && text.length < 200);
}

export function extractCopyrightYear(html, maxYear = new Date().getFullYear() + 1) {
  const text = visibleText(html);
  const years = [];
  const reA = /(?:©|\(c\)|copyright|prawa\s+zastrzeżone|all\s+rights\s+reserved)[^0-9]{0,40}?((?:19|20)\d{2})(?:\s*[-–—,/]\s*((?:19|20)\d{2}))?/gi;
  for (const m of text.matchAll(reA)) years.push(+(m[2] || m[1]));
  const reB = /((?:19|20)\d{2})(?:\s*[-–—]\s*((?:19|20)\d{2}))?\s*(?:©|\(c\))/gi;
  for (const m of text.matchAll(reB)) years.push(+(m[2] || m[1]));
  const ok = years.filter((y) => y >= 1995 && y <= maxYear);
  return ok.length ? Math.max(...ok) : null;
}

const JUNK_MAIL = /\.(png|jpe?g|gif|svg|webp|css|js|woff2?|ico)$|^(?:u00|x)\d|example\.|sentry|wixpress|domain\.|yourdomain|twoja|email\.com$|@2x/i;
function cfDecode(hex) { try { const k = parseInt(hex.slice(0, 2), 16); let o = ''; for (let i = 2; i < hex.length; i += 2) o += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ k); return o; } catch { return ''; } }
export function extractEmails(html) {
  const found = new Set();
  const push = (s) => { s = decodeEntities(s || '').trim().toLowerCase().replace(/^mailto:/, '').replace(/[?&].*$/, '').replace(/[.,;:)\]]+$/, ''); if (/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(s) && !JUNK_MAIL.test(s)) found.add(s); };
  for (const m of html.matchAll(/mailto:([^"'\s>]+)/gi)) push(decodeURIComponent(m[1].replace(/%(?![0-9a-f]{2})/gi, '')));
  for (const m of html.matchAll(/data-cfemail=["']([0-9a-f]+)["']/gi)) push(cfDecode(m[1]));
  const text = visibleText(html).replace(/\s*[\[({]\s*(?:at|małpa|malpa)\s*[\])}]\s*/gi, '@').replace(/(?<=[\p{L}\d])\s+(?:małpa|malpa)\s+(?=[\p{L}\d])/giu, '@').replace(/\s*[\[({]\s*(?:dot|kropka)\s*[\])}]\s*/gi, '.');
  for (const m of text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g)) push(m[0]);
  return [...found];
}
export function extractPhone(html) {
  const norm = (d) => { d = d.replace(/\D/g, ''); if (d.startsWith('0048')) d = d.slice(2); if (d.length === 9) d = '48' + d; if (d.length === 11 && d.startsWith('48')) return `+48 ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}`; return d.length >= 9 ? `+${d}` : null; };
  for (const m of html.matchAll(/href=["']tel:([^"']+)["']/gi)) { const p = norm(decodeURIComponent(m[1])); if (p) return p; }
  const text = visibleText(html);
  const re = /(?<![\d-])(?:(?:\+|00)48[\s-]?)?(?:\d{3}[\s-]\d{3}[\s-]\d{3}|\d{2}[\s-]\d{3}[\s-]\d{2}[\s-]\d{2}|\d{9})(?![\d-])/g;
  for (const m of text.matchAll(re)) { const p = norm(m[0]); if (p) return p; }
  return null;
}
// Linki z tej samej domeny do podstron z danymi firmy: kontakt/contact najpierw, potem o nas/firma/impressum, na końcu polityka prywatności.
const CONTACT_TEXT = /kontakt|contact|(?<![\p{L}])o nas(?![\p{L}])|o firmie|dane firmy|impressum|polityka prywatno/iu;
const CONTACT_HREF = /kontakt|contact|impressum|(?<![a-z])o[-_]nas|(?<![a-z])o[-_]firmie|dane[-_]firmy|polityka[-_]?prywatno/i;
const SKIP_EXT = /\.(?:pdf|docx?|xlsx?|zip|rar|jpe?g|png|gif|webp|svg|mp4)$/i;
const contactRank = (t) => (/kontakt|contact/i.test(t) ? 0 : /polityka/i.test(t) ? 2 : 1);
export function findContactLinks(html, base) {
  const baseHost = hostOf(base), baseHref = new URL(base).href, out = [], seen = new Set();
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u, path;
    try { u = new URL(decodeEntities(m[1]).trim(), base); path = decodeURIComponent(u.pathname); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || !sameSite(hostOf(u.href), baseHost) || SKIP_EXT.test(path)) continue;
    const text = visibleText(m[2]).trim();
    if (!(CONTACT_HREF.test(path) || (text.length <= 40 && CONTACT_TEXT.test(text)))) continue;
    if (seen.has(u.href) || u.href === baseHref) continue;
    seen.add(u.href); out.push({ url: u.href, rank: contactRank(`${path} ${text}`), i: out.length });
  }
  return out.sort((a, b) => a.rank - b.rank || a.i - b.i).map(({ url, rank }) => ({ url, rank }));
}

// ───────────────────────── URL / domeny ─────────────────────────
export function normalizeUrl(raw) {
  let s = String(raw || '').trim().split(/[;\s]/)[0];
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s.replace(/^\/\//, '');
  try { const u = new URL(s); if (!/^https?:$/.test(u.protocol) || !(u.hostname.includes('.') || u.hostname === 'localhost')) return null; return u.href; } catch { return null; }
}
export const hostOf = (url) => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };
const sameSite = (a, b) => !!a && !!b && (a === b || a.endsWith('.' + b) || b.endsWith('.' + a));

const DIRECTORY_DOMAINS = ['facebook.com', 'fb.com', 'fb.me', 'instagram.com', 'linkedin.com', 'twitter.com', 'x.com', 'youtube.com', 'tiktok.com', 'booksy.com', 'panoramafirm.pl', 'oponeo.pl', 'oponeo.com', 'olx.pl', 'pkt.pl', 'aleo.com', 'cylex.pl', 'cylex-polska.pl', 'yelp.com', 'google.com', 'goo.gl', 'g.page', 'business.site', 'gowork.pl', 'zumi.pl', 'firmy.net', 'oferteo.pl', 'fixly.pl', 'znanylekarz.pl', 'znanyfachowiec.pl', 'otomoto.pl', 'allegro.pl', 'ceneo.pl', 'gumtree.pl', 'yellowpages.pl', 'mapcarta.com', 'tripadvisor.com', 'tripadvisor.com.pl', 'linktr.ee', 'sites.google.com', 'targeo.pl', 'biznesfinder.pl'];
export function isDirectoryHost(host) { return !!host && DIRECTORY_DOMAINS.some((d) => host === d || host.endsWith('.' + d)); }

// ───────────────────────── do-not-contact ─────────────────────────
function parseCsvLine(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',' || c === ';') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur); return out;
}
let dncCache = null;
export function loadDnc(file = DNC_PATH) {
  if (dncCache && dncCache.file === file) return dncCache.entries;
  let entries = [];
  try {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'));
    entries = lines.map((l) => parseCsvLine(l)[0].trim().toLowerCase()).filter((e) => e && e !== 'email' && e !== 'domena');
  } catch (e) { if (e.code !== 'ENOENT') throw e; process.stderr.write(`scout: brak pliku ${file}; in_do_not_contact=false dla wszystkich\n`); }
  dncCache = { file, entries }; return entries;
}
// Dopasowanie: adres e-mail, domena z adresu albo domena strony (wpis "x.pl", "@x.pl" lub "ktoś@x.pl").
export function dncMatch({ host, emails = [] }, entries = loadDnc()) {
  for (const e of entries) {
    if (e.includes('@') && !e.startsWith('@')) { if (emails.includes(e)) return e; continue; }
    const dom = e.replace(/^@/, '').replace(/^www\./, '');
    if (sameSite(host, dom)) return e;
    if (emails.some((m) => sameSite(m.split('@')[1], dom))) return e;
  }
  return null;
}

// ───────────────────────── ocena słabości ─────────────────────────
export function scoreSite(i, now = new Date()) {
  const reasons = []; let score = 0;
  const add = (n, r) => { score += n; reasons.push(r); };
  const year = now.getFullYear();
  if (!i.alive) return { weakness_score: 10, reasons: [`strona nie odpowiada (${i.error})`] };
  if (i.http_code >= 400 && ![401, 403, 429, 999].includes(i.http_code)) add(6, `HTTP ${i.http_code} na stronie głównej`);
  else if (i.http_code >= 400) reasons.push(`HTTP ${i.http_code} (możliwa blokada botów, ocena niepełna)`);
  if (i.tls_error) add(3, `certyfikat HTTPS nieprawidłowy (${i.tls_error})`);
  else if (!i.https) add(3, 'brak HTTPS');
  else if (i.redirect_to_https === false) add(1, 'http nie przekierowuje na https');
  if (i.viewport === false && i.http_code < 400) add(3, 'brak meta viewport');
  if (i.copyright_year) { const age = year - i.copyright_year; if (age >= 5) add(2, `stopka © ${i.copyright_year}`); else if (age >= 2) add(1, `stopka © ${i.copyright_year}`); }
  if (i.outdated_reason) add(2, i.outdated_reason);
  if (i.legacy_html) add(1, i.legacy_html);
  if (i.render_error) reasons.push(`strona w JS (SPA), render nieudany (${i.render_error}); kontakt niesprawdzony`);
  else if (i.http_code < 400 && !(i.emails && i.emails.length) && !i.phone) add(2, i.pages_checked > 1 ? `brak kontaktu (e-mail ani telefon) na stronie głównej i podstronach (${i.pages_checked} str.)` : 'brak kontaktu (e-mail ani telefon) na stronie');
  if (i.last_modified) { const t = Date.parse(i.last_modified); if (t && (now - t) / (365.25 * 864e5) > 3) add(1, `Last-Modified ${i.last_modified.slice(0, 16)}`); }
  if (i.http_code < 400 && i.viewport !== undefined && !i.title) add(1, 'brak <title>');
  if (i.response_ms > 4000) add(1, `wolna odpowiedź ${i.response_ms} ms`);
  if (i.h_scroll === true) add(i.overflow_px <= 20 ? 1 : 3, `poziomy scroll na 390 px (scrollWidth ${i.scrollWidth}, +${i.overflow_px} px)`);
  return { weakness_score: Math.min(10, score), reasons };
}

// ───────────────────────── check ─────────────────────────
export async function checkUrl(input, { browser = null, getBrowser = null, now = new Date() } = {}) {
  const url = normalizeUrl(input);
  if (!url) return { input, alive: false, error: 'nieprawidłowy URL', weakness_score: null, reasons: [] };
  const host = hostOf(url);
  const base = { input };
  if (isDirectoryHost(host)) {
    return { ...base, final_url: url, host, is_directory: true, pages_checked: 0, in_do_not_contact: !!dncMatch({ host, emails: [] }), weakness_score: null, reasons: ['katalog/portal/social, nie własna strona'] };
  }
  const explicitHttp = /^http:\/\//i.test(String(input).trim());
  const startUrl = explicitHttp ? url.replace(/^https:/i, 'http:') : url;
  let chain, res, finalUrl, tlsError = null, error = null;
  const tryFetch = async (u, insecure) => followChain(u, { insecure });
  try {
    ({ res, url: finalUrl, chain } = await tryFetch(startUrl, false));
  } catch (e) {
    const code = errCode(e);
    if (TLS_ERRORS.has(code) && startUrl.startsWith('https:')) {
      tlsError = code;
      try { ({ res, url: finalUrl, chain } = await tryFetch(startUrl, true)); } catch (e2) { error = errCode(e2); }
    } else if (!explicitHttp && startUrl.startsWith('https:') && !['ENOTFOUND', 'EAI_AGAIN'].includes(code)) {
      // HTTPS nie działa (np. port 443 zamknięty) — spróbuj http, to też wynik.
      try { ({ res, url: finalUrl, chain } = await tryFetch(startUrl.replace(/^https:/, 'http:'), false)); } catch (e2) { error = errCode(e2); }
    } else error = code;
  }
  if (!res) {
    return { ...base, final_url: null, host, alive: false, error, http_code: null, https: false, is_directory: false, pages_checked: 0, in_do_not_contact: !!dncMatch({ host, emails: [] }), ...scoreSite({ alive: false, error }, now) };
  }
  const html = decodeBody(res);
  const finalHost = hostOf(finalUrl) || host;
  const finalHttps = finalUrl.startsWith('https:');
  // przekierowanie z http na https
  let redirectToHttps = null;
  if (explicitHttp) redirectToHttps = finalHttps;
  else if (finalHttps) {
    try { const p = await followChain(`http://${new URL(finalUrl).host}/`, { headersOnly: true, timeout: 8000 }); redirectToHttps = p.url.startsWith('https:') ? true : (p.res.status < 400 ? false : null); } catch { redirectToHttps = null; }
  } else redirectToHttps = false;

  // Strona główna to 1 z max. 4 stron na firmę; podstrony tylko gdy brak e-maila albo żadnego z domeny strony.
  // Gdy główna wygląda na SPA, wszystkie strony (też podstrony) bierzemy z wyrenderowanego DOM w Chromium.
  const MAX_PAGES = 4;
  const emailSource = new Map(); let phoneSource = null, contactPage = null, pagesChecked = 1;
  const addEmails = (list, src) => { for (const a of list) if (!emailSource.has(a)) emailSource.set(a, src); };
  const isOwn = (a) => sameSite(a.split('@')[1], finalHost) || sameSite(a.split('@')[1], host);
  const spa = res.status < 400 && looksLikeSpa(html);
  let rendered = false, renderError = null, homeHtml = html, renderBrowser = null;
  if (spa) {
    try {
      renderBrowser = browser || (getBrowser ? await getBrowser() : null);
      if (!renderBrowser) throw new Error('brak przeglądarki');
      homeHtml = (await renderPage(renderBrowser, finalUrl)).html; rendered = true;
    } catch (e) { renderError = String(e.message).split('\n')[0].slice(0, 100); }
  }
  addEmails(extractEmails(homeHtml), finalUrl);
  let phone = extractPhone(homeHtml); if (phone) phoneSource = finalUrl;
  if (![...emailSource.keys()].some(isOwn) && res.status < 400) {
    const links = findContactLinks(homeHtml, finalUrl);
    const origin = new URL(finalUrl).origin;
    const targets = (links.length ? links : ['/kontakt', '/kontakt/', '/contact'].map((p) => ({ url: origin + p, rank: 0 }))).slice(0, MAX_PAGES - 1);
    for (const t of targets) {
      if ([...emailSource.keys()].some(isOwn)) break;
      try {
        pagesChecked++;
        let h2, u2;
        if (rendered) {
          // Hosting SPA często zwraca 404 + powłokę aplikacji dla tras klienta, więc o stronie decyduje wyrenderowana treść, nie status.
          const pg = await renderPage(renderBrowser, t.url); h2 = pg.html; u2 = pg.url;
          if (u2.replace(/\/$/, '') === t.url.replace(/\/$/, '')) u2 = t.url;
          if (visibleText(h2).trim().length < 40 || !sameSite(hostOf(u2), finalHost) || u2 === finalUrl) continue;
        } else {
          const { res: r2, url: u } = await followChain(t.url, { insecure: !!tlsError, timeout: 10000 });
          if (r2.status >= 400 || !sameSite(hostOf(u), finalHost) || u === finalUrl) continue;
          h2 = decodeBody(r2); u2 = u;
        }
        if (t.rank === 0 && !contactPage) contactPage = u2;
        addEmails(extractEmails(h2), u2);
        if (!phone) { phone = extractPhone(h2); if (phone) phoneSource = u2; }
      } catch {}
    }
  }
  const emails = [...emailSource.keys()];
  const generator = (metaTags(html).find((m) => (m.name || '').toLowerCase() === 'generator') || {}).content;
  const cms = detectCms(generator, html);
  const titleM = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const info = {
    ...base, final_url: finalUrl, host: finalHost, alive: true, http_code: res.status, https: finalHttps && !tlsError,
    redirect_to_https: redirectToHttps, ...(tlsError ? { tls_error: tlsError } : {}),
    title: titleM ? decodeEntities(titleM[1]).replace(/\s+/g, ' ').trim().slice(0, 120) || null : null,
    viewport: metaTags(html).some((m) => (m.name || '').toLowerCase() === 'viewport'),
    generator: generator ? decodeEntities(generator).slice(0, 80) : (cms ? `${cms} (heurystyka)` : null),
    cms,
    copyright_year: extractCopyrightYear(homeHtml, now.getFullYear() + 1),
    last_modified: res.headers['last-modified'] || null,
    page_kb: Math.round(res.body.length / 102.4) / 10,
    ...(res.truncated ? { truncated: true } : {}),
    response_ms: res.ms,
    emails: emails.map((a) => ({ address: a, own_domain: isOwn(a), source: emailSource.get(a) })).sort((a, b) => b.own_domain - a.own_domain).slice(0, 5),
    phone, phone_source: phoneSource, contact_page: contactPage, pages_checked: pagesChecked,
    spa, rendered, ...(renderError ? { render_error: renderError } : {}),
    outdated_reason: outdatedReason(generator, html), legacy_html: legacyHtmlReason(html),
  };
  info.in_do_not_contact = !!dncMatch({ host: finalHost, emails }) || !!dncMatch({ host, emails });
  info.is_directory = isDirectoryHost(finalHost);
  if (info.is_directory) { info.weakness_score = null; info.reasons = ['przekierowanie na katalog/social, nie własna strona']; return info; }
  if (browser && res.status < 400) Object.assign(info, await mobileProbe(browser, finalUrl));
  else if (browser) Object.assign(info, { h_scroll: null, scrollWidth: null });
  Object.assign(info, scoreSite(info, now));
  return info;
}

// ───────────────────────── mobile (chromium) ─────────────────────────
export async function launchBrowser() {
  let pw;
  const tryReq = (p) => { try { return createRequire(p)('playwright-core'); } catch { return null; } };
  pw = tryReq(path.join(HERE, 'package.json')) || tryReq(path.join(HERE, '../check/package.json'));
  if (!pw) throw new Error('brak playwright-core: uruchom npm ci w tools/check (jednorazowo, wymaga internetu)');
  return pw.chromium.launch({ args: ['--no-sandbox'] });
}
// Prawdziwy telefon (iPhone 13): bez UA/isMobile/hasTouch Wix i Webnode serwują układ desktopowy i dają fałszywy scroll.
const PHONE = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1', isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
export async function mobileProbe(browser, url, width = 390) {
  // Arkusz CSS, który się nie wczytał, daje stronę bez stylów (fałszywe, szerokie scrollWidth): powtarzamy raz, potem null zamiast zgadywania.
  let r;
  for (let i = 0; i < 2; i++) { r = await mobileProbeOnce(browser, url, width); if (!r.css_failed) break; }
  if (r.css_failed) return { h_scroll: null, scrollWidth: null, mobile_error: 'arkusz CSS się nie wczytał' };
  delete r.css_failed;
  return r;
}
async function mobileProbeOnce(browser, url, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, ignoreHTTPSErrors: true, ...PHONE });
  try {
    const page = await ctx.newPage();
    let cssFailed = false;
    // tylko CSS z tej samej witryny: zewnętrzne (np. Google Fonts) nie zmieniają układu, a bywają blokowane
    const own = (u) => new URL(u).hostname.replace(/^www\./, '') === new URL(url).hostname.replace(/^www\./, '');
    page.on('requestfailed', (q) => { if (q.resourceType() === 'stylesheet' && own(q.url())) cssFailed = true; });
    page.on('response', (x) => { if (x.request().resourceType() === 'stylesheet' && own(x.url()) && x.status() >= 400) cssFailed = true; });
    await page.route('**/*', (r) => (['media', 'websocket'].includes(r.request().resourceType()) ? r.abort() : r.continue()));
    await page.goto(url, { waitUntil: 'load', timeout: 25000 });
    await page.waitForTimeout(700);
    const m = await page.evaluate(() => {
      const de = document.documentElement;
      // realny scroll = viewport da się przesunąć w bok; body.scrollWidth bywa większe, gdy html przycina nadmiar (fałszywy alarm)
      window.scrollTo(100, 0);
      // overflow-x viewportu (html, a gdy visible: body) hidden/clip przepuszcza scrollTo z kodu, ale użytkownik nie przesunie strony
      const vox = getComputedStyle(de).overflowX !== 'visible' ? getComputedStyle(de).overflowX : (document.body ? getComputedStyle(document.body).overflowX : 'visible');
      const real = window.scrollX > 0 && vox !== 'hidden' && vox !== 'clip', sw = de.scrollWidth, cw = de.clientWidth;
      window.scrollTo(0, 0);
      let culprit = null;
      if (real) for (const el of document.querySelectorAll('body *')) { const b = el.getBoundingClientRect(); if (b.width > 0 && b.right > cw + 1) { culprit = el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/)[0] : ''); break; } }
      return { scrollWidth: sw, clientWidth: cw, culprit, real };
    });
    const h = m.real;
    return { css_failed: cssFailed, h_scroll: h, scrollWidth: m.scrollWidth, ...(h ? { overflow_px: m.scrollWidth - m.clientWidth, culprit: m.culprit } : {}) };
  } catch (e) {
    return { h_scroll: null, scrollWidth: null, mobile_error: String(e.message).split('\n')[0].slice(0, 100) };
  } finally { await ctx.close(); }
}

// Zrzuty pierwszego ekranu (1280x800 i 390x844) do outDir; błąd jednego URL-a nie rzuca, tylko daje ok:false.
// shortcut: nazwa pliku = sam host, więc dwa URL-e z tego samego hosta w jednym wywołaniu nadpiszą sobie zrzuty.
export const SHOT_VIEWPORTS = [{ width: 1280, height: 800 }, { width: 390, height: 844 }];
export async function shotUrl(browser, raw, outDir, timeout = 20000) {
  const url = normalizeUrl(raw);
  if (!url) return { url: raw, ok: false, files: [], title: null, error: 'nieprawidłowy URL' };
  const base = hostOf(url).replace(/[^a-z0-9.-]/g, '_');
  const files = []; let title = null; let timer;
  const work = (async () => {
    fs.mkdirSync(outDir, { recursive: true });
    for (const vp of SHOT_VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: vp, ignoreHTTPSErrors: true, ...(vp.width < 600 ? PHONE : {}) });
      try {
        const page = await ctx.newPage();
        await page.goto(url, { waitUntil: 'load', timeout });
        await page.waitForTimeout(1500);
        title ??= await page.title();
        const f = path.join(outDir, `${base}-${vp.width}.png`);
        await page.screenshot({ path: f, scale: 'css' });
        files.push(f);
      } finally { await ctx.close().catch(() => {}); }
    }
  })();
  work.catch(() => {});
  try {
    await Promise.race([work, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`timeout ${timeout} ms`)), timeout); })]);
    return { url, ok: true, files, title, error: null };
  } catch (e) { return { url, ok: false, files, title, error: String(e.message).split('\n')[0].slice(0, 200) }; }
  finally { clearTimeout(timer); }
}

// Render strony SPA w Chromium: zwraca DOM po wykonaniu JS (bez klikania; linki z menu są w DOM jako <a>).
const RENDER_TIMEOUT_MS = +(process.env.SCOUT_RENDER_TIMEOUT_MS ?? 10000);
export async function renderPage(browser, url, timeout = RENDER_TIMEOUT_MS) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
  let timer;
  try {
    const page = await ctx.newPage();
    await page.route('**/*', (r) => (['image', 'media', 'font', 'websocket'].includes(r.request().resourceType()) ? r.abort() : r.continue()));
    const work = (async () => {
      const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
      // Czekamy, aż aplikacja wstawi linki albo tekst, potem krótko na dociągnięte dane.
      await page.waitForFunction(() => document.querySelectorAll('a[href]').length > 0 || (document.body && document.body.innerText.trim().length > 40), null, { timeout: Math.min(timeout, 6000) }).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 1500 }).catch(() => {});
      return { html: await page.content(), url: page.url(), status: resp ? resp.status() : 0 };
    })();
    work.catch(() => {});
    return await Promise.race([work, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`render: timeout ${timeout} ms`)), timeout + 2000); })]);
  } finally { clearTimeout(timer); await ctx.close().catch(() => {}); }
}

export async function pool(items, n, fn) {
  const out = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

// ───────────────────────── find (Nominatim + Overpass) ─────────────────────────
export const OVERPASS_MIRRORS = (process.env.SCOUT_OVERPASS_MIRRORS ? process.env.SCOUT_OVERPASS_MIRRORS.split(',') : [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
]);
const BACKOFF_MS = +(process.env.SCOUT_BACKOFF_MS ?? 2000);
const NOMINATIM = process.env.SCOUT_NOMINATIM || 'https://nominatim.openstreetmap.org/search';

function cacheGet(key, ttlMs) {
  try { const f = path.join(CACHE_DIR, key + '.json'); const st = fs.statSync(f); if (Date.now() - st.mtimeMs < ttlMs) return JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
  return null;
}
function cachePut(key, val) { try { fs.mkdirSync(CACHE_DIR, { recursive: true }); fs.writeFileSync(path.join(CACHE_DIR, key + '.json'), JSON.stringify(val)); } catch {} }
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);

export async function geocode(place, { cache = true } = {}) {
  const key = 'geo-' + sha(place.toLowerCase());
  if (cache) { const c = cacheGet(key, 90 * 864e5); if (c) return c; }
  const url = `${NOMINATIM}?q=${encodeURIComponent(place)}&format=jsonv2&limit=1&countrycodes=pl&accept-language=pl`;
  let res;
  try { res = await httpGet(url, { headers: { 'user-agent': UA, accept: 'application/json' }, timeout: 20000 }); }
  catch (e) { throw new ScoutError(`Nominatim niedostępny (${errCode(e)}); podaj --lat i --lon`); }
  if (res.status !== 200) throw new ScoutError(`Nominatim zwrócił HTTP ${res.status}; podaj --lat i --lon`);
  const j = JSON.parse(res.body.toString('utf8'));
  if (!j.length) throw new ScoutError(`Nominatim nie znalazł miejscowości "${place}"; podaj --lat i --lon`);
  const out = { lat: +j[0].lat, lon: +j[0].lon, display: j[0].display_name };
  cachePut(key, out);
  return out;
}

export class ScoutError extends Error {}

export function buildOverpassQuery(selectors, lat, lon, radius) {
  const around = `(around:${radius},${lat},${lon})`;
  const placeAround = `(around:${radius + 3000},${lat},${lon})`;
  return `[out:json][timeout:40];(${selectors.map((s) => selectorToOverpass(s, around)).join('')}node["place"~"^(city|town|village|suburb|hamlet)$"]["name"]${placeAround};);out center tags;`;
}

export async function overpass(query, { cache = true, log = () => {} } = {}) {
  const key = 'op-' + sha(query);
  if (cache) { const c = cacheGet(key, 24 * 3600e3); if (c) { log('cache'); return { data: c, mirror: 'cache' }; } }
  const failures = [];
  const deadline = Date.now() + +(process.env.SCOUT_OVERPASS_BUDGET_MS ?? 300000);
  for (let round = 0; round < 3 && Date.now() < deadline; round++) {
    for (const mirror of OVERPASS_MIRRORS) {
      if (Date.now() >= deadline) break;
      const host = hostOf(mirror) || mirror;
      try {
        const res = await httpGet(mirror, { method: 'POST', body: 'data=' + encodeURIComponent(query), timeout: +(process.env.SCOUT_OVERPASS_TIMEOUT_MS ?? 45000), maxBytes: 30_000_000, headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' } });
        if (res.status !== 200) { failures.push(`${host}: HTTP ${res.status}`); continue; }
        let data; try { data = JSON.parse(res.body.toString('utf8')); } catch { failures.push(`${host}: odpowiedź nie jest JSON`); continue; }
        if (data.remark && /runtime error|timed out|out of memory/i.test(data.remark)) { failures.push(`${host}: ${data.remark.slice(0, 80)}`); continue; }
        if (!Array.isArray(data.elements)) { failures.push(`${host}: brak elements`); continue; }
        cachePut(key, data);
        if (failures.length) log(`mirrory z błędem przed sukcesem: ${failures.join('; ')}`);
        return { data, mirror: host, failures };
      } catch (e) { failures.push(`${host}: ${errCode(e)}`); }
    }
    if (round < 2) await sleep(BACKOFF_MS * 2 ** round);
  }
  throw new ScoutError(`Overpass niedostępny na wszystkich mirrorach (${OVERPASS_MIRRORS.length}, do 3 rund, budżet czasu 300 s). Błędy: ${failures.slice(-OVERPASS_MIRRORS.length * 2).join('; ')}. Spróbuj później; "scout check" działa niezależnie od Overpass.`);
}

const firstOf = (t, ...keys) => { for (const k of keys) if (t[k]) return String(t[k]).split(';')[0].trim(); return null; };
export function elementsToFirms(elements, { lat, lon, radiusKm }) {
  const places = [], firms = [];
  for (const el of elements) {
    const t = el.tags || {};
    const c = el.type === 'node' ? { lat: el.lat, lon: el.lon } : el.center;
    if (!c) continue;
    if (t.place && el.type === 'node' && !t.shop && !t.craft && !t.amenity && !t.office) { places.push({ name: t.name, lat: c.lat, lon: c.lon }); continue; }
    if (!t.name || !(t.shop || t.craft || t.amenity || t.office || t.tourism || t.leisure)) continue;
    firms.push({ el, t, c });
  }
  const out = [];
  for (const { el, t, c } of firms) {
    let city = t['addr:city'] || t['addr:place'] || null;
    if (!city && places.length) { let best = null, bd = Infinity; for (const p of places) { const d = haversineKm(c.lat, c.lon, p.lat, p.lon); if (d < bd) { bd = d; best = p; } } city = best && bd < 15 ? best.name : null; }
    const site = normalizeUrl(firstOf(t, 'website', 'contact:website', 'url', 'contact:url'));
    out.push({
      name: t.name, city, distance_km: Math.round(haversineKm(lat, lon, c.lat, c.lon) * 10) / 10,
      website: site, email: (firstOf(t, 'email', 'contact:email') || '').toLowerCase() || null,
      phone: firstOf(t, 'phone', 'contact:phone', 'contact:mobile', 'mobile'),
      osm_url: `https://www.openstreetmap.org/${el.type}/${el.id}`, _lat: c.lat, _lon: c.lon,
    });
  }
  // duplikaty (ten sam podmiot jako węzeł i obrys): ta sama nazwa w promieniu 150 m
  out.sort((a, b) => a.distance_km - b.distance_km);
  const keep = [];
  for (const f of out) {
    const key = f.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const dup = keep.find((k) => k._key === key && haversineKm(k._lat, k._lon, f._lat, f._lon) < 0.15);
    if (dup) { for (const k of ['website', 'email', 'phone', 'city']) dup[k] = dup[k] || f[k]; continue; }
    keep.push({ ...f, _key: key });
  }
  return keep.filter((f) => f.distance_km <= radiusKm + 0.05).map(({ _key, _lat, _lon, ...f }) => f);
}

export async function findFirms({ category, near, lat, lon, radius = 20000, limit = 30, cache = true, log = () => {} }) {
  const cat = resolveCategory(category);
  if (!cat) throw new ScoutError(`nieznana kategoria "${category}"; zobacz: scout find --list-categories`);
  let center;
  if (lat != null && lon != null) center = { lat: +lat, lon: +lon, display: 'podane --lat/--lon' };
  else { if (!near) throw new ScoutError('podaj --near "<miejscowość>" albo --lat i --lon'); center = await geocode(near, { cache }); }
  const q = buildOverpassQuery(cat.selectors, center.lat, center.lon, radius);
  const { data, mirror } = await overpass(q, { cache, log });
  const all = elementsToFirms(data.elements, { lat: center.lat, lon: center.lon, radiusKm: radius / 1000 });
  return { category: cat.key, center, mirror, total: all.length, firms: all.slice(0, limit) };
}
