#!/usr/bin/env node
// Obserwacja na żywo dla wariantu b: node live-check.mjs <url>. Wypisuje {"obserwacja": "...|null"}; jedyna podstawa: potwierdzony scroll w bok przy 390 px (próg 20 px), sam https/cert to null.
// Wypisuje też https_problem (cert_domena|cert_wygasl|brak_redirect|null) dla akapitu z ofertą naprawy w mailu v3; inny błąd certyfikatu = null (bez zgadywania).
// Reużywa scout (te same pomiary co przy v4). Błąd/niepewny pomiar (null) = brak obserwacji.
import { checkUrl, launchBrowser } from '../scout/lib.mjs';
const scrollMin = 20;
const browser = await launchBrowser();
try {
  const i = await checkUrl(process.argv[2], { browser });
  const obs = !i.alive ? null
    : i.h_scroll === true && i.scrollWidth - 390 >= scrollMin ? 'na telefonie trzeba ją przesuwać na boki' : null;
  const problem = !i.alive ? null : i.tls_error === 'ERR_TLS_CERT_ALTNAME_INVALID' ? 'cert_domena' : i.tls_error === 'CERT_HAS_EXPIRED' ? 'cert_wygasl'
    : !i.tls_error && i.redirect_to_https === false ? 'brak_redirect' : null;
  console.log(JSON.stringify({ obserwacja: obs, https_problem: problem, host: new URL(process.argv[2]).hostname, scrollWidth: i.scrollWidth, redirect_to_https: i.redirect_to_https, tls_error: i.tls_error ?? null }));
} finally { await browser.close(); }
