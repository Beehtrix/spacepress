import assert from "node:assert/strict";

const storeFile = (name) => new RegExp(`/${name}\\.[a-f0-9]{12}\\.js(?:\\?|$)`);
const live = /\/_live(?:\?|$)/;
const like = /\/clients\/like\/run(?:\?|$)/;

export async function checkDeferredIslands(browser, base) {
  const html = await browser.newPage({ javaScriptEnabled: false });
  try {
    await html.goto(new URL("deferred", base).href);
    assert.equal(await html.locator("#visible button").textContent(), "Likes 0");
    assert.ok(await html.locator("#visible li").count(), "PHP supplied the live rows without JavaScript");
  } finally {
    await html.close();
  }

  for (const navigate of [false, true]) {
    const page = await browser.newPage();
    const errors = [];
    const requests = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => {
      if (["warning", "error"].includes(message.type())) errors.push(message.text());
    });
    page.on("request", (request) => requests.push(decodeURIComponent(request.url())));
    const hits = (pattern) => requests.filter((url) => pattern.test(url)).length;
    try {
      // Hold the idle callback so its fetch has an observable before/after. Use the real
      // IntersectionObserver, matchMedia, focus handling and Interactivity router.
      await page.addInitScript(() => {
        const callbacks = new Map();
        let next = 0;
        window.requestIdleCallback = (callback) => { callbacks.set(++next, callback); return next; };
        window.cancelIdleCallback = (id) => callbacks.delete(id);
        window.hasIdle = () => callbacks.size > 0;
        window.runIdle = () => { for (const callback of callbacks.values()) callback(); };
      });
      await page.goto(new URL(navigate ? "deferred/start" : "deferred", base).href, { waitUntil: "networkidle" });
      if (navigate) {
        await page.evaluate(() => { window.originalDocument = document; });
        await page.getByText("Open islands").click();
      }
      const button = page.locator("#visible button");
      await button.waitFor({ state: "attached" });
      assert.equal(await button.textContent(), "Likes 0");
      assert.equal(await page.locator("#visible output").textContent(), "0/-1");
      assert.ok(await page.locator("#visible li").count(), "live rows rendered by PHP");
      await page.waitForFunction(() => document.querySelector("#idle")?.textContent === "waiting");
      await page.waitForLoadState("networkidle");
      for (const pattern of [storeFile("visible"), storeFile("idle"), storeFile("media"), /\/live\.js/, /\/spacepress-client\.js/, live, like]) {
        assert.equal(hits(pattern), 0, `unexpected initial request matching ${pattern}: ${requests}`);
      }
      if (navigate) assert.equal(await page.evaluate(() => document === window.originalDocument), true);

      assert.equal(hits(storeFile("openwindow")), 1, "popup actions load eagerly");
      const beforeCancel = page.url();
      await page.locator("#cancel").click();
      await page.waitForFunction(() => document.querySelector("#cancel")?.textContent === "1");
      assert.equal(page.url(), beforeCancel, "eager handler prevented the native navigation");

      await page.waitForFunction(() => window.hasIdle());
      await page.evaluate(() => window.runIdle());
      await page.waitForFunction(() => document.querySelector("#idle").textContent === "active");
      assert.equal(hits(storeFile("idle")), 1);

      if (navigate) {
        // Keyboard activation during the module download must reach the original action once.
        let release;
        const held = new Promise((resolve) => { release = resolve; });
        await page.route(storeFile("visible"), async (route) => { await held; await route.continue(); });
        const requested = page.waitForRequest((request) => storeFile("visible").test(request.url()));
        await button.evaluate((element) => element.focus({ preventScroll: true }));
        await requested;
        await page.keyboard.press("Enter");
        assert.equal(hits(like), 0);
        release();
      } else {
        const requested = page.waitForRequest((request) => storeFile("visible").test(request.url()));
        await button.scrollIntoViewIfNeeded();
        await requested;
        await page.waitForFunction(() => document.querySelector("#visible output").textContent === "1/0");
        await button.click();
      }
      await page.waitForFunction(() => document.querySelector("#visible output").textContent === "1/109");
      assert.equal(await button.textContent(), "Likes 109");
      assert.equal(hits(like), 1);
      assert.equal(hits(storeFile("visible")), 1);
      await page.waitForFunction(() => performance.getEntriesByType("resource").some(({ name }) => name.includes("/_live")));
      assert.ok(hits(live) >= 1, "useLive subscribed after activation");

      assert.equal(hits(storeFile("media")), 0);
      const mediaRequest = page.waitForRequest((request) => storeFile("media").test(request.url()));
      await page.setViewportSize({ width: 1600, height: 720 });
      await mediaRequest;
      await page.locator("#media").click();
      await page.waitForFunction(() => document.querySelector("#media").textContent === "1");
      assert.equal(hits(storeFile("media")), 1);
      assert.deepEqual(errors, []);
    } catch (error) {
      throw new Error(`deferred islands (router=${navigate}): ${error.message}\n${errors.join("\n")}\n${requests.join("\n")}`, { cause: error });
    } finally {
      await page.close();
    }
  }

  const fallback = await browser.newPage();
  try {
    await fallback.addInitScript(() => {
      window.IntersectionObserver = undefined;
      window.requestIdleCallback = undefined;
      window.matchMedia = undefined;
    });
    await fallback.goto(new URL("deferred", base).href);
    await fallback.waitForFunction(() => document.querySelector("#visible output")?.textContent === "1/0" && document.querySelector("#idle")?.textContent === "active");
    await fallback.waitForLoadState("networkidle");
    assert.ok(await fallback.evaluate(() => performance.getEntriesByType("resource").some(({ name }) => /\/media\.[a-f0-9]+\.js/.test(name))));
  } finally {
    await fallback.close();
  }

  // A user activates a button and leaves before its implementation is available. The old
  // page's action and live subscription must never start on the new page.
  const leaving = await browser.newPage();
  const requests = [];
  leaving.on("request", (request) => requests.push(decodeURIComponent(request.url())));
  try {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await leaving.route(storeFile("visible"), async (route) => { await held; await route.continue(); });
    await leaving.goto(new URL("deferred", base).href, { waitUntil: "networkidle" });
    await leaving.evaluate(() => { window.originalDocument = document; });
    const requested = leaving.waitForRequest((request) => storeFile("visible").test(request.url()));
    await leaving.locator("#visible button").evaluate((element) => element.click());
    await requested;
    await leaving.getByText("Leave islands").click();
    await leaving.getByText("Open islands").waitFor();
    assert.equal(await leaving.evaluate(() => document === window.originalDocument), true);
    const response = leaving.waitForResponse((response) => storeFile("visible").test(response.url()));
    release();
    await response;
    await leaving.waitForLoadState("networkidle");
    assert.deepEqual(requests.filter((url) => live.test(url) || like.test(url)), []);
  } finally {
    await leaving.close();
  }
}
