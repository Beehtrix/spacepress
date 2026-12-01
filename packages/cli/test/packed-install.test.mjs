// The packed `spacepress` tarball, installed the way npm users get it: with the platform compiler
// package npm picks by os, cpu and libc, and without it (--omit=optional) against a local copy of
// a release whose archives and checksums are named the way lib/release.mjs downloads them. The
// compiler inside is a stand-in script, so this needs no Rust build;
// scripts/release/acceptance.mjs runs the same install with the real compiler.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { assetName, metadata, platformPackages, releasePage, releaseTarget, releaseTargets, targets } from '../lib/release.mjs';
import { platformPackageTarballs } from '../../../scripts/release/platform-packages.mjs';

const exec = promisify(execFile);
const repo = fileURLToPath(new URL('../../../', import.meta.url));
let supported = true;
try { releaseTarget(); } catch { supported = false; }

/** A release directory with one stand-in archive and checksum per target. */
async function release(directory) {
  await mkdir(directory);
  for (const target of releaseTargets) {
    const stage = await mkdtemp(join(tmpdir(), 'spacepress-fixture-'));
    await writeFile(join(stage, 'spacepress'), `#!/bin/sh\necho "fixture compiler ${target}: $*"\n`);
    await chmod(join(stage, 'spacepress'), 0o755);
    for (const file of ['LICENSE', 'LICENSING.md', 'SOURCE.json', 'Cargo.lock']) await writeFile(join(stage, file), file.endsWith('.json') ? '{}\n' : 'fixture\n');
    await mkdir(join(stage, 'licenses'));
    await writeFile(join(stage, 'licenses/GPL-2.0-or-later.txt'), 'fixture\n');
    const name = assetName({ target });
    await exec('tar', ['-czf', join(directory, name), '-C', stage, 'spacepress', 'LICENSE', 'LICENSING.md', 'SOURCE.json', 'Cargo.lock', 'licenses']);
    await rm(stage, { recursive: true, force: true });
    const hash = createHash('sha256').update(await readFile(join(directory, name))).digest('hex');
    await writeFile(join(directory, `${name}.sha256`), `${hash}  ${name}\n`);
  }
}

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'spacepress-packed-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const assets = join(root, 'release');
  await release(assets);
  const { stdout } = await exec('npm', ['pack', join(repo, 'packages/cli'), '--json', '--pack-destination', root], { cwd: root, maxBuffer: 16 * 1024 * 1024 });
  const tarball = join(root, JSON.parse(stdout.slice(stdout.indexOf('[')))[0].filename);
  const project = join(root, 'project');
  await mkdir(project);
  await writeFile(join(project, 'package.json'), '{"name":"packed-install-test","private":true}\n');
  // No registry: the published platform packages must never stand in for the fixtures.
  const env = {
    ...process.env, SP_BIN: '', SP_OFFLINE: '', SP_CACHE_DIR: join(root, 'cache'), npm_config_registry: 'http://127.0.0.1:9/',
    npm_config_fetch_retries: '0', npm_config_cache: join(root, 'npm-cache'), npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false',
  };
  const install = (...args) => exec('npm', ['install', '--offline', ...args], { cwd: project, env, maxBuffer: 16 * 1024 * 1024 });
  return { root, assets, tarball, project, env, install, launcher: join(project, 'node_modules/.bin/spacepress') };
}

test('npm installs the compiler from its platform package, with no download or install script', { skip: !supported && 'no prebuilt target for this platform' }, async (t) => {
  const { root, assets, tarball, env, install, launcher } = await setup(t);
  const target = releaseTarget();
  const packed = `${platformPackages[target].name.slice(1).replace('/', '-')}-${metadata.version}.tgz`;
  const platform = (await platformPackageTarballs(assets, join(root, 'platform'))).find((file) => file.endsWith(`/${packed}`));
  await install(tarball, platform);
  const offline = { ...env, SP_OFFLINE: '1', SP_RELEASE_BASE_URL: 'http://127.0.0.1:1/' };
  assert.equal((await exec(launcher, ['check', 'app'], { env: offline })).stdout, `fixture compiler ${target}: check app\n`);
  await assert.rejects(access(join(root, 'cache')), { code: 'ENOENT' });
});

test('without the platform package the launcher downloads, verifies and caches the release', { skip: !supported && 'no prebuilt target for this platform' }, async (t) => {
  const { root, assets, tarball, env, install, launcher } = await setup(t);
  await install(tarball, '--omit=optional');
  const target = releaseTarget();

  // Not published (what an anonymous download from a private repository gets): installing works,
  // and the first run says where it looked and how to go on.
  const server = createServer((_request, response) => { response.writeHead(404); response.end('Not Found'); });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise((done) => server.close(done)));
  await assert.rejects(exec(launcher, ['check'], { env: { ...env, SP_RELEASE_BASE_URL: `http://127.0.0.1:${server.address().port}/` } }), (error) => {
    assert.match(error.stderr, /HTTP 404/);
    assert.match(error.stderr, /not downloadable from SP_RELEASE_BASE_URL/);
    assert.match(error.stderr, /SP_BIN=\/absolute\/path\/to\/spacepress/);
    assert.match(error.stderr, new RegExp(`${platformPackages[target].name}; if you installed with --omit=optional`));
    return true;
  });

  const published = { ...env, SP_RELEASE_BASE_URL: pathToFileURL(`${assets}/`).href };
  assert.equal((await exec(launcher, ['check', 'app'], { env: published })).stdout, `fixture compiler ${target}: check app\n`);
  assert.deepEqual(await readdir(join(root, 'cache', metadata.version, target)), ['receipt.json', 'spacepress']);
  // Cached: offline runs need neither the release nor the network.
  assert.equal((await exec(launcher, ['build'], { env: { ...env, SP_OFFLINE: '1', SP_RELEASE_BASE_URL: 'http://127.0.0.1:1/' } })).stdout, `fixture compiler ${target}: build\n`);
});

test('every downloadable target has a platform package, and package.json pins each at this version', async () => {
  for (const target of Object.values(targets)) assert.ok(platformPackages[target], target);
  // Linux gets the static musl build, so one package runs on every glibc and on Alpine.
  assert.equal(platformPackages['x86_64-unknown-linux-musl'].name, '@spacepress/cli-linux-x64');
  assert.equal(platformPackages['aarch64-unknown-linux-gnu'], undefined);
  assert.deepEqual(metadata.optionalDependencies, Object.fromEntries(Object.values(platformPackages).map(({ name }) => [name, metadata.version])));
  assert.equal(metadata.scripts.postinstall, undefined);
});

test('without a mirror, a missing release points at the GitHub release page', () => {
  assert.equal(releasePage('0.3.0'), 'https://github.com/spacefast/spacepress/releases/tag/v0.3.0');
  assert.equal(new Set(releaseTargets.map((target) => assetName({ version: '0.3.0', target }))).size, 7);
});
