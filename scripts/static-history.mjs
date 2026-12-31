import {readFileSync} from 'node:fs';

// A rollback can make the serving digest older than the newest healthy revision.
const revisions = JSON.parse(readFileSync(0, 'utf8'))
  .filter(row => row.weight > 0 || row.health === 'Healthy')
  .sort((a, b) => (b.weight || 0) - (a.weight || 0) || Date.parse(b.created) - Date.parse(a.created));
if (!(revisions[0]?.weight > 0)) throw new Error('Expected a serving website revision');
const images = [...new Set(revisions.map(row => row.image))].slice(0, 3);
for (const image of images) {
  if (!/^alive\.azurecr\.io\/alive\/hhc-web@sha256:[a-f0-9]{64}$/.test(image)) {
    throw new Error('Expected a pinned website runtime image');
  }
}
console.log(images.join('\n'));
