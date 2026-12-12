// Only runtime images are mounted here, never the private source map artifact.
import {constants, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const types = {
  chunks: /^(?:turbopack-)?[a-z0-9_-]{13}\.(?:js|css)$/,
  media: /^[\w.-]+\.[a-z0-9_-]{13}\.(?:woff2?|png|jpe?g|webp|avif|ico|svg)$/
};
const retained = [];
let bytes = 0;
for (const image of process.argv.slice(2)) {
  const manifest = join(image, 'retained-static.json');
  // Pre-retention releases have only their own assets.
  const inherited = new Set(existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : []);
  for (const [kind, pattern] of Object.entries(types)) {
    const directory = join(image, '.next/static', kind);
    if (kind === 'media' && !existsSync(directory)) continue;
    mkdirSync(join('.next/static', kind), {recursive: true});
    for (const entry of readdirSync(directory, {withFileTypes: true})) {
      if (!entry.isFile() || !pattern.test(entry.name)) continue;
      const key = kind + '/' + entry.name;
      const target = join('.next/static', key);
      if (inherited.has(key) || existsSync(target)) continue;
      const source = join(directory, entry.name);
      bytes += statSync(source).size;
      if (bytes > 24 * 1024 * 1024) throw new Error('Retained website assets exceed 24 MiB');
      copyFileSync(source, target, constants.COPYFILE_EXCL);
      retained.push(key);
    }
  }
}
writeFileSync('retained-static.json', JSON.stringify(retained.sort()));
console.log(`Retained ${retained.length} prior assets (${bytes} bytes)`);
