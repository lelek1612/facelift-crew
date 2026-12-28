// Language packs: node scout/locale.test.mjs (runs itself once per language; no network, no browser).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const lang = process.env.SITE_LANG;
if (!lang) {
  let failed = 0;
  for (const l of ['en', 'pl']) failed |= spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, SITE_LANG: l }, stdio: 'inherit' }).status;
  process.exit(failed);
}

const { L } = await import('../lib/locale.mjs');
const { extractEmails, extractPhone, findContactLinks } = await import('./lib.mjs');
const { addressQueries, buildHtml } = await import('../mapimg/lib.mjs');

const sample = {
  en: { mail: 'office (at) firm (dot) test', phone: 'Call (212) 555-0134', phoneOut: '2125550134', link: '<a href="/about-us">About us</a>', path: '/about-us' },
  pl: { mail: 'biuro (małpa) firma (kropka) test', phone: 'Zadzwoń 600 100 200', phoneOut: '+48 600 100 200', link: '<a href="/o-nas">O nas</a>', path: '/o-nas' },
}[lang];

assert.equal(extractEmails(`<p>${sample.mail}</p>`).length, 1, 'obfuscated e-mail');
assert.equal(extractPhone(`<p>${sample.phone}</p>`), sample.phoneOut);
assert.equal(new URL(findContactLinks(sample.link, 'https://firm.test/')[0].url).pathname, sample.path);
assert.ok(addressQueries('ul. Test 1, Town').includes('Test 1, Town') === (lang === 'pl'), 'street prefix');
const html = buildHtml({ lat: 1, lon: 1, zoom: 16, label: 'x', src: 'm.webp', width: 1, height: 1 });
assert.ok(html.includes(L.mapCredit) && html.includes(L.mapAlt));
assert.match(`${L.footerPhrases[1]} Acme. ${L.footerPhrases[2]}`, new RegExp(L.footerNamePattern));
console.log(`${lang} ok`);
