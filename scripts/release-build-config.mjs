// Hash exactly the public inputs used by CI and compare against protected settings in CD.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const env = process.env;
for (const name of ['WEEKLY_READER_ENABLED', 'MEMBER_VIDEO_NAV_ENABLED']) {
  if (!['true', 'false'].includes(env[name])) throw new Error(`Invalid ${name}`);
}
if (Boolean(env.SENTRY_ORG) !== Boolean(env.SENTRY_PROJECT)) throw new Error('Incomplete Sentry configuration');
const transferKey = execFileSync(process.execPath, ['scripts/transfer-public-key.mjs'], {encoding: 'utf8'});
const config = [env.WEEKLY_READER_ENABLED, env.MEMBER_VIDEO_NAV_ENABLED, env.SENTRY_DSN || '',
  env.SENTRY_ORG || '', env.SENTRY_PROJECT || '', transferKey, env.CI_RELEASE_ARTIFACT_RECIPIENT || ''];
console.log(createHash('sha256').update(JSON.stringify(config)).digest('hex'));
