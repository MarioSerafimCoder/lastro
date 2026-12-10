import { z } from "zod";
import {
  periodSchema,
  type IntelligenceInsight,
} from "../packages/contracts/intelligence";
import { shiftDay } from "../packages/contracts/jarvis-periods";
import { first, rows, stmt } from "./db";
import type { Env } from "./env";
import { cachedEditorialInsights } from "./intelligence-editorial";
import { windowStart } from "./intelligence-store";

const key = "intel:v1:derived:recommendations:editorial";
const lifetimeMs = 48 * 3600000;

const recommendationCache = z.strictObject({
  version: z.literal("intelligence-1.0"),
  data: z.strictObject({
    knowledgeVersion: z.string().min(1).max(60),
    snapshotRefs: z
      .array(
        z.strictObject({
          id: z
            .string()
            .regex(/^intel:v1:(ga4|gsc|studio):[a-z0-9_:-]+$/)
            .max(180),
          fetchedAt: z.number().int().nonnegative(),
          expiresAt: z.number().int().positive(),
        }),
      )
      .min(3)
      .max(12),
    recommendations: z
      .array(
        z.strictObject({
          insightId: z.string().min(1).max(180),
          ruleId: z.string().regex(/^R0[1-9]$/),
          briefId: z.string().min(1).max(30),
          state: z.literal("available"),
          maturity: z.enum(["initial", "repeated"]),
          periods: z.array(periodSchema).min(1).max(2),
          evidenceIds: z.array(z.string().min(1).max(240)).min(1).max(50),
          publication: z.strictObject({
            slug: z.string().regex(/^[a-z0-9-]+$/).max(180),
            sha: z.string().regex(/^[a-f0-9]{40}$/),
            url: z.url().max(240),
          }).optional(),
          expiresAt: z.number().int().positive(),
        }),
      )
      .min(1)
      .max(3),
  }),
});

const referencedSnapshotsChanged = (
  json: string,
) => `SELECT 1 FROM json_each(${json}) ref
  LEFT JOIN analytics_cache source ON source.id=json_extract(ref.value, '$.id')
  WHERE source.id IS NULL OR source.body_json IS NULL OR source.error IS NOT NULL
    OR source.fetched_at<>json_extract(ref.value, '$.fetchedAt')
    OR source.next_at<>json_extract(ref.value, '$.expiresAt')
    OR source.next_at<=?`;

const referencedPublicationChanged = (json: string) =>
  `SELECT 1 FROM json_each(${json}, '$.data.recommendations') item
   LEFT JOIN integration_articles article ON article.slug=json_extract(item.value,'$.publication.slug')
     AND article.sha=json_extract(item.value,'$.publication.sha')
     AND article.canonical_url=json_extract(item.value,'$.publication.url')
     AND article.state='available'
   WHERE json_type(item.value,'$.publication')='object' AND article.slug IS NULL`;

function prioritizedSignals(
  insights: IntelligenceInsight[],
  usedBriefs: Set<string>,
) {
  const observed = insights.filter(
    (item) =>
      item.briefId &&
      !usedBriefs.has(item.briefId) &&
      (item.maturity === "initial" || item.maturity === "repeated") &&
      item.evidence?.rowKeys.length &&
      item.evidence.coverage.some((row) => row.source === "gsc"),
  );
  observed.sort(
    (a, b) =>
      Number(b.maturity === "repeated") - Number(a.maturity === "repeated") ||
      Number(b.evidence?.values.relatedQueryImpressions ?? 0) -
        Number(a.evidence?.values.relatedQueryImpressions ?? 0) ||
      a.id.localeCompare(b.id),
  );
  const briefs = new Set<string>();
  const groups = new Set<string>();
  return observed
    .filter((item) => {
      const group = JSON.stringify([
        item.evidence?.values.briefCluster,
        item.evidence?.values.briefIntentGroupId,
      ]);
      if (briefs.has(item.briefId!) || groups.has(group)) return false;
      briefs.add(item.briefId!);
      groups.add(group);
      return true;
    })
    .slice(0, 3);
}

type Range = { start: string; end: string };

