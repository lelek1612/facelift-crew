// Language pack for content detection. SITE_LANG = pack name in locales/ (default "en") or a path to a .json file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANGUAGE } from './config.mjs';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'locales');
const name = process.env.SITE_LANG || LANGUAGE;
const file = name.endsWith('.json') ? path.resolve(name) : path.join(DIR, `${name}.json`);
export const L = JSON.parse(fs.readFileSync(file, 'utf8'));
