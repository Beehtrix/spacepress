export const templates = ['blank', 'starter', 'blog', 'marketing', 'portfolio'];

export function selectedTemplates(names = []) {
  for (const name of names) {
    if (!templates.includes(name)) throw new Error(`Unknown template "${name}". Choose from ${templates.join(', ')}.`);
  }
  return names.length ? names : templates;
}
