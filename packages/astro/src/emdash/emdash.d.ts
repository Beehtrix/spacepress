// The `emdash` modules EmDash's official templates import, as @spacepress/astro/emdash provides them.
// spEmdash() adds these declarations to the project (Astro's injectTypes), so a template
// type-checks with no EmDash package installed.

declare module "emdash" {
  export interface PortableTextSpan { _type: string; _key?: string; text?: string; marks?: string[] }
  export interface PortableTextBlock { _type: string; _key: string; style?: string; children?: PortableTextSpan[]; _html?: string; [key: string]: unknown }
  export interface TaxonomyTerm { id: string; name: string; slug: string; label: string; count?: number; parentId?: string; description?: string; children: TaxonomyTerm[]; locale: string; translationGroup: string | null }
  export interface BylineSummary {
    displayName: string; avatarStorageKey?: string; id?: string; slug?: string; bio?: string | null;
    isGuest?: boolean; locale?: string; translationGroup?: string;
  }
  export interface ContentBylineCredit { byline: BylineSummary; roleLabel: string | null; sortOrder?: number; source?: "explicit" | "inferred" }
  export interface MediaValue { id: string; src?: string; alt?: string; caption?: string; width?: number; height?: number;
    filename?: string; mimeType?: string; blurhash?: string; dominantColor?: string; focalX?: number; focalY?: number;
    provider?: string; previewUrl?: string; meta?: Record<string, unknown>; darkVariant?: MediaValue }
  export interface ContentImage extends MediaValue { id: string; src: string; alt: string; width?: number; height?: number; srcset?: string }
  export interface ContentData {
    id: string;
    title: string;
    content: PortableTextBlock[];
    excerpt: string;
    featured_image: ContentImage | null;
    publishedAt: Date | null;
    updatedAt: Date;
    createdAt: Date;
    slug: string | null;
    seoTitle: string;
    seoDescription: string;
    terms: { tag: TaxonomyTerm[]; category: TaxonomyTerm[] };
    byline?: BylineSummary | null;
    bylines: ContentBylineCredit[];
  }
  /** Augmented by a template's generated emdash-env.d.ts. */
  export interface EmDashCollections {}
  export type InferCollectionData<T extends string> = ContentData & (T extends keyof EmDashCollections ? EmDashCollections[T] : Record<string, unknown>);
  export type EditProxy = { readonly [field: string]: Partial<{ "data-emdash-ref": string }> };
  export interface EditFieldMeta { collection: string; id: string; field: string }
  export function getEditMeta(value: unknown): EditFieldMeta | undefined;
  export interface ContentEntry<T = ContentData> {
    id: string;
    data: T;
    edit: EditProxy;
  }
  type Collection = string;
  type FieldValue = string | number | boolean;
  type Range = { gt?: FieldValue; gte?: FieldValue; lt?: FieldValue; lte?: FieldValue };
  export type CollectionQuery = { rendered?: boolean; orderBy?: Record<string, "asc" | "desc">; limit?: number;
    status?: "published" | "draft" | "archived"; locale?: string; where?: Record<string, FieldValue | FieldValue[] | Range | undefined>;
  } & ({ offset?: number; cursor?: never } | { cursor?: string; offset?: never });
  export function getEmDashCollection<T extends Collection>(collection: T, options?: CollectionQuery): Promise<{ entries: ContentEntry<InferCollectionData<T>>[]; total: number; error?: Error; hasMore?: boolean; cacheHint: false; nextCursor?: string }>;
  export function getEmDashEntry<T extends Collection>(collection: T, slug: string, options?: { locale?: string }): Promise<{ entry: ContentEntry<InferCollectionData<T>> | null; error?: Error; isPreview: boolean; cacheHint: false }>;
  export function getEntryTerms(collection: string, id: string, taxonomy?: string): Promise<TaxonomyTerm[]>;
  export function getEntriesByTerm<T extends Collection>(collection: T, taxonomy: string, slug: string, options?: { locale?: string }): Promise<ContentEntry<InferCollectionData<T>>[]>;
  export function getTermsForEntries(collection: Collection, ids: string[], taxonomy: string): Promise<Map<string, TaxonomyTerm[]>>;
  export interface TaxonomyTermsOptions { includeCounts?: boolean; locale?: string }
  export function getTaxonomyTermsWithCacheHint(taxonomy: string, options?: TaxonomyTermsOptions): Promise<{ data: TaxonomyTerm[]; cacheHint: false }>;
  export function getTaxonomyTerms(taxonomy: string, options?: TaxonomyTermsOptions): Promise<TaxonomyTerm[]>;
  export function getTerm(taxonomy: string, slug: string, options?: TaxonomyTermsOptions): Promise<TaxonomyTerm | null>;
  export interface MediaRef { mediaId: string; alt: string; url: string; width?: number; height?: number; contentType?: string }
  export interface SiteSettings { title: string; tagline: string; logo?: MediaRef; favicon?: MediaRef; url?: string; timezone?: string;
    social?: Partial<Record<"twitter" | "github" | "facebook" | "instagram" | "linkedin" | "youtube", string>>;
    seo?: { titleSeparator?: string; defaultOgImage?: MediaRef; robotsTxt?: string; disallowAiTraining?: boolean; googleVerification?: string; bingVerification?: string };
  }
  export function getSiteSetting<K extends keyof SiteSettings>(name: K): Promise<SiteSettings[K]>;
  export function getSiteSettings(): Promise<SiteSettings>;
  export function getSiteSettingsWithCacheHint(): Promise<{ data: SiteSettings; cacheHint: false }>;
  export interface MenuItem { id?: string; titleAttr?: string; cssClasses?: string; type: string; label: string; url: string; target?: string; children: MenuItem[] }
  export function getMenu(name: string): Promise<{ id?: string; name: string; label: string; items: MenuItem[] } | null>;
  export function getMenuWithCacheHint(name: string): Promise<{ data: { id?: string; name: string; label: string; items: MenuItem[] } | null; error?: Error; cacheHint: false }>;
  export function getWidgetAreas(): Promise<{ name: string; widgets: Record<string, unknown>[] }[]>;
  export function getSession(cookie?: string | null): Promise<{ user: null }>;
  export class SearchUnavailableError extends Error {}
  export interface SearchResponse { items: { id: string; collection: string; locale: string; slug: string; title: string; snippet: string }[]; nextCursor?: string }
  export function search(query: string, options?: { collections?: string[]; limit?: number; locale?: string }): Promise<SearchResponse>;
  export function getComments(id: string): Promise<{ open: boolean; items: { id: string; parent: string; author: string; html: string }[] }>;
  export function decodeSlug(slug: string | undefined): string | undefined;
  export function getI18nConfig(): { defaultLocale: string };
  export function sanitizeHref(url: string | undefined | null): string;
  export interface ContentSeo { title?: string | null; description?: string | null; canonical?: string | null; image?: string | null; noIndex?: boolean }
  export function getContentSeo(entry: { data: object }): ContentSeo | undefined;
  export function getSeoMeta(entry: { data: object }, options?: { siteTitle?: string; siteUrl?: string; path?: string; defaultOgImage?: string; defaultTitle?: string; defaultDescription?: string; titleSeparator?: string }): {
    title: string; ogTitle: string; pageTitle: string; description: string | null; ogDescription: string | null; canonical: string | null; ogImage: string | null; robots: string | null;
    ogType: string; publishedTime?: string; modifiedTime?: string; author: string;
  };
  export { createPublicPageContext } from "emdash/page";
}

