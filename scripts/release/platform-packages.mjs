// Packs one npm package per compiler target from the release archives, so `npm install spacepress`
// gets the compiler from npm (an optionalDependency npm picks by os, cpu and libc) instead of
// downloading it from the GitHub release. Each package carries the archive's executable and its
// license notices unchanged; the archive's checksum was verified when the binary job made it.
//
//   node scripts/release/platform-packages.mjs <release dir with the archives> [<output dir>]
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { assetName, platformPackages } from '../../packages/cli/lib/release.mjs';
import { releaseVersion } from './version.mjs';

const exec = promisify(execFile);
const CONTENTS = ['spacepress', 'LICENSE', 'LICENSING.md', 'SOURCE.json', 'Cargo.lock', 'licenses'];

/** The package.json of a target's compiler package. */
export function manifest(target, version) {
  const { name, os, cpu, libc } = platformPackages[target];
  return {
    name, version,
    description: `The SpacePress compiler for ${target}. The spacepress package installs it; depend on spacepress instead.`,
    license: 'MIT AND GPL-2.0-or-later',
    homepage: 'https://github.com/spacefast/spacepress/tree/main/packages/cli#readme',
    repository: { type: 'git', url: 'https://github.com/spacefast/spacepress.git', directory: 'packages/cli' },
    os: [os], cpu: [cpu], ...(libc ? { libc: [libc] } : {}),
    files: CONTENTS, preferUnplugged: true,
    publishConfig: { access: 'public' },
  };
}

export async function platformPackageTarballs(release, output = release) {
  const version = await releaseVersion();
  const written = [];
  for (const target of Object.keys(platformPackages)) {
    const stage = await mkdtemp(join(tmpdir(), 'spacepress-platform-'));
    try {
      await exec('tar', ['-xzf', join(release, assetName({ version, target })), '-C', stage, ...CONTENTS]);
      await chmod(join(stage, 'spacepress'), 0o755);
      await writeFile(join(stage, 'package.json'), JSON.stringify(manifest(target, version), null, 2) + '\n');
      await writeFile(join(stage, 'README.md'), `# ${platformPackages[target].name}\n\nThe SpacePress ${version} compiler for \`${target}\`. Install [\`spacepress\`](https://www.npmjs.com/package/spacepress) instead; it depends on this package on matching machines.\n\nLicensing: see LICENSING.md.\n`);
      await mkdir(output, { recursive: true });
      const { stdout } = await exec('npm', ['pack', stage, '--json', '--ignore-scripts', '--pack-destination', output], { maxBuffer: 16 * 1024 * 1024 });
      written.push(join(output, JSON.parse(stdout.slice(stdout.indexOf('[')))[0].filename));
    } finally { await rm(stage, { recursive: true, force: true }); }
  }
  return written;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [release, output] = process.argv.slice(2);
  if (!release) throw new Error('Usage: node scripts/release/platform-packages.mjs <release dir> [<output dir>]');
  for (const file of await platformPackageTarballs(resolve(release), output && resolve(output))) process.stdout.write(`${file}\n`);
}
