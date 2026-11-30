import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const widths = [];
  for (const path of ['/pages/default-layout', '/pages/wide-layout']) {
    await page.goto(new URL(path, process.argv[2]).href);
    const story = page.locator('article.story');
    widths.push((await story.boundingBox()).width);
    assert.match(await story.innerText(), /Layout content/);
  }
  assert.ok(widths[1] > widths[0], 'the Full Width page gives the same content more space');
} finally {
  await browser.close();
}
