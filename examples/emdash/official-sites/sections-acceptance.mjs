import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { parseHTML, DOMParser } from 'linkedom';

export async function verifySections({ mode, seed, receipt, browser, rest, html, save, evidence }) {
  const { frontend, backend, entries, media } = receipt;
  const home = await html('/');
  const { document } = parseHTML(home);
  await save(`${mode}-upstream-home.html`, home);
  const urls = [frontend + '/'];
  assert.ok(document.title.includes(seed.settings.title));
  assert.equal(document.querySelector('link[rel=canonical]').getAttribute('href'), frontend + '/');
  for (const menu of seed.menus) {
    const links = [...document.querySelectorAll(menu.name === 'primary' ? 'header a' : 'footer a')];
    for (const item of menu.items) {
      assert.ok(links.some(link => link.textContent.trim() === item.label && link.getAttribute('href') === item.url), `${menu.name}: ${item.label} → ${item.url}`);
    }
  }
  const redirect = await fetch(frontend + '/home?source=menu', { redirect: 'manual' });
  assert.equal(redirect.status, 301);
  assert.equal(new URL(redirect.headers.get('location'), frontend).href, frontend + '/?source=menu');
  await html('/missing-official-page', 404);

  for (const { collection, slug, id } of entries) {
    const path = collection === 'projects' ? `/work/${slug}` : `/${slug}`;
    const row = await rest(`wp/v2/sp_${collection}/${id}`, { auth: false });
    assert.equal(row.status, 'publish');
    assert.equal(row.link.replace(/\/$/, ''), frontend + path);
    if (path === '/home') continue;
    const { document: detail } = parseHTML(await html(path));
    assert.equal(detail.querySelector('link[rel=canonical]').getAttribute('href'), frontend + path);
    urls.push(frontend + path);
  }
  // Verify every upstream image made it into this site's media library, including galleries.
  const sources = JSON.stringify(seed.content).match(/"\$media":/g) ?? [];
  assert.equal(media.length, sources.length);
  for (const attachment of media) {
    const response = await fetch(attachment.url);
    assert.equal(new URL(response.url).origin, new URL(backend).origin);
    assert.equal(response.status, 200);
    assert.equal(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'), attachment.sha256);
  }
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(frontend);
    const loaded = async locator => {
      await locator.scrollIntoViewIfNeeded();
      await expect(locator).toBeVisible();
      await expect.poll(() => locator.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
      assert.equal(await locator.evaluate(img => new URL(img.currentSrc).origin), new URL(backend).origin);
    };
    if (mode === 'marketing') {
      const hero = seed.content.pages[0].data.content[0];
      await expect(page.locator('h1')).toHaveText(hero.headline);
      assert.equal(document.querySelector('meta[name=description]').getAttribute('content'), hero.subheadline);
      const photo = media.find(item => item.source === hero.image.$media.url);
      assert.equal(document.querySelector('meta[property="og:image"]').getAttribute('content'), photo.url);
      await loaded(page.locator('.hero__media img'));
      await page.locator('header .nav__cta').click();
      await expect(page.locator('h1')).toHaveText(seed.content.pages.find(item => item.slug === 'contact').data.content[0].headline);
      await page.goto(frontend + '/pricing');
      await expect(page.getByRole('heading', { name: seed.content.pages.find(item => item.slug === 'pricing').data.content[0].headline })).toBeVisible();
      const homeId = entries.find(item => item.slug === 'home').id;
      const row = await rest(`spacepress/v1/pages/${homeId}`);
      assert.equal(row.content[0].layout, 'marketing_hero');
      assert.equal(row.content[0].image, photo.id);
      row.content[0].headline = 'A published WordPress hero edit';
      await rest(`spacepress/v1/pages/${homeId}`, { method: 'PATCH', body: { content: row.content } });
      await page.goto(frontend);
      await expect(page.locator('h1')).toHaveText(row.content[0].headline);
    } else {
      const project = seed.content.projects[0];
      const path = '/work/' + project.slug;
      await expect(page.locator('h1')).toHaveText(seed.content.pages[0].data.layout[0].text);
      await page.locator('header a[href="/work"]').click();
      const tag = project.taxonomies.tag[0];
      const filtered = parseHTML(await html('/work?tag=' + tag)).document;
      for (const item of seed.content.projects) {
        assert.equal(!!filtered.querySelector(`main a[href="/work/${item.slug}"]`), item.taxonomies.tag.includes(tag));
      }
      await html('/work?tag=missing-discipline', 404);
      await html('/work/missing-project', 404);
      const feed = new DOMParser().parseFromString(await html('/rss.xml'), 'text/xml');
      assert.deepEqual([...feed.querySelectorAll('item link')].map(link => link.textContent), seed.content.projects.map(item => frontend + '/work/' + item.slug));
      urls.push(frontend + '/work', frontend + '/work?tag=' + tag, frontend + '/rss.xml');
      await page.locator(`main a[href="${path}"]`).first().click();
      await expect(page.locator('h1')).toHaveText(project.data.title);
      await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', project.data.summary);
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', media.find(item => item.source === project.data.featured_image.$media.url).url);
      await loaded(page.locator('.case-cover img'));
      const gallery = page.locator('.case-gallery figure');
      await expect(gallery).toHaveCount(project.data.gallery.length);
      for (const [index, figure] of project.data.gallery.entries()) {
        await expect(gallery.nth(index)).toContainText(figure.caption);
        await loaded(gallery.nth(index).locator('img'));
      }
      await expect(page.locator('.case-body li').first()).toHaveText(project.data.content.find(block => block.listItem).children[0].text);
      const id = entries.find(item => item.slug === project.slug).id;
      await rest(`wp/v2/sp_projects/${id}`, { method: 'POST', body: { title: 'A published WordPress case study edit', acf: { sp_seoDescription: 'Updated in WordPress' } } });
      await page.reload();
      await expect(page.locator('h1')).toHaveText('A published WordPress case study edit');
      await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', 'Updated in WordPress');
    }
    await page.screenshot({ path: join(evidence, mode + '-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(frontend);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${mode}: mobile overflow`);
    await page.screenshot({ path: join(evidence, mode + '-mobile.png'), fullPage: true });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
  return urls;
}
