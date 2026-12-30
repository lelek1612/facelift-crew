// The few values Node tools need from config.toml (string values only); Python tools use lib/config.py.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = process.env.FACELIFT_CONFIG || fileURLToPath(new URL('../config.toml', import.meta.url));
const values = {};
let section = '';
for (const line of fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n') : []) {
  const s = line.match(/^\s*\[([\w.]+)\]/);
  if (s) { section = s[1] + '.'; continue; }
  const kv = line.match(/^\s*(\w+)\s*=\s*"([^"]*)"/);
  if (kv && kv[2]) values[section + kv[1]] = kv[2];
}
export const LANGUAGE = values.language || 'en';
export const SENDER_EMAIL = values['sender.email'] || 'contact@example.com';
