// The public context is serializable. Astro's request, cookies and locals stay in Astro.
export function createPublicPageContext(input) {
  const url = new URL(input.Astro?.url ?? input.url);
  const { kind, content, seo, articleMeta, breadcrumbs, siteName, siteUrl } = input;
  return {
    url: url.href, path: url.pathname, locale: input.Astro?.currentLocale ?? input.locale ?? null, kind,
    pageType: input.pageType ?? (kind === "content" ? "article" : "website"),
    title: input.title ?? null, pageTitle: input.pageTitle ?? null, description: input.description ?? null,
    canonical: input.canonical ?? null, image: input.image ?? null,
    content: content && { collection: content.collection, id: content.id, slug: content.slug ?? null },
    seo, articleMeta, siteName, breadcrumbs, siteUrl,
  };
}

function absolute(url, site) {
  if (!url) return null;
  if (!site || /^(?:https?:)?\/\//i.test(url)) return url;
  return new URL(url.startsWith("/") ? url : "/" + url, site).href;
}

/** Compatibility with both native SCF SEO groups and older flattened text fields. */
export function getContentSeo(entry) {
  const data = entry.data;
  const seo = entry.seo ?? data.seo;
  if (!seo && !data.seoTitle && !data.seoDescription) return undefined;
  return { ...seo, title: seo?.title || data.seoTitle || null, description: seo?.description || data.seoDescription || null,
    image: seo?.image?.url || seo?.image?.src || (typeof seo?.image === "string" ? seo.image : null),
    noIndex: Boolean(seo?.noIndex ?? seo?.noindex) };
}
export function getSeoMeta(entry, options = {}) {
  const data = entry.data;
  const seo = getContentSeo(entry) ?? {};
  const title = seo.title || data.seoTitle || options.defaultTitle || data.title || "";
  const description = seo.description || data.seoDescription || options.defaultDescription || data.excerpt || null;
  return {
    title: title && options.siteTitle ? title + (options.titleSeparator || " | ") + options.siteTitle : title,
    ogTitle: title, pageTitle: data.title, description, ogDescription: description,
    canonical: absolute(seo.canonical || (options.siteUrl && options.path), options.siteUrl),
    ogImage: absolute(seo.image ?? options.defaultOgImage, options.siteUrl),
    robots: seo.noIndex ? "noindex, nofollow" : null, ogType: "article",
    publishedTime: data.publishedAt?.toISOString(), modifiedTime: data.updatedAt?.toISOString(),
    author: (data.bylines ?? []).map((credit) => credit.byline.displayName).join(", "),
  };
}

export function structuredData(page, title, description, image) {
  if (page.pageType !== "article") return page.siteName && {
    "@context": "https://schema.org", "@type": "WebSite", name: page.siteName, url: page.siteUrl || new URL(page.url).origin,
  };
  if (!page.canonical) return null;
  return {
    "@context": "https://schema.org", "@type": "BlogPosting", url: page.canonical,
    headline: title ?? undefined, description: description ?? undefined, image: image || undefined,
    datePublished: page.articleMeta?.publishedTime || undefined,
    dateModified: page.articleMeta?.modifiedTime || page.articleMeta?.publishedTime || undefined,
    author: page.articleMeta?.author ? { "@type": "Person", name: page.articleMeta.author } : undefined,
    publisher: page.siteName ? { "@type": "Organization", name: page.siteName } : undefined,
    mainEntityOfPage: { "@type": "WebPage", "@id": page.canonical },
  };
}
