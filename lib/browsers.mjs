// Import before playwright-core is loaded. Hermes workers may run with a per-profile HOME, where Playwright's default
// browser cache is empty: use the first cache that holds this version's Chromium, else the account's own home (install target).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (!process.env.PLAYWRIGHT_BROWSERS_PATH) {
  let wanted = [];
  try {
    const { browsers } = JSON.parse(fs.readFileSync(new URL('../check/node_modules/playwright-core/browsers.json', import.meta.url)));
    wanted = browsers.filter((b) => /^chromium(-headless-shell)?$/.test(b.name)).map((b) => `${b.name.replace(/-/g, '_')}-${b.revision}`);
  } catch { /* no node_modules yet: the tools report that themselves */ }
  const own = path.join(os.userInfo().homedir, '.cache', 'ms-playwright'); // userInfo ignores $HOME
  const others = [process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), process.env.HERMES_REAL_HOME && path.join(process.env.HERMES_REAL_HOME, '.cache')];
  const caches = [...others.filter(Boolean).map((c) => path.join(c, 'ms-playwright')), own];
  const complete = (c) => wanted.length && wanted.every((d) => fs.existsSync(path.join(c, d, 'INSTALLATION_COMPLETE')));
  process.env.PLAYWRIGHT_BROWSERS_PATH = caches.find(complete) || own;
}
