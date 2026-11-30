export function authorProfileExpansion(kind, kinds) {
  // The blog and site examples use authorId: ref(authors). Project only public
  // profile columns, so arbitrary account and contact fields never travel to Astro.
  const relation = kind?.relations?.authorId;
  if (relation?.kind !== "one" || relation.collection !== "authors") return {};
  const columns = kinds.authors?.columns;
  if (!columns?.name) return {};
  const profile = {};
  for (const field of ["id", "slug", "name", "bio", "isGuest", "displayNames"]) {
    if (columns[field]) profile[field] = true;
  }
  return { authorId: { columns: profile } };
}

// WordPress keeps term_order on the post relationship. Missing translations
// leave a gap in sortOrder but never change the order of the remaining names.
export function entryBylines(row, defaultLocale, authorProfile) {
  const locale = row.locale || row.bylineLocale || defaultLocale;
  const bylines = [];
  const terms = Array.isArray(row.credits) ? row.credits : [];
  const inferred = terms.length === 0 && authorProfile != null && typeof authorProfile === "object" && !Array.isArray(authorProfile);
  const profiles = inferred ? [authorProfile] : terms;
  for (const [sortOrder, profile] of profiles.entries()) {
    if (!profile || typeof profile !== "object" || profile.id == null) continue;
    const name = profile.displayNames == null ? profile.name : profile.displayNames[locale];
    if (typeof name !== "string" || !name.trim()) continue;
    const id = String(profile.id);
    const role = row.creditRoles == null ? profile.role : row.creditRoles[id];
    bylines.push({
      byline: {
        id,
        slug: profile.slug,
        displayName: name,
        bio: (inferred ? profile.bio : profile.description) || null,
        isGuest: profile.isGuest === true,
        locale,
        translationGroup: id,
      },
      roleLabel: !inferred && typeof role === "string" && role ? role : null,
      sortOrder, source: inferred ? "inferred" : "explicit",
    });
  }
  return { byline: bylines[0]?.byline ?? null, bylines };
}
