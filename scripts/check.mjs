import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
for (const file of [...readdirSync('src').filter(x => x.endsWith('.js')).map(x => `src/${x}`), 'sw.js']) execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
const manifest = JSON.parse(readFileSync('manifest.webmanifest'));
if (manifest.scope !== './' || manifest.start_url !== './') throw Error('Manifest must remain relative for Pages.');
execFileSync(process.execPath, ['scripts/version.mjs', '--check'], { stdio: 'inherit' });
console.log('Syntax, manifest and offline version checks passed.');
