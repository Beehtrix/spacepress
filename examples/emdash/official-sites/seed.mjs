// Imports a pinned upstream seed.json into a SpacePress site through its API (`/wp-json/spacepress/v1`) as the
// administrator: settings, the primary menu, categories, tags, byline credits, the widget areas,
// posts and pages with their terms, and the posts' cover images. Test seeding only: nothing here
// runs when the template serves pages.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
/** A link target the seed may write: http(s) and mailto only. */
const safeHref = (href) => (/^(https?:|mailto:|\/)/i.test(href ?? '') ? escape(href) : '#');

/** The seed's Portable Text as WordPress block markup. */
export function blocksHtml(blocks = []) {
  const output = [];
  let list = [];
  const flushList = () => {
    if (list.length) output.push(`<!-- wp:list --><ul class="wp-block-list">${list.join('')}</ul><!-- /wp:list -->`);
    list = [];
  };
  for (const block of blocks) {
    if (block._type !== 'block') throw new Error(`Unsupported upstream seed block: ${block._type}`);
    const style = block.style ?? 'normal';
    const tag = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote'].includes(style) ? style : 'p';
    const text = (block.children ?? []).map((span) => {
      let part = escape(span.text ?? '');
      for (const mark of span.marks ?? []) {
        if (mark === 'strong') part = `<strong>${part}</strong>`;
        else if (mark === 'em') part = `<em>${part}</em>`;
        else if (mark === 'code') part = `<code>${part}</code>`;
        else {
          const def = (block.markDefs ?? []).find((d) => d._key === mark && d._type === 'link');
          if (def) part = `<a href="${safeHref(def.href)}">${part}</a>`;
        }
      }
      return part;
    }).join('');
    if (block.listItem) {
      if (block.listItem !== 'bullet' || (block.level ?? 1) !== 1) throw new Error('Unsupported official seed list style.');
      list.push(`<!-- wp:list-item --><li>${text}</li><!-- /wp:list-item -->`);
      continue;
    }
    flushList();
    const name = tag.startsWith('h') ? 'heading' : tag === 'blockquote' ? 'quote' : 'paragraph';
    const attrs = name === 'heading' ? ` {"level":${tag.slice(1)}}` : '';
    const cls = name === 'heading' ? ' class="wp-block-heading"' : name === 'quote' ? ' class="wp-block-quote"' : '';
    output.push(`<!-- wp:${name}${attrs} --><${tag}${cls}>${text}</${tag}><!-- /wp:${name} -->`);
  }
  flushList();
  return output.join('\n\n');
}

