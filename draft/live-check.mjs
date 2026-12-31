#!/usr/bin/env node
// Live observation for variant b: node live-check.mjs <url>. Prints {"observation": "...|null"}; the only basis: confirmed horizontal scroll at 390 px (20 px threshold), https/cert alone is null.
// Also prints https_problem (cert_domain|cert_expired|no_redirect|null) for the fix-offer paragraph in the v3 mail; any other certificate error = null (no guessing).
// Reuses scout (the same measurements as for v4). Error/uncertain measurement (null) = no observation.
import { checkUrl, launchBrowser } from '../scout/lib.mjs';
const scrollMin = 20;
const browser = await launchBrowser();
try {
  const i = await checkUrl(process.argv[2], { browser });
  const obs = !i.alive ? null
    : i.h_scroll === true && i.scrollWidth - 390 >= scrollMin ? 'on a phone you have to scroll it sideways' : null;
  const problem = !i.alive ? null : i.tls_error === 'ERR_TLS_CERT_ALTNAME_INVALID' ? 'cert_domain' : i.tls_error === 'CERT_HAS_EXPIRED' ? 'cert_expired'
    : !i.tls_error && i.redirect_to_https === false ? 'no_redirect' : null;
  console.log(JSON.stringify({ observation: obs, https_problem: problem, host: i.final_url ? new URL(i.final_url).host : null, scrollWidth: i.scrollWidth, redirect_to_https: i.redirect_to_https, tls_error: i.tls_error ?? null }));
} finally { await browser.close(); }
