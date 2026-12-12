import './test-no-cloud.mjs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import test from 'node:test';

test('retains only original public chunks, newest first, without inheriting earlier history', t => {
  const root = mkdtempSync(join(tmpdir(), 'hhc-static-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const chunks = dir => join(dir, '.next/static/chunks');
  const images = ['current', 'previous', 'older', 'oldest'].map(name => {
    const dir = join(root, name);
    mkdirSync(chunks(dir), {recursive: true});
    writeFileSync(join(chunks(dir), 'unchanged1234.js'), name);
    return dir;
  });
  const [current, previous, older, oldest] = images;
  for (const file of ['2djq6w9497hcc.js', '2djq6w9497hcc.js.map', 'expired123456.js', 'config.json', 'entry.js']) {
    writeFileSync(join(chunks(previous), file), 'previous');
  }
  symlinkSync('config.json', join(chunks(previous), 'symlink123456.js'));
  writeFileSync(join(previous, 'retained-static.json'), '["chunks/expired123456.js"]');
  writeFileSync(join(chunks(older), '2djq6w9497hcc.js'), 'older');
  writeFileSync(join(chunks(oldest), '0em7nnxgw6_yl.css'), 'oldest');
  const media = dir => join(dir, '.next/static/media');
  mkdirSync(media(older));
  writeFileSync(join(media(older), 'banner.0l8w208wxq0b6.woff2'), 'font');
  writeFileSync(join(media(older), 'other.txt'), 'skip');
  const result = spawnSync(process.execPath, [resolve('scripts/retain-static.mjs'), ...images.slice(1)], {cwd: current, encoding: 'utf8'});
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(chunks(current)).sort(), ['0em7nnxgw6_yl.css', '2djq6w9497hcc.js', 'unchanged1234.js']);
  assert.equal(readFileSync(join(chunks(current), 'unchanged1234.js'), 'utf8'), 'current');
  assert.equal(readFileSync(join(chunks(current), '2djq6w9497hcc.js'), 'utf8'), 'previous');
  assert.deepEqual(readdirSync(media(current)), ['banner.0l8w208wxq0b6.woff2']);
  assert.deepEqual(JSON.parse(readFileSync(join(current, 'retained-static.json'))).sort(), ['chunks/0em7nnxgw6_yl.css', 'chunks/2djq6w9497hcc.js', 'media/banner.0l8w208wxq0b6.woff2']);
});
