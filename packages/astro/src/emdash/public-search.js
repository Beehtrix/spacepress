// The pinned EmDash LiveSearch and WebMCP components both read this public response.
import { search } from './client.js';
export const prerender = false;
export async function GET({ url }) {
  const q = url.searchParams.get('q')?.trim();
  if (!q) return Response.json({ data: { items: [] } });
  const collections = url.searchParams.get('collections')?.split(',').map(s => s.trim()).filter(Boolean);
  const result = await search(q, { collections, limit: Number(url.searchParams.get('limit')) || 10, locale: url.searchParams.get('locale') || undefined });
  return Response.json({ data: result });
}
