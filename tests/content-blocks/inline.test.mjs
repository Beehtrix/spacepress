// Inline editing of component blocks (runtime/SpacePress/Content/client/inline.js), on happy-dom:
// the marks the server's preview carries (SpacePress\Content\Blocks::mark, the same vector as
// tests/php/content_blocks_test.php), the `data-sp-edit*` attributes annotate() puts on the
// elements that show each prop, and the attribute edits the editor makes by path.
//
// Run: npm ci --prefix tests/content-blocks && node --test tests/content-blocks/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Window } from "happy-dom";

const require = createRequire(import.meta.url);
const inline = require("../../runtime/SpacePress/Content/client/inline.js");
const { mark } = inline;

// The fields Rust's content_blocks::block gives a Pricing and a Hero component.
const fields = {
  heading: { kind: "text", label: "Heading" },
  image: { kind: "media", label: "Image" },
  imageAlt: { kind: "text", label: "Image alt" },
  ctaLabel: { kind: "text", label: "Cta label" },
  ctaHref: { kind: "url", label: "Cta href" },
  dark: { kind: "boolean", label: "Dark" },
  tiers: {
    kind: "list",
    label: "Tiers",
    item: {
      kind: "object",
      label: "",
      required: ["name", "price"],
      fields: {
        name: { kind: "text", label: "Name" },
        price: { kind: "number", label: "Price" },
        plan: { kind: "choice", label: "Plan", options: ["monthly", "yearly"] },
        features: { kind: "list", label: "Features", item: { kind: "text", label: "" } },
      },
    },
  },
};

function render(html) {
  const window = new Window();
  const root = window.document.createElement("div");
  root.innerHTML = html;
  inline.annotate(root, fields);
  return root;
}

test("a mark spells its path in invisible characters, as the server writes it", () => {
  assert.equal(mark("t", "Hi"), "⁣‌⁠‌​⁢Hi⁤");
  assert.equal(mark("t", "/a", true), "/a⁣‌⁠‌​⁤");
  const parsed = inline.parse("Say " + mark("tiers.0.name", "Pro") + "!" + mark("ctaHref", "/go", true));
  assert.equal(parsed.clean, "Say Pro!/go");
  assert.deepEqual(parsed.marks, [
    { path: "tiers.0.name", text: "Pro", start: 4, end: 7, whole: true },
    { path: "ctaHref", url: true },
  ]);
  assert.equal(inline.strip(mark("a", "x") + mark("b", "/y", true)), "x/y");
});

test("text marks the element that shows it, or a span when it shares its text", () => {
  const root = render(`<header class="hero"><h1>${mark("heading", "Ship faster")}</h1><p>By ${mark("ctaLabel", "us")}, today.</p></header>`);
  const h1 = root.querySelector("h1");
  assert.equal(h1.getAttribute("data-sp-edit"), "heading");
  assert.equal(h1.textContent, "Ship faster");
  const span = root.querySelector("p [data-sp-edit]");
  assert.equal(span.tagName, "SPAN");
  assert.equal(span.getAttribute("data-sp-edit"), "ctaLabel");
  assert.equal(root.querySelector("p").textContent, "By us, today.");
  // Nothing invisible is left: the preview looks as the page will.
  assert.doesNotMatch(root.innerHTML, /[⁠-⁤​-‍]/);
});

test("a picture is marked where its src is, and a link with its label", () => {
  const root = render(
    `<header><img src="${mark("image", "https://example.com/a.jpg", true)}" alt="${mark("imageAlt", "A")}"><a class="cta" href="${mark("ctaHref", "/start", true)}">${mark("ctaLabel", "Start")}</a></header>`
  );
  const img = root.querySelector("img");
  assert.equal(img.getAttribute("src"), "https://example.com/a.jpg");
  assert.equal(img.getAttribute("data-sp-edit-media"), "image");
  // Alt text is no element's text: the mark is only removed, and the sidebar edits it.
  assert.equal(img.getAttribute("alt"), "A");
  const a = root.querySelector("a");
  assert.equal(a.getAttribute("href"), "/start");
  assert.equal(a.getAttribute("data-sp-edit-url"), "ctaHref");
  assert.equal(a.getAttribute("data-sp-edit"), "ctaLabel");
  assert.equal(a.getAttribute("data-sp-edit-link"), "ctaLabel|ctaHref");
});

