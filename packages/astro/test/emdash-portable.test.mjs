// Pure helpers of the portable text renderers. Runs without a site:
//   node --test packages/astro/test/emdash-portable.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveBlockRenderer } from "../src/emdash/portable/components/blocks.ts";
import { buildHtmlBlockFrame, htmlBlockFrameSrc } from "../src/emdash/portable/utils/html-block.ts";

test("block renderers come from own properties only", () => {
  const hero = () => "hero";
  const fallback = () => "fallback";
  const block = (_type) => ({ _type, _version: 1, _key: "k" });
  assert.deepEqual(resolveBlockRenderer(block("hero"), { hero }, fallback, false), { kind: "component", component: hero });
  for (const type of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
    assert.deepEqual(resolveBlockRenderer(block(type), {}, fallback, false), { kind: "fallback", component: fallback }, type);
  }
  assert.deepEqual(resolveBlockRenderer(block("toString"), {}, undefined, false), { kind: "none" });
  assert.deepEqual(resolveBlockRenderer(block("toString"), {}, fallback, true), { kind: "diagnostic" });
  const own = () => "own";
  assert.deepEqual(resolveBlockRenderer(block("toString"), { toString: own }, fallback, false), { kind: "component", component: own });
});

test("an isolated frame is a data: URL that carries no page URL", () => {
  const frame = buildHtmlBlockFrame({ html: "<p>x</p>", js: "document.querySelector('base')?.remove()", base: "https://example.test/" });
  assert.match(frame, /<base href="https:\/\/example\.test\/" target="_top">/);
  assert.match(buildHtmlBlockFrame({ html: "" }), /<base href="\/" target="_top">/);
  assert.match(buildHtmlBlockFrame({ html: "", base: 'x"><script>' }), /<base href="x&#34;&#62;&#60;script&#62;"/);
  const src = htmlBlockFrameSrc(frame);
  assert.match(src, /^data:text\/html;charset=utf-8,/);
  assert.doesNotMatch(src, /[<>"]/);
  assert.equal(decodeURIComponent(src.slice(src.indexOf(",") + 1)), frame);
});
