import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

test('native blog publishes, previews, paginates and transfers content through WXR', () => {
  const project = mkdtempSync(join(tmpdir(), 'emdash-native-blog-'));
  try {
    copyFileSync(join(import.meta.dirname, 'spacepress.config.ts'), join(project, 'spacepress.config.ts'));
    const bin = process.env.SP_BIN ?? resolve(import.meta.dirname, '../../../target/debug/spacepress');
    execFileSync(bin, ['build', project], { stdio: 'inherit', timeout: 180000 });
    execFileSync('php', [join(import.meta.dirname, 'tests/publishing.php'), join(project, 'sp/dist/wp-content')], {
      stdio: 'inherit', env: { ...process.env, SP_WP_THEMES: '1' }, timeout: 300000,
    });
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});