test("a link around one labelled element links that label", () => {
  const root = render(`<a href="${mark("ctaHref", "/x", true)}"><span class="icon"></span><b>${mark("ctaLabel", "Go")}</b></a>`);
  assert.equal(root.querySelector("a").getAttribute("data-sp-edit-link"), "ctaLabel|ctaHref");
  assert.equal(root.querySelector("b").getAttribute("data-sp-edit"), "ctaLabel");
});

test("list items are marked at the largest element that shows only them, and the list at their parent", () => {
  const tier = (i, name, features) =>
    `<li class="tier"><h3>${mark(`tiers.${i}.name`, name)}</h3><p>$9/mo</p><ul>${features.map((f, j) => `<li>${mark(`tiers.${i}.features.${j}`, f)}</li>`).join("")}</ul></li>`;
  const root = render(`<section><h2>${mark("heading", "Plans")}</h2><ul class="tiers">${tier(0, "Free", ["One"])}${tier(1, "Pro", ["One", "Two"])}</ul></section>`);
  const tiers = [...root.querySelectorAll("li.tier")];
  assert.deepEqual(tiers.map((t) => t.getAttribute("data-sp-edit-item")), ["tiers.0", "tiers.1"]);
  assert.equal(root.querySelector("ul.tiers").getAttribute("data-sp-edit-list"), "tiers");
  // A nested list's items, inside the item of the outer one.
  const features = [...tiers[1].querySelectorAll("ul li")];
  assert.deepEqual(features.map((f) => f.getAttribute("data-sp-edit-item")), ["tiers.1.features.0", "tiers.1.features.1"]);
  assert.equal(tiers[1].querySelector("ul").getAttribute("data-sp-edit-list"), "tiers.1.features");
  // The heading belongs to no item, so the section isn't one.
  assert.equal(root.querySelector("section").hasAttribute("data-sp-edit-item"), false);
  assert.equal(root.querySelector("h2").getAttribute("data-sp-edit"), "heading");
});

test("lists() names the lists a path sits in, by the fields", () => {
  assert.deepEqual(inline.lists("tiers.1.features.0", fields), [["tiers", 1], ["tiers.1.features", 0]]);
  assert.deepEqual(inline.lists("heading", fields), []);
});

test("an edit by path copies what it changes, and a cleared top-level prop is unset", () => {
  const attributes = { heading: "Plans", tiers: [{ name: "Free", price: 0 }, { name: "Pro", price: 9, features: ["a"] }] };
  const frozen = structuredClone(attributes);
  const changed = inline.change(attributes, "tiers.1.features.0", "b");
  assert.deepEqual(changed, { tiers: [{ name: "Free", price: 0 }, { name: "Pro", price: 9, features: ["b"] }] });
  assert.notEqual(changed.tiers, attributes.tiers);
  assert.equal(changed.tiers[0], attributes.tiers[0]);
  assert.deepEqual(attributes, frozen);
  assert.deepEqual(inline.change(attributes, "heading", ""), { heading: undefined });
  assert.deepEqual(inline.change({}, "cta.href", "/x"), { cta: { href: "/x" } });
  assert.deepEqual(inline.change({}, "tiers.0.name", "A"), { tiers: [{ name: "A" }] });
  assert.equal(inline.get(attributes, "tiers.1.features.0"), "a");
  assert.equal(inline.get(attributes, "tiers.5.name"), undefined);
});

test("list edits: a new item has its required fields, and items move and go", () => {
  assert.deepEqual(inline.empty(fields.tiers.item), { name: "", price: 0 });
  assert.deepEqual(inline.empty({ kind: "choice", options: ["a", "b"] }), "a");
  assert.deepEqual(inline.add(["a", "c"], "b", 0), ["a", "b", "c"]);
  assert.deepEqual(inline.add(undefined, "a"), ["a"]);
  assert.deepEqual(inline.move(["a", "b", "c"], 0, 1), ["b", "a", "c"]);
  assert.deepEqual(inline.move(["a", "b"], 0, -1), ["a", "b"]);
  assert.deepEqual(inline.remove(["a", "b", "c"], 1), ["a", "c"]);
});

