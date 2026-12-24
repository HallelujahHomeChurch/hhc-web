import './test-no-cloud.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8');

function job(name) {
  const match = workflow.match(new RegExp(`^  ${name}:\\n([\\s\\S]*?)(?=^  [\\w-]+:\\n|(?![\\s\\S]))`, 'm'));
  assert.ok(match, `missing ${name} job`);
  return match[1];
}

function step(body, name) {
  const block = body.split(/^      - /m).find((part) => part.startsWith(`name: ${name}\n`));
  assert.ok(block, `missing ${name} step`);
  return block;
}

test('prepare runs alongside full verify; deploy requires both successful jobs', () => {
  const prepare = job('prepare_image');
  const deploy = job('deploy');
  for (const producer of [prepare, job('verify')]) {
    assert.match(producer, /^    needs: agent_docs$/m);
    assert.match(producer, /needs\.agent_docs\.result == 'success'/);
    assert.match(producer, /needs\.agent_docs\.outputs\.docs_only != 'true'/);
  }
  assert.match(deploy, /^    needs: \[verify, prepare_image\]$/m);
  // Default needs success gating must not be bypassed when verify fails or is cancelled.
  assert.doesNotMatch(deploy, /^    if:/m);
  assert.match(prepare, /github\.ref == 'refs\/heads\/main'/);
  assert.match(prepare, /github\.repository == 'HallelujahHomeChurch\/hhc-web'/);
  assert.match(prepare, /^    environment: production$/m);
  assert.match(prepare, /id-token: write/);
  for (const command of ['test:run', 'lint']) {
    assert.ok(job('verify').includes(`corepack pnpm ${command}`));
  }
  assert.match(job('verify'), /fs --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1/);
  assert.doesNotMatch(job('verify'), /corepack pnpm (?:build|perf:static)/);
  const budget = step(prepare, 'Check static budgets on the immutable production image');
  assert.ok(budget.includes('"$IMAGE_REF" /check-static-budgets.mjs --require-build'));
  assert.ok(budget.includes('-v "$PWD/src:/app/src:ro"'));
  assert.doesNotMatch(budget, /if:|continue-on-error:|\|\| true/);
  assert.ok(prepare.indexOf('name: Scan immutable image') < prepare.indexOf('name: Check static budgets'));
  assert.ok(prepare.indexOf('name: Check static budgets') < prepare.indexOf('name: Export verified immutable image'));
  const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  assert.match(dockerfile, /pnpm build;/);

});

test('main release builds one production image and scans that same immutable image', () => {
  assert.equal((workflow.match(/--target runtime -t/g) || []).length, 1);
  assert.equal((workflow.match(/--target source_maps -t/g) || []).length, 1);
  assert.doesNotMatch(job('verify'), /docker build|hhc-web:verify/);
  assert.doesNotMatch(job('deploy'), /docker build|docker push/);
  const prepare = job('prepare_image');
  assert.match(prepare, /\[\[ "\$digest" =~ \^sha256:\[0-9a-f\]\{64\}\$ \]\]/);
  assert.match(prepare, /sh scripts\/scan-image\.sh "\$IMAGE_REF"/);
  assert.ok(prepare.indexOf('name: Scan immutable image') < prepare.indexOf('name: Export verified immutable image'));
  assert.match(step(prepare, 'Export verified immutable image'), /echo "commit=\$GITHUB_SHA" >> "\$GITHUB_OUTPUT"/);
  assert.match(step(prepare, 'Export verified immutable image'), /echo "image=\$IMAGE_REF" >> "\$GITHUB_OUTPUT"/);
});

