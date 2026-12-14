import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
export const assets = ['index.html','styles.css','manifest.webmanifest','icons/icon.svg','icons/icon-192.png','icons/icon-512.png',
  ...['app','activities','model','time','scheduler','scheduler-worker','storage','transfer','timers','pwa'].map(x => `src/${x}.js`)];
const sw = readFileSync('sw.js', 'utf8');
const hash = createHash('sha256');
for (const file of assets) hash.update(file).update(readFileSync(file));
hash.update(sw.replace(/const VERSION = '[^']+';/, 'const VERSION = hash;'));
const version = hash.digest('hex').slice(0, 16), next = sw.replace(/const VERSION = '[^']+';/, `const VERSION = '${version}';`);
if (process.argv.includes('--check')) { if (sw !== next) { console.error('Service worker version is stale. Run node scripts/version.mjs.'); process.exitCode = 1; } }
else writeFileSync('sw.js', next);
