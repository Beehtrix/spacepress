// Usage: node editor-blocks.mjs <site url>
// Components in Markdown in the block editor (tests/app_router.rs
// `component_blocks_edit_in_the_block_editor`), in Chromium (playwright-core, pinned by
// tests/differential/client/package.json): signs in as the harness's admin, opens a new Page,
// inserts the fixture's `Badge` (props only), `Callout` (children: inner blocks) and `Plans` (a list,
// a link), edits their props on the canvas and in the sidebar, saves, and prints JSON.
import { createRequire } from "node:module";
import { chromiumPath } from "./chromium.mjs";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const executablePath = chromiumPath();
const [url] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath });
const out = { errors: [] };
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  page.on("pageerror", (e) => out.errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") out.errors.push(m.text()); });
  page.on("response", (r) => { if (r.status() >= 400 && !r.url().endsWith("favicon.ico")) out.errors.push(`${r.status()} ${r.url()}`); });

  await page.goto(`${url}/wp-login.php`);
  // wp-login.php focuses and selects its username field 200 ms after it loads; a fill that lands on
  // that moment types the password over the username. Fill until both fields hold their text.
  for (let attempt = 0; ; attempt++) {
    await page.fill("#user_login", "admin");
    await page.fill("#user_pass", "spacepress-test-admin");
    if ((await page.inputValue("#user_login")) === "admin" && (await page.inputValue("#user_pass")) === "spacepress-test-admin") break;
    if (attempt === 20) throw new Error("the WordPress sign-in form would not keep its values");
  }
  await Promise.all([page.waitForNavigation(), page.click("#wp-submit")]);
  await page.goto(`${url}/wp-admin/post-new.php?post_type=page`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.wp?.data?.select("core/editor")?.getCurrentPostId?.() && window.wp.blocks.getBlockTypes().length > 0, null, { timeout: 60000 });
  // The welcome guide covers the editor on a first visit.
  await page.evaluate(() => window.wp.data.dispatch("core/preferences").set("core/edit-post", "welcomeGuide", false));

  // What the editor knows of each block: registered, with its attributes.
  out.types = await page.evaluate(() => Object.fromEntries(["docskind/badge", "docskind/callout", "docskind/plans"].map((name) => {
    const type = window.wp.blocks.getBlockType(name);
    return [name, type === undefined ? null : Object.keys(type.attributes).filter((key) => !["lock", "metadata", "className", "style"].includes(key)).sort()];
  })));

  // A Badge with props: the canvas shows the component as the server renders it.
  const badge = await page.evaluate(() => {
    const block = window.wp.blocks.createBlock("docskind/badge", { label: "New", count: 3 });
    window.wp.data.dispatch("core/block-editor").insertBlocks(block);
    return block.clientId;
  });
  const canvas = () => page.frameLocator("iframe[name='editor-canvas']");
  // The block shows the component as the server renders it, each prop it shows marked for editing.
  const preview = () => canvas().locator(`[data-block='${badge}'] .sp-inline-preview`);
  const shown = async () => preview().evaluate((n) => n.innerHTML.replace(/ (tabindex|role|aria-label)="[^"]*"/g, ""));
  await canvas().locator(`[data-block='${badge}'] .badge`).waitFor({ timeout: 30000 });
  out.badgePreview = await shown();
  // Selected, its props are fields in the sidebar, and changing one re-renders the preview.
  await page.evaluate((id) => window.wp.data.dispatch("core/block-editor").selectBlock(id), badge);
  await page.evaluate(() => window.wp.data.dispatch("core/edit-post").openGeneralSidebar("edit-post/block"));
  const sidebar = page.locator(".block-editor-block-inspector");
  await sidebar.getByLabel("Label", { exact: true }).waitFor({ timeout: 30000 });
  out.badgeFields = await Promise.all(["Label", "Count"].map((name) => sidebar.getByLabel(name, { exact: true }).count()));
  // Clicked on the canvas, the label is typed in place; the preview follows once it is done.
  await canvas().locator(`[data-block='${badge}'] [data-sp-edit='label']`).click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Fresh");
  await page.keyboard.press("Enter");
  out.badgeTyped = await page.evaluate((id) => window.wp.data.select("core/block-editor").getBlockAttributes(id).label, badge);
  await sidebar.getByLabel("Count", { exact: true }).fill("4");
  await canvas().locator(`[data-block='${badge}'] .badge`, { hasText: "4" }).waitFor({ timeout: 30000 });
  out.badgeEdited = await shown();

  // A Callout holds inner blocks, edited in place; its props are fields in the sidebar too.
  const callout = await page.evaluate(() => {
    const { createBlock } = window.wp.blocks;
    const block = createBlock("docskind/callout", { type: "warning" }, [createBlock("core/paragraph", { content: "Mind the gap." })]);
    window.wp.data.dispatch("core/block-editor").insertBlocks(block);
    window.wp.data.dispatch("core/block-editor").selectBlock(block.clientId);
    return block.clientId;
  });
  await canvas().locator(`[data-block='${callout}'] [data-type='core/paragraph']`).waitFor({ timeout: 30000 });
  out.calloutInner = await canvas().locator(`[data-block='${callout}'] [data-type='core/paragraph']`).innerText();
  await sidebar.getByLabel("Type", { exact: true }).waitFor({ timeout: 30000 });
  out.calloutFields = await Promise.all(["Type", "Title"].map((name) => sidebar.getByLabel(name, { exact: true }).count()));
  // The inner blocks sit where the component places its children.
  out.calloutPlaced = await canvas().locator(`[data-block='${callout}'] aside.callout .callout-body [data-type='core/paragraph']`).count();

  // A Status that renders nothing yet still has a box to select, and its optional choice starts
  // unset: the select shows the empty choice, and picking one then clearing it unsets it again.
  const status = await page.evaluate(() => {
    const block = window.wp.blocks.createBlock("docskind/status", {});
    window.wp.data.dispatch("core/block-editor").insertBlocks(block);
    window.wp.data.dispatch("core/block-editor").selectBlock(block.clientId);
    return block.clientId;
  });
  await canvas().locator(`[data-block='${status}'] .spacepress-block-preview`).waitFor({ timeout: 30000 });
  out.statusEmpty = await canvas().locator(`[data-block='${status}'] .sp-inline-preview`).innerText();
  const kind = sidebar.getByLabel("Kind", { exact: true });
  await kind.waitFor({ timeout: 30000 });
  out.statusKind = [await kind.inputValue()];
  await kind.selectOption("live");
  out.statusKind.push(await page.evaluate((id) => window.wp.data.select("core/block-editor").getBlockAttributes(id).kind ?? null, status));
  await kind.selectOption("");
  out.statusKind.push(await page.evaluate((id) => window.wp.data.select("core/block-editor").getBlockAttributes(id).kind ?? null, status));
  // A text prop typed then cleared leaves nothing the file would write.
  const label = sidebar.getByLabel("Label", { exact: true });
  await label.fill("Shipped");
  await canvas().locator(`[data-block='${status}'] .status`, { hasText: "Shipped" }).waitFor({ timeout: 30000 });
  await label.fill("");
  await canvas().locator(`[data-block='${status}'] .spacepress-block-preview`).waitFor({ timeout: 30000 });
  out.statusCleared = await page.evaluate((id) => window.wp.data.select("core/block-editor").getBlockAttributes(id).label ?? null, status);

  // Plans: a list of objects and a link, edited on the canvas.
  const plans = await page.evaluate(() => {
    const block = window.wp.blocks.createBlock("docskind/plans", { heading: "Pick", ctaLabel: "Start", ctaHref: "/start", tiers: [{ name: "Free", price: 0 }, { name: "Pro", price: 9 }] });
    window.wp.data.dispatch("core/block-editor").insertBlocks(block);
    window.wp.data.dispatch("core/block-editor").selectBlock(block.clientId);
    return block.clientId;
  });
  const plan = (selector) => canvas().locator(`[data-block='${plans}'] ${selector}`);
  await plan("[data-sp-edit='tiers.1.name']").waitFor({ timeout: 30000 });
  out.plansMarked = await plan(".sp-inline-preview").evaluate((n) => [...n.querySelectorAll("[data-sp-edit], [data-sp-edit-item], [data-sp-edit-list], [data-sp-edit-link]")].map((e) => [e.tagName.toLowerCase(), ...["data-sp-edit", "data-sp-edit-item", "data-sp-edit-list", "data-sp-edit-link"].filter((a) => e.hasAttribute(a)).map((a) => e.getAttribute(a))]));
  // The second tier's name, typed in place.
  await plan("[data-sp-edit='tiers.1.name']").click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("Team");
  await page.keyboard.press("Enter");
  // The tier's own controls: move it up.
  await page.locator(".sp-inline-item button[aria-label='Move up']").click();
  // The link: its URL in the popover.
  await plan("a.cta").click();
  await page.keyboard.press("Escape");
  await plan("a.cta").click();
  const linkUrl = page.locator(".sp-inline-link input");
  await linkUrl.waitFor({ timeout: 30000 });
  await linkUrl.fill("/signup");
  out.plansAttributes = await page.evaluate((id) => window.wp.data.select("core/block-editor").getBlockAttributes(id), plans);
  await canvas().locator(`[data-block='${plans}'] [data-sp-edit='tiers.0.name']`, { hasText: "Team" }).waitFor({ timeout: 30000 });
  out.plansShown = await plan(".sp-inline-preview").evaluate((n) => [...n.querySelectorAll("li.tier")].map((li) => li.textContent));

  // Saved, the post holds the blocks as stored blocks.
  await page.evaluate(() => {
    window.wp.data.dispatch("core/editor").editPost({ title: "Blocks in the editor", status: "publish" });
    return window.wp.data.dispatch("core/editor").savePost();
  });
  await page.waitForFunction(() => !window.wp.data.select("core/editor").isSavingPost() && !window.wp.data.select("core/editor").isEditedPostDirty(), null, { timeout: 30000 });
  out.saved = await page.evaluate(() => window.wp.data.select("core/editor").getCurrentPostAttribute("content"));
  const link = await page.evaluate(() => window.wp.data.select("core/editor").getCurrentPostAttribute("link"));
  // The page as a visitor sees it: each block rendered by its component.
  const visitor = await browser.newPage();
  await visitor.goto(link);
  out.rendered = await visitor.evaluate(() => [...document.querySelectorAll("span.badge, aside.callout, em.status, section.plans")].map((n) => n.outerHTML.replace(/\s+/g, " ")));
  // Written back as Markdown, a cleared prop isn't a tag attribute.
  out.markdown = await page.evaluate(async (id) => (await window.wp.apiFetch({ path: `/wp/v2/pages/${id}?context=edit` })).content.raw, await page.evaluate(() => window.wp.data.select("core/editor").getCurrentPostId()));
} catch (e) {
  out.errors.push(String(e.stack ?? e));
} finally {
  await browser.close();
}
console.log(JSON.stringify(out));