test('production flags and npm/Sentry secret mounts survive without secret artifacts', () => {
  const prepare = job('prepare_image');
  for (const flag of ['MEMBER_VIDEO_NAV_ENABLED', 'WEEKLY_READER_ENABLED']) {
    const declaration = new RegExp(`^      ${flag}: (.+)$`, 'm');
    assert.equal(prepare.match(declaration)?.[1], job('deploy').match(declaration)?.[1], `missing/mismatched ${flag}`);
  }
  const build = step(prepare, 'Build and push image');
  for (const flag of ['NEXT_PUBLIC_SENTRY_DSN', 'NEXT_PUBLIC_SENTRY_RELEASE', 'NEXT_PUBLIC_MEMBER_VIDEO_NAV_ENABLED', 'SENTRY_ORG', 'SENTRY_PROJECT']) {
    assert.ok(build.includes(`--build-arg ${flag}=`), `missing production ${flag}`);
  }
  assert.match(build, /--build-arg NEXT_PUBLIC_SENTRY_RELEASE="\$GITHUB_SHA"/);
  assert.match(build, /--build-arg NEXT_PUBLIC_MEMBER_VIDEO_NAV_ENABLED="\$MEMBER_VIDEO_NAV_ENABLED"/);
  assert.match(build, /--secret id=npmrc,src="\$RUNNER_TEMP\/npmrc"/);
  assert.match(build, /--secret id=sentry_auth_token,env=SENTRY_AUTH_TOKEN/);
  assert.match(build, /trap .*npmrc.* EXIT/);
  assert.doesNotMatch(prepare, /upload-artifact|--build-arg (?:GITHUB_TOKEN|SENTRY_AUTH_TOKEN)=/);
  const outputs = prepare.split('    outputs:\n')[1].split('    permissions:')[0];
  assert.deepEqual(outputs.trim().split('\n').map((line) => line.trim().split(':')[0]), ['commit', 'image', 'version', 'sourcemaps']);
  const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  assert.match(dockerfile, /--mount=type=secret,id=npmrc/);
  assert.match(dockerfile, /--mount=type=secret,id=sentry_auth_token/);
});