test("a picture's alt text is the field beside it", () => {
  assert.equal(inline.alt(fields, "image"), "imageAlt");
  assert.equal(inline.alt({ photo: { kind: "object", fields: { url: { kind: "media" }, alt: { kind: "text" } } } }, "photo.url"), "photo.alt");
  assert.equal(inline.alt(fields, "tiers.0.name"), null);
  assert.equal(inline.field(fields, "tiers.3.features.0").kind, "text");
});

test("annotate works on an inert template's content, as the editor uses it", () => {
  const window = new Window();
  const template = window.document.createElement("template");
  template.innerHTML = `<h1>${mark("heading", "Hi")}</h1><img src="${mark("image", "/a.png", true)}">`;
  inline.annotate(template.content, fields);
  assert.equal(template.content.querySelector("h1").getAttribute("data-sp-edit"), "heading");
  assert.equal(template.content.querySelector("img").getAttribute("src"), "/a.png");
});

// Post-merge review of #659: inline edits never store what the preview shows in place of the value.

function renderWith(html, attributes) {
  const window = new Window();
  const root = window.document.createElement("div");
  root.innerHTML = html;
  inline.annotate(root, fields, attributes);
  return root;
}

test("text the component shows as stored is editable in place", () => {
  const root = renderWith("<h2>" + mark("heading", "Plans") + "</h2>", { heading: "Plans" });
  assert.equal(root.querySelector("h2").getAttribute("data-sp-edit"), "heading");
  assert.equal(root.textContent, "Plans");
});

test("text the component shortens or transforms is left to the sidebar", () => {
  // `heading.slice(0, 5)` and `heading.toUpperCase()`: the marks hold the shown text, not the value.
  for (const shown of ["A ver", "A VERY LONG HEADING"]) {
    const root = renderWith("<h2>" + mark("heading", shown) + "</h2>", { heading: "A very long heading" });
    assert.equal(root.querySelector("[data-sp-edit]"), null, shown);
    assert.equal(root.textContent, shown, "the marks are still removed");
  }
});

test("a text mark whose end is in another text node is left to the sidebar", () => {
  // The component split the marked string across elements: no single node holds the prop.
  const marked = mark("heading", "Plans");
  const cut = marked.length - 2;
  const root = renderWith("<h2>" + marked.slice(0, cut) + "<em>" + marked.slice(cut) + "</em></h2>", { heading: "Plans" });
  assert.equal(root.querySelector("[data-sp-edit]"), null);
  assert.equal(root.textContent, "Plans");
});

test("a path with non-ASCII characters round-trips through its mark", () => {
  const fieldsUtf8 = { başlık: { kind: "text", label: "Başlık" } };
  const window = new Window();
  const root = window.document.createElement("div");
  root.innerHTML = "<p>" + mark("başlık", "Merhaba") + "</p>";
  inline.annotate(root, fieldsUtf8, { başlık: "Merhaba" });
  assert.equal(root.querySelector("p").getAttribute("data-sp-edit"), "başlık");
  assert.equal(inline.parse(mark("başlık", "x")).marks[0].path, "başlık");
});

test("a cleared required field inside an object keeps its empty value", () => {
  assert.equal(inline.cleared(fields, "tiers.0.name"), "");
  assert.equal(inline.cleared(fields, "tiers.0.price"), 0);
  assert.equal(inline.cleared(fields, "tiers.0.plan"), undefined, "an optional field is unset");
  assert.equal(inline.cleared(fields, "heading"), undefined, "a top-level prop is unset");
  const attributes = { tiers: [{ name: "Pro", price: 9 }] };
  const next = inline.change(attributes, "tiers.0.name", inline.cleared(fields, "tiers.0.name"));
  assert.deepEqual(next, { tiers: [{ name: "", price: 9 }] });
});
