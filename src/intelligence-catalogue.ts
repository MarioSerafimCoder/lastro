import type { Env } from "./env";

export type CataloguePublication = { slug: string; sha: string; url: string };
export type IntelligenceCatalogue = {
  articles: any[]; strategy: any; contentHash: string | null; nextCursor: string | null;
  coverage: { complete: boolean; truncated: boolean; returnedRows: number; totalKnown: number | null; canonicalLinksVerified: boolean };
  fetchedAt: string | null; snapshotIds: string[];
  snapshotRefs: Array<{ id: string; fetchedAt: number; expiresAt: number }>;
  publications: Map<string, CataloguePublication>;
};

/** Joins only Studio projection pages that share one content hash and form a contiguous page sequence. */
export async function loadIntelligenceCatalogue(env: Env, freshAt?: number): Promise<IntelligenceCatalogue> {
  const from = "FROM analytics_cache WHERE id GLOB 'intel:v1:studio:studio_context:*' AND error IS NULL";
  const candidates = freshAt === undefined
    ? `SELECT id,body_json,fetched_at,next_at ${from} ORDER BY fetched_at DESC LIMIT 200`
    : `SELECT id,CASE WHEN length(CAST(body_json AS BLOB))<=48000 THEN body_json END body_json,fetched_at,next_at
      ${from} AND fetched_at BETWEEN ? AND ? AND next_at>? ORDER BY fetched_at DESC,id LIMIT 11`;
  // Exact SHA and a confirmed PT route from the existing Studio publication check.
  const query = env.DB.prepare(`WITH candidates AS (${candidates}),
    recent AS (SELECT id FROM candidates ORDER BY fetched_at DESC,id LIMIT 11)
    SELECT id,body_json,fetched_at,next_at,CASE WHEN id IN recent THEN (
      SELECT json_group_object(a.slug || ':' || a.sha,a.canonical_url)
      FROM (SELECT value FROM json_each(CASE WHEN json_valid(body_json) THEN body_json END,'$.data.articles')
        WHERE type='object' LIMIT 50) AS article
      JOIN integration_articles AS a ON a.slug=json_extract(article.value,'$.slug')
        AND a.sha=json_extract(article.value,'$.sourceRevision') AND a.state='available'
      WHERE json_extract(article.value,'$.status')='published'
        AND json_extract(article.value,'$.locale')='pt' AND a.slug<>'' AND a.slug NOT GLOB '*[^a-z0-9-]*'
        AND a.canonical_url='https://marioserafim.com.br/blog/' || a.slug
    ) ELSE '{}' END AS verified_urls FROM candidates`);
  const snapshotRows = freshAt === undefined ? query : query.bind(freshAt - 86400000, freshAt, freshAt);
  const { results } = await snapshotRows.all<{ id: string; body_json: string | null; fetched_at: number; next_at: number; verified_urls: string }>();
  const groups = new Map<string, Array<{ id: string; data: any; verified: Map<string, string>; fetchedAt: number; expiresAt: number }>>();
  let oversized = false;
  for (const row of results) {
    try {
      if (!row.body_json) {
        if (freshAt !== undefined) oversized = true;
        continue;
      }
      const data = JSON.parse(row.body_json)?.data;
      if (data?.version !== "studio-intelligence-1.0" || typeof data.contentHash !== "string" || !Array.isArray(data.articles) || data.articles.length > 50) continue;
      const group = groups.get(data.contentHash) ?? [];
      const verified = new Map<string, string>(Object.entries(JSON.parse(row.verified_urls)));
      group.push({ id: row.id, data, verified, fetchedAt: row.fetched_at, expiresAt: row.next_at });
      groups.set(data.contentHash, group);
    } catch { /* Ignore malformed or legacy cache rows. */ }
  }
  const pages = [...groups.values()].sort((a, b) => Math.max(...b.map((item) => item.fetchedAt)) - Math.max(...a.map((item) => item.fetchedAt)))[0] ?? [];
  const unique = new Map<string, any>();
  const publications = new Map<string, CataloguePublication>();
  for (const page of pages) for (const article of page.data.articles) {
    if (!article || typeof article.id !== "string") continue;
    const canonical = page.verified.get(`${article.slug}:${article.sourceRevision}`);
    if (canonical && article.status === "published" && article.locale === "pt") {
      publications.set(article.id, { slug: article.slug, sha: article.sourceRevision, url: canonical });
      unique.set(article.id, { ...article, canonicalUrl: canonical, pageKey: canonical, canonicalVerified: true });
    } else {
      publications.delete(article.id);
      unique.set(article.id, article);
    }
  }
  const ordered = [...pages].sort((a, b) => Number(a.data.coverage?.startOffset ?? -1) - Number(b.data.coverage?.startOffset ?? -1));
  const first = ordered[0], terminal = ordered.at(-1);
  const totalKnown = terminal?.data.coverage?.totalKnown;
  let expectedOffset = 0;
  const contiguous = ordered.length > 0 && ordered.every((item) => {
    const offset = item.data.coverage?.startOffset;
    const returned = item.data.coverage?.returnedRows;
    const valid = Number.isInteger(offset) && offset === expectedOffset && returned === item.data.articles.length;
    if (valid) expectedOffset += returned;
    return valid;
  });
  const truncated = ordered.some((item) => item.data.coverage?.truncated === true);
  const articles = [...unique.values()].slice(0, 500);
  const complete = !!first && first.data.coverage?.startOffset === 0 && contiguous && !truncated && !oversized &&
    (freshAt === undefined || results.length <= 10) && terminal?.data.coverage?.complete === true &&
    expectedOffset === totalKnown && articles.length === totalKnown && terminal.data.nextCursor === null;
  const published = articles.filter((article) => article.status === "published");
  const projectionVerified = ordered.every((item) => item.data.coverage?.canonicalLinksVerified === true);
  const strategy = ordered.find((item) => item.data.strategy)?.data.strategy ?? null;
  const maxFetchedAt = ordered.length ? Math.max(...ordered.map((item) => item.fetchedAt)) : 0;
  return {
    articles, strategy, contentHash: ordered[0]?.data.contentHash ?? null,
    nextCursor: terminal?.data.nextCursor ?? null,
    coverage: { complete, truncated, returnedRows: unique.size, totalKnown: Number.isInteger(totalKnown) ? totalKnown : null,
      canonicalLinksVerified: complete && published.every((article) => article.canonicalVerified === true &&
        typeof article.canonicalUrl === "string" && article.canonicalUrl === article.pageKey) &&
        (projectionVerified || published.every((article) => publications.has(article.id))) },
    fetchedAt: maxFetchedAt ? new Date(maxFetchedAt).toISOString() : null,
    snapshotIds: ordered.map((item) => item.id).slice(0, 10),
    snapshotRefs: ordered.slice(0, 10).map(({ id, fetchedAt, expiresAt }) => ({ id, fetchedAt, expiresAt })),
    publications,
  };
}