test('deploy executes the actual prepared-artifact guard before any Azure action', () => {
  const deploy = job('deploy');
  const guard = step(deploy, 'Validate prepared image');
  assert.ok(deploy.indexOf('name: Validate prepared image') < deploy.indexOf('name: Sign in to Azure'));
  assert.match(guard, /needs\.prepare_image\.outputs\.image/);
  assert.match(guard, /needs\.prepare_image\.outputs\.commit/);
  const script = guard.split('        run: |\n')[1].replace(/^          /gm, '');
  const folder = mkdtempSync(join(tmpdir(), 'hhc-image-guard-'));
  try {
    const envFile = join(folder, 'env');
    const env = { PATH: process.env.PATH, GITHUB_REF: 'refs/heads/main', GITHUB_SHA: 'a'.repeat(40),
      BUILD_COMMIT: 'a'.repeat(40), ACR_LOGIN_SERVER: 'alive.azurecr.io', IMAGE_REPOSITORY: 'alive/hhc-web',
      PREPARED_IMAGE: `alive.azurecr.io/alive/hhc-web@sha256:${'b'.repeat(64)}`, GITHUB_ENV: envFile };
    for (const change of [{ BUILD_COMMIT: 'c'.repeat(40) }, { GITHUB_REF: 'refs/heads/feature' },
      { PREPARED_IMAGE: 'alive.azurecr.io/alive/hhc-web:main-tag' },
      { PREPARED_IMAGE: `alive.azurecr.io/alive/other@sha256:${'b'.repeat(64)}` },
      { PREPARED_IMAGE: `alive.azurecr.io/alive/hhc-web@sha256:${'b'.repeat(63)}` },
      { PREPARED_IMAGE: `${env.PREPARED_IMAGE}\nINJECTED=value` }]) {
      const result = spawnSync('/bin/bash', ['-e', '-c', script], { env: { ...env, ...change }, encoding: 'utf8' });
      assert.notEqual(result.status, 0, JSON.stringify(change));
    }
    const result = spawnSync('/bin/bash', ['-e', '-c', script], { env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(envFile, 'utf8'), `IMAGE_REF=${env.PREPARED_IMAGE}\n`);
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test('runtime changes stay after verify/image preparation with existing preview smoke and rollback', () => {
  const inventory = 'az containerapp revision list -g alive -n hhc-web --all --only-show-errors';
  assert.ok(job('prepare_image').includes(inventory));
  assert.doesNotMatch(job('prepare_image').replace(inventory, ''), /az deployment group|az containerapp/);
  const deploy = job('deploy');
  for (const name of ['Capture current state', 'Preview infrastructure change', 'Deploy', 'Wait for revision', 'Verify public website', 'Roll back failed update']) {
    step(deploy, name);
  }
  assert.match(deploy, /--parameters image="\$IMAGE_REF" sentryTracesSampleRate="\$SENTRY_TRACES_SAMPLE_RATE"/);
  assert.doesNotMatch(deploy, /provisionPermissions|PROVISION_PERMISSIONS/);
  assert.match(deploy, /restore-runtime-template.py.*"\$PREVIOUS_IMAGE_REF"/);
});


test('Sentry provider failure is visible in an independent retryable job, not a deployment dependency', () => {
  const upload=job('upload_sourcemaps');
  assert.match(upload, /^    needs: prepare_image$/m);
  assert.doesNotMatch(job('deploy'), /upload_sourcemaps/);
  assert.match(upload, /needs\.prepare_image\.outputs\.sourcemaps/);
  assert.match(upload, /sentry-cli sourcemaps upload/);
  assert.doesNotMatch(upload, /continue-on-error|docker build|docker push|az deployment|az containerapp/);
  const dockerfile=readFileSync(new URL('../Dockerfile',import.meta.url),'utf8');
  assert.doesNotMatch(dockerfile,/sentry-cli sourcemaps upload/);
  assert.match(dockerfile,/FROM scratch AS source_maps/);
  assert.match(dockerfile,/COPY --from=stripped_build --chown=nonroot:nonroot/);
  assert.match(upload,/org\.opencontainers\.image\.revision/);
});


test('source-map retry refuses another commit, repository or mutable tag', () => {
  const guard=step(job('upload_sourcemaps'),'Validate source-map artifact');
  const script=guard.split('        run: |\n')[1].replace(/^          /gm,'');
  const env={PATH:process.env.PATH,GITHUB_REF:'refs/heads/main',GITHUB_SHA:'a'.repeat(40),BUILD_COMMIT:'a'.repeat(40),SOURCE_MAPS_IMAGE:`alive.azurecr.io/alive/hhc-web@sha256:${'b'.repeat(64)}`};
  for(const change of [{BUILD_COMMIT:'c'.repeat(40)},{GITHUB_REF:'refs/heads/feature'},{SOURCE_MAPS_IMAGE:'alive.azurecr.io/alive/hhc-web:mutable'},{SOURCE_MAPS_IMAGE:`alive.azurecr.io/alive/other@sha256:${'b'.repeat(64)}`},{SOURCE_MAPS_IMAGE:env.SOURCE_MAPS_IMAGE+'\nINJECTED=value'}]){
    assert.notEqual(spawnSync('/bin/bash',['-e','-c',script],{env:{...env,...change}}).status,0,JSON.stringify(change));
  }
  assert.equal(spawnSync('/bin/bash',['-e','-c',script],{env}).status,0);
});

test('a provider 502 fails only the independent upload command and retains deployment gates', () => {
  const upload=job('upload_sourcemaps'),body=step(upload,'Upload exact private source maps');
  const script=body.split('        run: |\n')[1].replace(/^          /gm,'');
  const folder=mkdtempSync(join(tmpdir(),'hhc-sentry-502-')),bin=join(folder,'bin');mkdirSync(bin);
  try{
    writeFileSync(join(bin,'az'),'#!/bin/sh\nexit 0\n',{mode:0o700});
    writeFileSync(join(bin,'docker'),'#!/bin/sh\ncase "$1" in image) printf "%s\\n" "$GITHUB_SHA" ;; create) echo fixture-container ;; esac\n',{mode:0o700});
    writeFileSync(join(bin,'corepack'),'#!/bin/sh\necho "Sentry HTTP 502 fixture" >&2\nexit 1\n',{mode:0o700});
    const result=spawnSync('/bin/bash',['-e','-c',script],{env:{PATH:bin+':'+process.env.PATH,RUNNER_TEMP:folder,GITHUB_SHA:'a'.repeat(40),SOURCE_MAPS_IMAGE:`alive.azurecr.io/alive/hhc-web@sha256:${'b'.repeat(64)}`,SENTRY_ORG:'fixture',SENTRY_PROJECT:'fixture'},encoding:'utf8'});
    assert.equal(result.status,1,result.stderr);assert.match(result.stderr,/Sentry HTTP 502 fixture/);
    assert.doesNotMatch(upload,/continue-on-error/);
    assert.match(job('deploy'),/^    needs: \[verify, prepare_image\]$/m);
  }finally{rmSync(folder,{recursive:true});}
});


test('trace sampling is validated, persisted by both deployment paths, and restored with the previous revision', () => {
  const deploy = job('deploy');
  assert.ok(deploy.includes("SENTRY_TRACES_SAMPLE_RATE: ${{ vars.SENTRY_TRACES_SAMPLE_RATE || '0.01' }}"));
  const guard = step(deploy, 'Validate release configuration').split('\n').find(line => line.trim().startsWith('node -e')).trim();
  for (const value of ['0', '0.001', '0.01', '0.1']) {
    assert.equal(spawnSync('/bin/bash', ['-e', '-c', guard], {env: {...process.env, SENTRY_TRACES_SAMPLE_RATE: value}}).status, 0);
  }
  for (const value of ['', ' ', '-0.01', '0.11', 'NaN', 'Infinity', 'garbage']) {
    assert.notEqual(spawnSync('/bin/bash', ['-e', '-c', guard], {env: {...process.env, SENTRY_TRACES_SAMPLE_RATE: value}}).status, 0);
  }
  for (const name of ['Preview infrastructure change', 'Deploy']) {
    assert.ok(step(deploy, name).includes('sentryTracesSampleRate="$SENTRY_TRACES_SAMPLE_RATE"'));
  }
  const infra = readFileSync(new URL('../infra/main.bicep', import.meta.url), 'utf8');
  assert.match(infra, /param sentryTracesSampleRate string = '0.01'/);
  assert.match(infra, /name: 'SENTRY_TRACES_SAMPLE_RATE'\s+value: sentryTracesSampleRate/);
  const rollback = step(deploy, 'Roll back failed update');
  assert.ok(rollback.includes('restore-runtime-template.py "$APP_NAME" "$PREVIOUS_READY_REVISION" "$PREVIOUS_IMAGE_REF"'));
  const capture = step(deploy, 'Capture current state');
  assert.match(capture, /PREVIOUS_SENTRY_TRACES_SAMPLE_RATE=\$previous_rate/);
  assert.doesNotMatch(rollback, /deployment group create|runtime-env.json/);
  assert.ok(rollback.includes('"$PREVIOUS_INTERNAL_INGRESS" "$PREVIOUS_DAPR"'));
  assert.doesNotMatch(rollback, /"\$SENTRY_TRACES_SAMPLE_RATE"|set-env-vars[^\n]*SENTRY_TRACES_SAMPLE_RATE/);
});


test('About history HTTPS defaults off and preview uses the deployment setting', () => {
  const deploy = job('deploy');
  assert.ok(deploy.includes("HHC_WEB_HISTORY_PRIVATE_HTTPS: ${{ vars.HHC_WEB_HISTORY_PRIVATE_HTTPS || 'false' }}"));
  for (const name of ['Preview infrastructure change', 'Deploy']) {
    assert.ok(step(deploy, name).includes('enableHistoryPrivateHttps="$HHC_WEB_HISTORY_PRIVATE_HTTPS"'));
  }
  const infra = readFileSync(new URL('../infra/main.bicep', import.meta.url), 'utf8');
  assert.match(infra, /param enableHistoryPrivateHttps bool = false/);
  assert.match(infra, /enableHistoryPrivateHttps \? \[\s+{\s+name: 'HHC_WEB_HISTORY_API_BASE_URL'/);
});

test('About document transport defaults off and rollback restores its captured binding', () => {
  const deploy = job('deploy');
  assert.ok(deploy.includes("HHC_WEB_ABOUT_PRIVATE_HTTPS: ${{ vars.HHC_WEB_ABOUT_PRIVATE_HTTPS || 'false' }}"));
  for (const name of ['Preview infrastructure change', 'Deploy']) {
    assert.ok(step(deploy, name).includes('enableAboutPrivateHttps="$HHC_WEB_ABOUT_PRIVATE_HTTPS"'));
  }
  const infra = readFileSync(new URL('../infra/main.bicep', import.meta.url), 'utf8');
  assert.match(infra, /param enableAboutPrivateHttps bool = false/);
  assert.match(infra, /enableAboutPrivateHttps \? \[\s+{\s+name: 'HHC_WEB_ABOUT_API_BASE_URL'/);
  assert.match(step(deploy, 'Capture current state'), /PREVIOUS_ABOUT_API_BASE_URL=\$previous_about_base/);
  const rollback = step(deploy, 'Roll back failed update');
  assert.ok(rollback.includes('restore-runtime-template.py'));
  assert.doesNotMatch(rollback, /set-env-vars|remove-env-vars/);
  assert.doesNotMatch(rollback, /revision copy/);
});

test('News defaults off and restores its captured transport during rollback', () => {
  const deploy = job('deploy');
  assert.ok(deploy.includes("HHC_WEB_NEWS_PRIVATE_HTTPS: ${{ vars.HHC_WEB_NEWS_PRIVATE_HTTPS || 'false' }}"));
  for (const name of ['Preview infrastructure change', 'Deploy']) {
    assert.ok(step(deploy, name).includes('enableNewsPrivateHttps="$HHC_WEB_NEWS_PRIVATE_HTTPS"'));
  }
  const infra = readFileSync(new URL('../infra/main.bicep', import.meta.url), 'utf8');
  assert.match(infra, /param enableNewsPrivateHttps bool = false/);
  assert.match(step(deploy, 'Capture current state'), /PREVIOUS_NEWS_API_BASE_URL=\$previous_news_base/);
  const rollback = step(deploy, 'Roll back failed update');
  assert.ok(rollback.includes('restore-runtime-template.py'));
  assert.doesNotMatch(rollback, /set-env-vars|remove-env-vars/);
  const script = rollback.split('        run: |\n')[1].replace(/^          /gm, '');
  const base = 'https://hhc-web-api.internal.fixture.eastasia.azurecontainerapps.io/api';
  const result = spawnSync('/bin/bash', ['-e', '-c', 'python3() { printf "%s\\n" "$@"; }\n' + script], {
    env: {...process.env, PREVIOUS_INTERNAL_INGRESS: 'true', PREVIOUS_DAPR: 'false', PREVIOUS_ABOUT_API_BASE_URL: base, PREVIOUS_NEWS_API_BASE_URL: '', PREVIOUS_HISTORY_API_BASE_URL: base},
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /restore-runtime-template.py[\s\S]*true\nfalse/);
});

test('the existing owner CD switches both transports and can restore app-level Dapr', () => {
  const deploy = job('deploy');
  for (const name of ['Preview infrastructure change', 'Deploy']) {
    assert.ok(step(deploy, name).includes('enableDapr=false'));
  }
  const prerequisites = step(deploy, 'Verify runtime prerequisites');
  assert.match(prerequisites, /credential == \["hhc-web-gateway-token"\]/);
  assert.match(prerequisites, /CANDIDATE_REVISION="\$gateway_revision".*\n.*verify-release-runtime.py preflight/);
  const infra = readFileSync(new URL('../infra/main.bicep', import.meta.url), 'utf8');
  assert.match(infra, /name: 'HHC_WEB_API_BASE_URL'\s+value: enableDapr[\s\S]*?: 'https:\/\/hhc-web-api\.internal\./);
  assert.match(step(deploy, 'Capture current state'), /PREVIOUS_DAPR=\$previous_dapr/);
  const rollback = step(deploy, 'Roll back failed update').split('        run: |\n')[1].replace(/^          /gm, '');
  const result = spawnSync('/bin/bash', ['-e', '-c', 'python3() { printf "%s\\n" "$@"; }\n' + rollback], {
    env: {...process.env, PREVIOUS_INTERNAL_INGRESS: 'true', PREVIOUS_DAPR: 'true',
      HHC_WEB_GATEWAY_TOKEN: 'a'.repeat(64), PREVIOUS_HISTORY_API_BASE_URL: 'https://fixture/api',
      PREVIOUS_ABOUT_API_BASE_URL: '', PREVIOUS_NEWS_API_BASE_URL: 'https://fixture/api'},
    encoding: 'utf8'
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /restore-runtime-template.py/);
  assert.match(result.stdout, /true\ntrue/);
  assert.doesNotMatch(result.stdout, /deployment|set-env-vars/);
  assert.match(step(deploy, 'Verify private ingress configuration'), /\.dapr.enabled == false/);
});

test('release uses ARM identity and public HTTP without remote execution', () => {
  const deploy = job('deploy');
  assert.doesNotMatch(deploy, /containerapp exec|collect-dapr-port/);
  assert.match(step(deploy, 'Wait for revision'), /python3 scripts\/verify-release-runtime.py/);
  assert.match(step(deploy, 'Verify public website'), /verify-public-release.sh/);
  assert.match(step(deploy, 'Roll back failed update'), /steps.recovery.outputs.required == 'true'/);
  assert.match(step(deploy, 'Verify private ingress configuration'), /confirmed_mismatch=true/);
  assert.match(step(deploy, 'Classify recovery'), /CONFIRMED_INGRESS_MISMATCH.+PREVIOUS_INTERNAL_INGRESS/);
  assert.match(step(deploy, 'Verify recovered runtime'), /\.ingress == null/);

});

test('website readback rejects any remaining Dapr binding or wrong readiness probe', () => {
  const verify = step(job('deploy'), 'Verify private ingress configuration')
    .split('        run: |\n')[1].replace(/^          /gm, '');
  const good = {
    ingress: {external: false, allowInsecure: false, targetPort: 10001}, dapr: {enabled: false},
    enabled: ['true'], credentialRef: ['hhc-web-gateway-token'],
    cms: ['https://hhc-web-api.internal.fixture.eastasia.azurecontainerapps.io/api'],
    readiness: [{path: '/health', port: 10001}],
  };
  for (const [fixture, expected] of [[good, 0], [{...good, dapr: {enabled: true}}, 1],
    [{...good, readiness: [{path: '/health', port: 3501}]}, 1],
    [{...good, cms: ['https://example.test/api']}, 1]]) {
    const result = spawnSync('/bin/bash', ['-e', '-c', 'az() { printf "%s\\n" "$CONFIGURATION"; }\n' + verify], {
      env: {...process.env, GITHUB_OUTPUT: '/dev/null', CONFIGURATION: JSON.stringify(fixture)}, encoding: 'utf8',
    });
    assert.equal(result.status, expected, result.stderr);
  }
});

test('release pins serving and prior distinct website digests, ignoring failed revisions', () => {
  const digest = digit => 'alive.azurecr.io/alive/hhc-web@sha256:' + digit.repeat(64);
  const record = (image, created, weight = 0, health = 'Healthy') => ({image, created, weight, health});
  const revisions = [record(digest('a'), 1, 100), record(digest('b'), 5),
    record(digest('c'), 4), record(digest('b'), 3), record(digest('d'), 6, 0, 'Unhealthy'), record(digest('e'), 2)];
  const select = rows => spawnSync('node', ['scripts/static-history.mjs'], {input: JSON.stringify(rows), encoding: 'utf8'});
  const result = select(revisions);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split('\n'), [digest('a'), digest('b'), digest('c')]);
  assert.notEqual(select([record('other.example/site:latest', 1, 100)]).status, 0);
  assert.notEqual(select([]).status, 0);
});

test('transfer build takes only an explicit public P-256 point', async () => {
  const {generateKeyPairSync} = await import('node:crypto');
  const {spawnSync} = await import('node:child_process');
  const {publicKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
  const point = publicKey.export({format: 'jwk'});
  const run = input => spawnSync(process.execPath, ['scripts/transfer-public-key.mjs'], {
    encoding: 'utf8', env: {SECURE_TRANSFER_PUBLIC_JWK: input}
  });
  assert.equal(run('').stdout, '');
  assert.deepEqual(JSON.parse(run(JSON.stringify(point)).stdout), point);
  for (const bad of ['{', {...point, d: 'forbidden'}, {...point, crv: 'P-384'}, {...point, x: 'invalid'}]) {
    const result = run(typeof bad === 'string' ? bad : JSON.stringify(bad));
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, '');
    assert.doesNotMatch(result.stderr, /forbidden/);
  }
  assert.ok(job('prepare_image').includes('--build-arg NEXT_PUBLIC_SECURE_TRANSFER_SIGNER_JWK="$transfer_key"'));
});
