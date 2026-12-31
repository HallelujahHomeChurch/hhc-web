// Current asset bytes are part of the production CI evidence.
import {createHash} from 'node:crypto';
import {readdirSync, readFileSync, lstatSync} from 'node:fs';
const root = '/app/.next/static';
const manifest = {};
for (const name of readdirSync(root, {recursive: true}).sort()) {
  const path = `${root}/${name}`;
  const stat = lstatSync(path);
  if (stat.isDirectory()) continue;
  if (!stat.isFile()) throw new Error('Unexpected static asset type');
  manifest[name] = createHash('sha256').update(readFileSync(path)).digest('hex');
}
console.log(JSON.stringify(manifest));
