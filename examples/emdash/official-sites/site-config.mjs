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
    case 'string': expression = field.slug === 'email' && rules.pattern ? 'email()' : 'text()'; break;
    case 'text': expression = 'text({ multiline: true })'; break;
    case 'url':
      // EmDash accepts site-relative paths, fragments and mailto: links in action buttons.
      expression = field.slug === 'url' ? 'url()' : 'text()';
      break;
    case 'boolean': expression = 'boolean()'; break;
    case 'image': expression = 'media({ accept: "image" })'; break;
    case 'portableText': expression = 'richText()'; break;
    case 'select': expression = `select(${quote(field.options)})`; break;
    case 'repeater': expression = `repeater(${fields(rules.subFields, seed)})`; break;
    case 'blocks': {
      const layouts = rules.allowedTypes.map(type => {
        const block = seed.blockTypes.find(block => block.slug === type);
        const schema = block.versions.find(version => version.version === block.currentVersion);
        return `${quote(type)}: ${fields(schema.fields, seed)}`;
      });
      expression = `blocks({\n${layouts.join(',\n')}\n})`;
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
  slug: slug({ source: "title" }), seoTitle: text().optional(), seoDescription: text({ multiline: true }).optional(),
}, { label: ${quote(collection.label)}, title: "title", ${body ? 'content: "body",' : ''} revisions: true,
  ${collection.urlPattern === "/{slug}" ? 'hierarchical: true, url: "/:path"' : `url: ${quote(collection.urlPattern.replace('{slug}', ':slug'))}`},
  access: { read: (ctx) => ["admin","editor"].includes(ctx.user?.role ?? "") ? true : { status: "published" }, create: "editor", update: "editor", delete: "editor" }
});`;
  });
  for (const tax of seed.taxonomies ?? []) {
    declarations.push(`export const ${tax.name} = taxonomy({}, { label: ${quote(tax.label)}, on: [${tax.collections.join(', ')}] });`);
  }
  return `import { blocks, boolean, collection, defineConfig, email, media, repeater, richText, select, slug, taxonomy, text, url } from "spacepress";
${declarations.join('\n\n')}
export default defineConfig({ name: "emdash-official-${mode}", admin: false });
`;
}
