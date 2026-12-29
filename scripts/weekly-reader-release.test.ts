import './test-no-cloud.mjs';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {describe, expect, it} from 'vitest';

const workflow = readFileSync('.github/workflows/release.yml', 'utf8');
const ci = readFileSync('.github/workflows/ci.yml', 'utf8');

function releaseScript(name: string) {
  const step = workflow.split(`      - name: ${name}\n`)[1]?.split('\n      - ')[0];
  const script = step?.split('        run: |\n')[1];
  if (!script) throw new Error(`Missing release step: ${name}`);
  return script.replace(/^          /gm, '').replace(/\$\{\{[^}]*\}\}/g, '');
}

function readerFlag(configured?: string) {
  const expression = workflow.match(/^      WEEKLY_READER_ENABLED: (.+)$/m)?.[1];
  if (!expression) return '';
  const binding = expression.match(/^\$\{\{ vars\.WEEKLY_READER_ENABLED \|\| '([^']+)' \}\}$/);
  if (!binding) throw new Error('Unsupported reader release variable binding');
  return configured || binding[1];
}

function releaseEnvironment(flag: string) {
  return {...process.env, GITHUB_REF: 'refs/heads/main', RELEASE_CONFIRMATION: 'deploy-hhc-web-production',
    AZURE_CLIENT_ID: 'test-client', AZURE_TENANT_ID: 'test-tenant', AZURE_SUBSCRIPTION_ID: 'test-subscription',
    MEMBER_VIDEO_NAV_ENABLED: 'false', WEEKLY_READER_ENABLED: flag};
}

describe('weekly reader release gate', () => {
  it.each([undefined, 'false', 'true'])('binds the configured %s gate into the CI image', configured => {
    const flag = readerFlag(configured);
    expect(ci).toContain("WEEKLY_READER_ENABLED: ${{ vars.WEEKLY_READER_ENABLED || 'false' }}");
    expect(ci).toContain('--build-arg NEXT_PUBLIC_WEEKLY_READER_ENABLED="$WEEKLY_READER_ENABLED"');
    const env = {...releaseEnvironment(flag), SENTRY_ORG: 'fixture', SENTRY_PROJECT: 'fixture'};
    const result = spawnSync(process.execPath, ['scripts/release-build-config.mjs'], {encoding: 'utf8', env});
    expect(result.status, result.stderr).toBe(0);
    const changed = spawnSync(process.execPath, ['scripts/release-build-config.mjs'], {encoding: 'utf8', env: {...env, WEEKLY_READER_ENABLED: flag === 'true' ? 'false' : 'true'}});
    expect(changed.status, changed.stderr).toBe(0);
    expect(result.stdout.trim()).not.toBe(changed.stdout.trim());
  });

  it.each(['false', 'true'])('accepts the explicit %s release gate', flag => {
    const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', releaseScript('Validate release configuration')],
      {encoding: 'utf8', env: releaseEnvironment(flag)});
    expect(result.status, result.stderr).toBe(0);
  });

  it.each(['TRUE', 'yes', ''])('rejects invalid reader gate %s before any deployment command', flag => {
    const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', releaseScript('Validate release configuration')],
      {encoding: 'utf8', env: releaseEnvironment(flag)});
    expect(result.status).not.toBe(0);
  });
});
