import { Content, Link, notFound } from "spacepress/app";
import type { PageProps } from "./$types";
import { ClapButton } from "../../../components/ClapButton";

export const metadata = async ({ db, params }: PageProps) => {
  const article = await db.articles.get({ slug: params.slug });
  return { title: article?.title ?? "Article not found", description: article?.summary ?? undefined };
};

export default async function ArticlePage({ db, params }: PageProps) {
  const item = await db.articles.get({ slug: params.slug });
  if (!item) notFound();
  const row = await db.claps.get({ articleId: item.id });
  return (
    <article>
      <p><Link href="/">← All articles</Link></p>
      <h1>{item.title}</h1>
      <Content value={item.body} />
      <ClapButton articleId={item.id} initial={row?.count ?? 0} />
    </article>
  );
}
