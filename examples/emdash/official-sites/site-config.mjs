// Build the two section-based sites' native schemas from the same pinned declarations
// as the frontend. blocks() and repeater() give wp-admin editable SCF layouts and rows.
const quote = JSON.stringify;
const fieldName = (name) => ({ featured_image: 'cover', content: 'body' })[name] ?? name;

function fields(list, seed) {
  return '{\n' + list.map(field => {
    const name = field.type === 'blocks' ? field.slug : fieldName(field.slug);
    return `  ${quote(name)}: ${builder(field, seed)}`;
  }).join(',\n') + '\n}';
}

function builder(field, seed) {
  const rules = field.validation ?? {};
  let expression;
  switch (field.type) {
    // The seed's email pattern is a loose shape check that accepts "a@b.com#press"; the native
    // path validates the address itself, so a mailto: link built from it can't carry a fragment.
    case 'string': expression = field.slug === 'email' && rules.pattern ? 'f.email()' : 'f.text()'; break;
    case 'text': expression = 'f.text({ multiline: true })'; break;
    case 'url':
      // EmDash accepts site-relative paths, fragments and mailto: links in action buttons.
      expression = field.slug === 'url' ? 'f.url()' : 'f.text()';
      break;
    case 'boolean': expression = 'f.boolean()'; break;
    case 'image': expression = 'f.media({ accept: "image" })'; break;
    case 'portableText': expression = 'f.richText()'; break;
    case 'select': expression = `f.select(${quote(field.options)})`; break;
    case 'repeater': expression = `f.repeater(${fields(rules.subFields, seed)})`; break;
    case 'blocks': {
      const layouts = rules.allowedTypes.map(type => {
        const block = seed.blockTypes.find(block => block.slug === type);
        const schema = block.versions.find(version => version.version === block.currentVersion);
        return `${quote(type)}: ${fields(schema.fields, seed)}`;
      });
      expression = `f.blocks({\n${layouts.join(',\n')}\n})`;
      break;
    }
    default: throw new Error(`Unknown official field type: ${field.type}`);
  }
  if (rules.minItems != null) expression += `.min(${rules.minItems})`;
  if (rules.maxItems != null || rules.maxLength != null) expression += `.max(${rules.maxItems ?? rules.maxLength})`;
  if (field.defaultValue != null) expression += `.default(${quote(field.defaultValue)})`;
  return expression + (field.required ? '' : '.optional()');
}

export function siteConfig(mode, seed) {
  const declarations = seed.collections.map(collection => {
    const body = collection.fields.some(field => field.slug === 'content' && field.type === 'portableText');
    return `export const ${collection.slug} = collection({
  ...${fields(collection.fields, seed)},
  slug: f.slug({ source: "title" }), seoTitle: f.text().optional(), seoDescription: f.text({ multiline: true }).optional(),
}, { label: ${quote(collection.label)}, title: "title", ${body ? 'content: "body",' : ''} revisions: true,
  ${collection.urlPattern === "/{slug}" ? 'hierarchical: true,' : ''}
  access: { read: (ctx) => ["admin","editor"].includes(ctx.user?.role ?? "") ? true : { status: "published" }, create: "editor", update: "editor", delete: "editor" }
});`;
  });
  for (const tax of seed.taxonomies ?? []) {
    declarations.push(`export const ${tax.name} = taxonomy({}, { label: ${quote(tax.label)}, on: [${tax.collections.join(', ')}] });`);
  }
  const permalinks = Object.fromEntries(seed.collections.map(({ slug, urlPattern }) => [
    slug, urlPattern === "/{slug}" ? "/:path" : urlPattern.replace("{slug}", ":slug"),
  ]));
  return `import { collection, defineConfig, f, taxonomy } from "spacepress";
${declarations.join('\n\n')}
export default defineConfig({ name: "emdash-official-${mode}", admin: false, permalinks: ${quote(permalinks)} });
`;
}