export async function seed({ backend, authorization, mode, seedFile, wp }) {
  const data = JSON.parse(await readFile(seedFile, 'utf8'));
  async function api(method, path, body, headers = {}) {
    const init = { method, headers: { authorization, ...headers } };
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(body); }
    const response = await fetch(`${backend}${path}`, init);
    const json = await response.json();
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(json)}`);
    return json.data ?? json;
  }
  const first = (path, ...rest) => api(rest.length ? rest[0] : 'GET', `/wp-json/spacepress/v1${path}`, ...rest.slice(1));

  await first('/settings', 'PATCH', { title: data.settings.title, tagline: data.settings.tagline });
  await wp('option', 'update', 'comment_moderation', '1');
  await wp('option', 'update', 'comment_previously_approved', '0');
  // Menus: WordPress's own, at the `primary` location the mu-plugin registers.
  await wp('option', 'update', 'sp_official_menu_locations', JSON.stringify(Object.fromEntries((data.menus ?? []).map(menu => [menu.name, menu.label]))), '--format=json');
  for (const menu of data.menus ?? []) {
    const id = await wp('menu', 'create', menu.label, '--porcelain');
    for (const item of menu.items) await wp('menu', 'item', 'add-custom', id, item.label, item.url, ...(item.cssClasses ? [`--classes=${item.cssClasses}`] : []));
    await wp('menu', 'location', 'assign', id, menu.name);
  }
  const terms = { category: {}, tag: {} };
  for (const taxonomy of data.taxonomies ?? []) {
    for (const term of taxonomy.terms) terms[taxonomy.name][term.slug] = (await first(`/${taxonomy.name}`, 'POST', { name: term.label, slug: term.slug })).id;
  }
  const credits = {};
  for (const byline of data.bylines ?? []) credits[byline.id] = (await first('/credits', 'POST', { name: byline.displayName, slug: byline.slug, isGuest: byline.isGuest ?? false, description: byline.bio ?? "" })).id;
  if (data.widgetAreas) await first('/widgets', 'PATCH', { areas: data.widgetAreas });
  if (mode === 'marketing' || mode === 'portfolio') return seedSections(data, first, mode, terms);
  return seedContent(data, first, mode, { terms, credits });
}

async function seedContent(data, first, mode, { terms = {}, credits = {} }) {
  const entries = [];
  const media = [];
  for (const [collection, list] of Object.entries(data.content)) {
    for (const [index, item] of list.entries()) {
      const body = {
        title: item.data.title,
        slug: item.slug,
        body: blocksHtml(item.data.content ?? []),
        status: item.status === 'published' ? 'published' : 'draft',
        // Newest first, as the seed lists them.
        ...(item.status === 'published' ? { publishedAt: new Date(Date.now() - (index + 1) * 86_400_000).toISOString() } : {}),
        ...(collection === 'posts' ? { excerpt: item.data.excerpt ?? '' } : {}),
      };
      if (collection === 'posts') {
        body.category = (item.taxonomies?.category ?? []).map((slug) => terms.category[slug]);
        body.tag = (item.taxonomies?.tag ?? []).map((slug) => terms.tag[slug]);
        body.credits = (item.bylines ?? []).map((c) => credits[c.byline]);
        body.creditRoles = Object.fromEntries((item.bylines ?? []).filter((c) => c.roleLabel).map((c) => [credits[c.byline], c.roleLabel]));
      }
      const row = await first(`/${collection}`, 'POST', body);
      entries.push({ id: row.id, collection, slug: item.slug, image: item.data.featured_image?.$media ?? null });
    }
  }
  for (const entry of entries) {
    if (!entry.image) continue;
    const uploaded = await uploadMedia(first, entry.image);
    await first(`/${entry.collection}/${entry.id}`, 'PATCH', { cover: uploaded.id });
    media.push({ ...uploaded, post: entry.id });
  }
  return { entries, media };
}

async function uploadMedia(first, image) {
  const response = await fetch(image.url, { signal: AbortSignal.timeout(45000) });
  if (!response.ok) throw new Error(`Official seed media failed: ${response.status} ${image.url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: response.headers.get('content-type') ?? 'image/jpeg' }), image.filename);
  form.append('alt', image.alt ?? '');
  const uploaded = await first('/media', 'POST', form);
  return { id: uploaded.id, source: image.url, url: uploaded.url, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

async function seedSections(data, first, mode, terms) {
  const media = [];
  const entries = [];
  async function upload(image) {
    const attachment = await uploadMedia(first, image);
    media.push(attachment);
    return attachment;
  }
  async function richText(blocks) {
    const parts = [];
    let text = [];
    for (const block of blocks) {
      if (block._type !== 'image') {
        text.push(block);
        continue;
      }
      if (text.length) parts.push(blocksHtml(text));
      text = [];
      const image = await upload(block.asset.$media);
      const caption = block.caption ? `<figcaption class="wp-element-caption">${escape(block.caption)}</figcaption>` : '';
      parts.push(`<!-- wp:image {"id":${image.id},"sizeSlug":"full"} --><figure class="wp-block-image size-full"><img src="${escape(image.url)}" alt="${escape(block.alt ?? '')}" class="wp-image-${image.id}"/>${caption}</figure><!-- /wp:image -->`);
    }
    if (text.length) parts.push(blocksHtml(text));
    return parts.join('\n\n');
  }
  async function nativeValue(value) {
    if (value === null || typeof value !== 'object') return value;
    if (value.$media) {
      return (await upload(value.$media)).id;
    }
    if (Array.isArray(value)) {
      if (['block', 'image'].includes(value[0]?._type)) return richText(value);
      const items = [];
      for (const item of value) items.push(await nativeValue(item));
      return items;
    }
    const { _type, _version, _key, ...fields } = value;
    const row = _type ? { layout: _type } : {};
    for (const [key, field] of Object.entries(fields)) row[key] = await nativeValue(field);
    return row;
  }
  for (const [collection, items] of Object.entries(data.content)) {
    for (const [index, item] of items.entries()) {
      const { content, featured_image, ...fields } = item.data;
      const body = await nativeValue(fields);
      if (featured_image) body.cover = await nativeValue(featured_image);
      if (mode === 'marketing') body.content = await nativeValue(content);
      else if (content) body.body = await richText(content);
      for (const [taxonomy, slugs] of Object.entries(item.taxonomies ?? {})) body[taxonomy] = slugs.map(slug => terms[taxonomy][slug]);
      const row = await first(`/${collection}`, 'POST', {
        ...body, slug: item.slug, status: item.status,
        ...(item.status === 'published' ? { publishedAt: new Date(Date.UTC(2020, 0, items.length - index)).toISOString() } : {}),
      });
      entries.push({ collection, slug: item.slug, id: row.id });
    }
  }
  return { entries, media };
}