declare module "emdash/runtime" {
  export function emdashLoader(): import("astro/loaders").LiveLoader<import("emdash").ContentData,
    { type: string; id: string; locale?: string }, { type: string } & import("emdash").CollectionQuery>;
}

declare module "emdash/page" {
  export interface PageFields {
    kind: "content" | "custom"; pageType?: string; title?: string | null; pageTitle?: string | null; description?: string | null; image?: string | null;
    canonical?: string | null; siteName?: string; siteUrl?: string; content?: { collection: string; id: string; slug?: string | null };
    seo?: { robots?: string | null; ogTitle?: string | null; ogDescription?: string | null; ogImage?: string | null };
    articleMeta?: { publishedTime?: string | null; modifiedTime?: string | null; author?: string | null };
    breadcrumbs?: { label: string; url?: string }[];
  }
  export interface PublicPageContext extends PageFields { url: string; path: string; locale: string | null; pageType: string }
  export function createPublicPageContext(input: PageFields & ({ Astro: { url: URL; currentLocale?: string } } | { url: URL | string; locale?: string })): PublicPageContext;
}

declare module "emdash/seo" { export { getSeoMeta, getContentSeo } from "emdash"; }

declare module "emdash/locals" {}

declare module "emdash/ui" {
  type Component = (props: Record<string, any>) => any;
  export const Comments: Component;
  export const CommentForm: Component;
  export const Image: Component;
  export const PortableText: Component;
  export const Media: Component;
  export const Embed: Component;
  export const HtmlBlock: Component;
  export const PTImage: Component;
  export const Gallery: Component;
  export const Video: Component;
  export const Blocks: Component;
  export const Block: Component;
  export const Break: Component;
  export const Code: Component;
  export const Columns: Component;
  export const Iframe: Component;
  export const Superscript: Component;
  export const Subscript: Component;
  export const Underline: Component;
  export const StrikeThrough: Component;
  export const Link: Component;
  export type BlockValue = { _type: string; _key: string; _version: number };
  export type BlockComponentProps<T extends BlockValue> = { value: T; index: number; blockKey: string };
  export type BlockComponents<T extends BlockValue> = { [K in T["_type"]]: (props: BlockComponentProps<Extract<T, { _type: K }>>) => unknown };
  export function defineBlockComponents<T extends BlockValue>(components: BlockComponents<T>): BlockComponents<T>;
  export const emdashComponents: import("astro-portabletext/types").SomePortableTextComponents;
  export { mergeComponents, usePortableText } from "astro-portabletext";
  export const WidgetArea: Component;
  export const EmDashHead: Component;
  export const EmDashBodyStart: Component;
  export const EmDashBodyEnd: Component;
}

declare module "emdash/ui/comments" {
  type Component = (props: Record<string, any>) => any;
  export const Comments: Component;
  export const CommentForm: Component;
}

declare module "emdash/ui/webmcp-search" {
  const WebMcpSearch: (props: Record<string, any>) => any;
  export default WebMcpSearch;
}

declare module "emdash/ui/search" {
  const LiveSearch: (props: Record<string, any>) => any;
  export default LiveSearch;
}

declare namespace App {
  interface Locals {
    /** Always unset on a SpacePress site: a page served elsewhere can't see the WordPress session. */
    user?: { id: number; name: string };
    emdash?: { getPublicMediaUrl?: (key: string) => string };
  }
}
