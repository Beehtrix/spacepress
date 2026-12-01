#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { cp, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

const metadata = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const help = `Create SpacePress ${metadata.version}\n\nUsage: npm create spacepress@${metadata.version} <directory> [-- --no-install] [-- --dir <app-dir>]\n\nCreates a starter site with pages and sample content, served by WordPress. Installs npm dependencies\nunless --no-install is supplied, then writes AGENTS.md, .mcp.json and skills for coding\nagents (spacepress init). Existing destinations are never overwritten.\n\nOptions:\n  --dir <folder>   App directory inside the project (default: sp)\n  --no-install     Skip npm install\n\nNext: cd <directory> && npm run dev\nRequires Node.js 22+ and npm. No Rust toolchain or Docker required.\n`;

// Generate the agent files from the app's config with its installed compiler, or SP_BIN.
async function agentFiles(destination, installed) {
  const first = installed ? join(destination, 'node_modules/.bin', process.platform === 'win32' ? 'spacepress.cmd' : 'spacepress')
    : isAbsolute(process.env.SP_BIN ?? '') ? process.env.SP_BIN : null;
  if (!first) return false;
  return new Promise((done) => {
    const child = spawn(first, ['init', destination], { stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32' });
    child.once('error', () => done(false)); child.once('exit', (code) => done(code === 0));
  });
}

// The package manager that ran this scaffolder (npm create, pnpm create, yarn create, bun create)
// installs the app too, so a machine with only one of them works.
function packageManager() {
  const agent = process.env.npm_config_user_agent ?? '';
  return ['pnpm', 'yarn', 'bun'].find((name) => agent.startsWith(`${name}/`)) ?? 'npm';
}

// Letters with accents or strokes keep their base letter in the package name (Ząb Ółty → zab-olty).
function packageName(directory) {
  const ascii = basename(directory).normalize('NFKD').replace(/\p{Mn}/gu, '')
    .replace(/[łŁ]/g, 'l').replace(/[đĐ]/g, 'd').replace(/[øØ]/g, 'o').replace(/ß/g, 'ss').replace(/[æÆ]/g, 'ae').replace(/[œŒ]/g, 'oe');
  return ascii.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

async function main() {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  if (args.length === 1 && ['--version', '-v'].includes(args[0])) { process.stdout.write(`${metadata.version}\n`); return; }
  if (!args.length || args.includes('--help') || args.includes('-h')) { process.stdout.write(help); return; }
  const [major] = process.versions.node.split('.').map(Number);
  if (major < 22) throw new Error(`SpacePress needs Node.js 22 or newer; this is Node.js ${process.versions.node}. Upgrade Node.js, then run this again. Nothing was created.`);
  const pm = packageManager();
  const runner = { npm: ['npx'], pnpm: ['pnpm', 'exec'], yarn: ['yarn', 'exec'], bun: ['bunx'] }[pm];
  const exec = runner.join(' ');
  let noInstall = false;
  let appDir = 'sp';
  const directories = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--no-install') {
      noInstall = true;
    } else if (arg === '--dir') {
      const value = args[++i];
      if (!value || value.startsWith('-')) throw new Error('--dir requires a relative folder name (e.g. --dir cms)');
      appDir = value;
    } else if (arg.startsWith('--dir=')) {
      appDir = arg.slice('--dir='.length);
    } else if (arg.startsWith('-')) {
      throw new Error(help);
    } else {
      directories.push(arg);
    }
  }
  if (directories.length !== 1) throw new Error(help);
  if (!appDir || appDir.startsWith('/') || appDir.endsWith('/') || appDir.includes('\\') || appDir.split('/').some((s) => !/^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(s) || s === 'node_modules') || ['public', 'emails'].includes(appDir.split('/')[0])) {
    throw new Error(`Invalid --dir "${appDir}": use letters, digits, - and _ in each folder, like "sp", "cms" or "apps/cms".`);
  }
  const destination = resolve(directories[0]);
  const name = packageName(destination);
  if (!name || name.length > 100 || ['node-modules', 'favicon-ico'].includes(name)) throw new Error('Choose a directory name containing letters or numbers (at most 100 characters).');
  await mkdir(dirname(destination), { recursive: true });
  try { await mkdir(destination); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error(`Destination already exists: ${destination}. Choose a new directory; nothing was overwritten.`);
    throw error;
  }
  try {
    const template = new URL('../template/', import.meta.url);
    for (const entry of await readdir(template)) {
      await cp(new URL(entry, template), join(destination, entry), { recursive: true, force: false, errorOnExist: true });
    }
    await rename(join(destination, 'gitignore'), join(destination, '.gitignore'));
    if (appDir !== 'sp') {
      const targetDir = join(destination, appDir);
      await mkdir(resolve(targetDir, '..'), { recursive: true });
      await rename(join(destination, 'sp'), targetDir);
      for (const file of ['.gitignore', 'tsconfig.json', 'README.md']) {
        const p = join(destination, file);
        const text = await readFile(p, 'utf8');
        await writeFile(
          p,
          text
            .replaceAll('sp/dist', `${appDir}/dist`)
            .replaceAll('sp/_generated', `${appDir}/_generated`)
            .replaceAll('./sp/_generated', `./${appDir}/_generated`)
            .replaceAll('sp/app', `${appDir}/app`)
            .replaceAll('"sp"', JSON.stringify(appDir))
            .replaceAll('`sp/`', `\`${appDir}/\``)
            .replaceAll('`sp/server.ts`', `\`${appDir}/server.ts\``),
        );
      }
      const home = join(destination, appDir, 'app/page.tsx');
      await writeFile(home, (await readFile(home, 'utf8')).replaceAll('<code>sp/app/page.tsx</code>', `<code>${appDir}/app/page.tsx</code>`));
      const cfgPath = join(destination, 'spacepress.config.ts');
      const cfg = await readFile(cfgPath, 'utf8');
      await writeFile(
        cfgPath,
        cfg.replace('name: "__SP_APP_NAME__",', `name: "__SP_APP_NAME__",\n  dir: ${JSON.stringify(appDir)},`),
      );
    }
    for (const file of ['spacepress.config.ts', 'README.md']) {
      const path = join(destination, file);
      let text = (await readFile(path, 'utf8')).replaceAll('__SP_APP_NAME__', name);
      if (file === 'README.md' && pm !== 'npm') {
        text = text.replaceAll('npm run wp -- ', 'npm run wp ').replaceAll('npm run ', `${pm} run `)
          .replaceAll('npx spacepress', `${exec} spacepress`);
      }
      await writeFile(path, text);
    }
    // init preserves an existing server entry, including when it runs later after --no-install.
    if (pm !== 'npm') {
      const [command, ...args] = runner;
      // pnpm and Yarn Classic print status lines to stdout, which MCP reserves for JSON-RPC.
      if (pm === 'pnpm' || /^yarn\/1\./.test(process.env.npm_config_user_agent ?? '')) args.unshift('--silent');
      if (pm === 'bun') args.push('--no-install');
      const spacepress = { command, args: [...args, 'spacepress', 'mcp'] };
      await writeFile(join(destination, '.mcp.json'), JSON.stringify({ mcpServers: { spacepress } }, null, 2) + '\n', { flag: 'wx' });
    }
    await writeFile(join(destination, 'package.json'), JSON.stringify({
      name, version: '0.0.0', private: true, type: 'module', engines: { node: '>=22' },
      imports: { '#sp/*': `./${appDir}/_generated/*` },
      scripts: {
        dev: 'spacepress dev', build: 'spacepress build', check: 'spacepress check',
        typecheck: 'spacepress build --quiet && tsc --noEmit',
        stop: 'spacepress dev stop', status: 'spacepress dev status', wp: 'spacepress wp',
      },
      devDependencies: { 'spacepress': process.env.SP_CLI_PACKAGE || metadata.version, '@types/node': '22.19.17', typescript: '5.9.3' },
    }, null, 2) + '\n', { flag: 'wx' });
  } catch (error) {
    await rm(destination, { recursive: true });
    throw error;
  }
  if (!noInstall) {
    const code = await new Promise((done, fail) => {
      const install = pm === 'npm' ? ['install', '--include=dev', '--no-audit', '--no-fund'] : ['install'];
      const child = spawn(pm, install, { cwd: destination, stdio: 'inherit', shell: process.platform === 'win32' });
      child.once('error', fail); child.once('exit', (code) => done(code));
    });
    if (code !== 0) throw new Error(`App created at ${destination}, but ${pm} install failed. Fix the reported download/tool error, then run ${pm} install there. Your app was preserved.`);
  }
  const agents = await agentFiles(destination, !noInstall);
  process.stdout.write(`\nCreated ${name}.\n\n  cd ${JSON.stringify(directories[0])}\n${noInstall ? `  ${pm} install\n` : ''}${agents ? '' : `  ${exec} spacepress init    # AGENTS.md, .mcp.json and skills for coding agents\n`}  ${pm} run dev\n\nOpen the Website URL printed by SpacePress.\nStart by editing ${appDir}/app/page.tsx. See README.md for the other starter files.\n${agents ? `AGENTS.md, .mcp.json and the agent skills describe this project to coding agents; run ${exec} spacepress init after changing the config.\n` : ''}`);
}

main().catch((error) => { process.stderr.write(`create-spacepress: ${error.message}\n`); process.exitCode = 1; });