/** Consumes one attested D1 reservation for this bounded, cache-only calculation. */
export async function materializeEditorialRecommendations(
  env: Env,
  gaRange: Range,
  gscRange: Range,
  at: number,
) {
  const day = windowStart(at);
  const reserved = await first(
    env.DB,
    `UPDATE intelligence_budget SET reserved=reserved+1
     WHERE resource='d1_editorial_signal' AND window_start=? AND blocked=0
       AND verified_until>=? AND ceiling>=1 AND reserved=0 RETURNING reserved`,
    day,
    at,
  );
  if (!reserved) return "quota_blocked";
  const { insights, evidenceContext, snapshotRefs, publications } =
    await cachedEditorialInsights(
      env,
      { days: 28, scope: "all" },
      gaRange,
      gscRange,
      at,
      true,
    );
  if (
    !evidenceContext?.strategyVersion ||
    !insights.some(
      (item) =>
        item.briefId &&
        (item.maturity === "initial" || item.maturity === "repeated"),
    )
  )
    return "insufficient";

  const recent = await rows<{ brief: string | null }>(
    env.DB,
    `SELECT json_extract(payload,'$.editorial.briefId') AS brief FROM editorial_autopilot_runs
     WHERE kind='daily' AND editorial_date>=? AND editorial_date<=? AND status='draft_created' LIMIT 15`,
    shiftDay(day, -14),
    day,
  );
  const usedBriefs = new Set(
    recent.flatMap(({ brief }) => (brief ? [brief] : [])),
  );
  const expiresAt = Math.min(
    at + lifetimeMs,
    ...snapshotRefs.map((ref) => ref.expiresAt),
  );
  const selected = prioritizedSignals(insights, usedBriefs);
  const payload = recommendationCache.safeParse({
    version: "intelligence-1.0",
    data: {
      knowledgeVersion: evidenceContext.strategyVersion,
      snapshotRefs,
      recommendations: selected.map((item) => ({
        insightId: item.id,
        ruleId: item.ruleId,
        briefId: item.briefId,
        state: "available",
        maturity: item.maturity,
        periods: item.periods,
        evidenceIds: item.evidenceIds,
        publication: publications.get(item.articleIds[0]),
        expiresAt,
      })),
    },
  });
  if (!payload.success || expiresAt <= at) return "insufficient";
  const result = await stmt(
    env.DB,
    `INSERT INTO analytics_cache(id,body_json,fetched_at,next_at,error)
     SELECT ?,?,?,?,NULL WHERE NOT EXISTS (${referencedSnapshotsChanged("?")})
     ON CONFLICT(id) DO UPDATE SET body_json=excluded.body_json,fetched_at=excluded.fetched_at,
       next_at=excluded.next_at,error=NULL WHERE analytics_cache.fetched_at<excluded.fetched_at`,
    key,
    JSON.stringify(payload.data),
    at,
    expiresAt,
    JSON.stringify(snapshotRefs),
    at,
  ).run();
  return result.meta.changes === 1 ? "available" : "insufficient";
}

export async function cachedEditorialSignal(
  env: Env,
  context: { knowledgeVersion: string; briefs: Array<{ id: string }> },
  at = Date.now(),
): Promise<string | undefined> {
  try {
    const row = await first<{ body_json: string }>(
      env.DB,
      `SELECT cached.body_json FROM analytics_cache cached
       WHERE cached.id=? AND cached.error IS NULL AND cached.fetched_at BETWEEN ? AND ?
       AND cached.next_at>? AND EXISTS (
         SELECT 1 FROM intelligence_budget WHERE resource='d1_editorial_signal' AND window_start=?
           AND blocked=0 AND verified_until>=? AND reserved=1 AND ceiling>=1
       ) AND NOT EXISTS (${referencedSnapshotsChanged(
         "json_extract(CASE WHEN json_valid(cached.body_json) THEN cached.body_json ELSE '{}' END, '$.data.snapshotRefs')",
       )}) AND NOT EXISTS (${referencedPublicationChanged(
         "CASE WHEN json_valid(cached.body_json) THEN cached.body_json ELSE '{}' END",
       )})`,
      key,
      at - lifetimeMs,
      at,
      at,
      windowStart(at),
      at,
      at,
    );
    if (!row) return undefined;
    const parsed = recommendationCache.safeParse(JSON.parse(row.body_json));
    if (
      !parsed.success ||
      parsed.data.data.knowledgeVersion !== context.knowledgeVersion
    )
      return undefined;
    const { recommendations, snapshotRefs } = parsed.data.data;
    const briefs = new Set(context.briefs.map(({ id }) => id));
    return recommendations.find(
      (item) =>
        item.expiresAt > at &&
        briefs.has(item.briefId) &&
        ["ga4", "gsc", "studio"].every((source) =>
          snapshotRefs.some(
            ({ id }) =>
              id.startsWith(`intel:v1:${source}:`) &&
              item.evidenceIds.includes(id),
          ),
        ),
    )?.briefId;
  } catch {
    return undefined;
  }
}
