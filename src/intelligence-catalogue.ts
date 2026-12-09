import type { Env } from "./env";

export type IntelligenceCatalogue = {
  articles: any[]; strategy: any; contentHash: string | null; nextCursor: string | null;
  coverage: { complete: boolean; truncated: boolean; returnedRows: number; totalKnown: number | null; canonicalLinksVerified: boolean };
  fetchedAt: string | null; snapshotIds: string[];
};

/** Joins only Studio projection pages that share one content hash and form a contiguous page sequence. */
export async function loadIntelligenceCatalogue(env: Env): Promise<IntelligenceCatalogue> {
  const { results } = await env.DB.prepare(
    "SELECT id,body_json,fetched_at FROM analytics_cache WHERE id LIKE 'intel:v1:studio:studio_context:%' AND error IS NULL ORDER BY fetched_at DESC LIMIT 200",
  ).all<{ id: string; body_json: string; fetched_at: number }>();
  const groups = new Map<string, Array<{ id: string; data: any; fetchedAt: number }>>();
  for (const row of results) {
    try {
      const data = JSON.parse(row.body_json)?.data;
      if (data?.version !== "studio-intelligence-1.0" || typeof data.contentHash !== "string" || !Array.isArray(data.articles) || data.articles.length > 50) continue;
      const group = groups.get(data.contentHash) ?? [];
      group.push({ id: row.id, data, fetchedAt: row.fetched_at });
      groups.set(data.contentHash, group);
    } catch { /* Ignore malformed or legacy cache rows. */ }
  }
  const pages = [...groups.values()].sort((a, b) => Math.max(...b.map((item) => item.fetchedAt)) - Math.max(...a.map((item) => item.fetchedAt)))[0] ?? [];
  const unique = new Map<string, any>();
  for (const page of pages) for (const article of page.data.articles) if (article && typeof article.id === "string") unique.set(article.id, article);
  const ordered = [...pages].sort((a, b) => Number(a.data.coverage?.startOffset ?? -1) - Number(b.data.coverage?.startOffset ?? -1));
  const first = ordered[0], terminal = ordered.at(-1);
  const totalKnown = terminal?.data.coverage?.totalKnown;
  let expectedOffset = 0;
  const contiguous = ordered.length > 0 && ordered.every((item) => {
    const offset = item.data.coverage?.startOffset;
    const returned = item.data.coverage?.returnedRows;
    const valid = Number.isInteger(offset) && offset === expectedOffset && Number.isInteger(returned) && returned >= 0;
    if (valid) expectedOffset += returned;
    return valid;
  });
  const truncated = ordered.some((item) => item.data.coverage?.truncated === true);
  const complete = !!first && first.data.coverage?.startOffset === 0 && contiguous && !truncated &&
    terminal?.data.coverage?.complete === true && Number.isInteger(totalKnown) && expectedOffset >= totalKnown && terminal.data.nextCursor === null;
  const strategy = ordered.find((item) => item.data.strategy)?.data.strategy ?? null;
  const maxFetchedAt = ordered.length ? Math.max(...ordered.map((item) => item.fetchedAt)) : 0;
  return {
    articles: [...unique.values()].slice(0, 500), strategy, contentHash: ordered[0]?.data.contentHash ?? null,
    nextCursor: terminal?.data.nextCursor ?? null,
    coverage: { complete, truncated, returnedRows: unique.size, totalKnown: Number.isInteger(totalKnown) ? totalKnown : null, canonicalLinksVerified: ordered.every((item) => item.data.coverage?.canonicalLinksVerified === true) },
    fetchedAt: maxFetchedAt ? new Date(maxFetchedAt).toISOString() : null,
    snapshotIds: ordered.map((item) => item.id).slice(0, 10),
  };
}
