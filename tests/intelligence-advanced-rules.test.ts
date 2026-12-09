import test from "node:test";
import assert from "node:assert/strict";
import { deriveEditorialRuleInsights, type AdvancedRuleInput, type RuleArticle, type RuleCanonicalPage, type RuleEvidenceContext, type RuleKeyword, type RulePeriod, type RuleQueryPage, type RuleUpdateComparison } from "../src/intelligence-rules";

const current: RulePeriod = { start: "2026-11-01", end: "2026-11-28", timeZone: "America/Fortaleza" };
const previous: RulePeriod = { start: "2026-10-04", end: "2026-10-31", timeZone: "America/Fortaleza" };
const okCoverage = (source: "ga4" | "gsc" | "studio"): RuleEvidenceContext["snapshots"][number] => ({ id: `${source}:snapshot`, source, state: "available", complete: true, truncated: false, privacy: false, sampled: false, rowCount: 1, returnedRows: 1, timeZone: source === "ga4" ? "America/Rio_Branco" : source === "gsc" ? "America/Los_Angeles" : "America/Fortaleza", limitations: [] });
const context = (...sources: Array<"ga4" | "gsc" | "studio">): RuleEvidenceContext => ({ snapshots: sources.map(okCoverage), filters: { host: "marioserafim.com.br", scope: "all" }, strategyVersion: "strategy-test-1" });
const canonical = (path: string) => `https://marioserafim.com.br${path}`;
const article = (id: string, extras: Partial<RuleArticle> = {}): RuleArticle => ({ id, pageKey: canonical(`/blog/${id}`), canonicalUrl: canonical(`/blog/${id}`), canonicalVerified: true, locale: "pt", status: "published", publishedAt: "2026-01-01", updatedAt: "2025-01-01", updatedAtVerified: true, cluster: "C1", topicId: "topic-a", classificationRevision: 1, intentGroupIds: ["ig-a"], subtopicIds: ["subtopic-a"], migrationOrRedirect: false, ...extras });
const page = (path: string, extras: Partial<RuleCanonicalPage> = {}): RuleCanonicalPage => ({ pageKey: canonical(path), locale: "pt", status: "published", kind: "article", canonicalVerified: true, intentGroupIds: ["ig-a"], purpose: null, aliasesVerified: true, migrationOrRedirect: false, ...extras });
const keyword = (extras: Partial<RuleKeyword> = {}): RuleKeyword => ({ id: "K01", phrase: "identidade visual orçamento", aliases: [], priority: "P1", eligiblePriority: true, intentGroupId: "ig-a", servicePageKey: canonical("/servicos/identidade-visual"), servicePagePublished: true, targetPageKey: canonical("/servicos/identidade-visual"), strategyDistinguishesPurpose: false, ...extras });
function base(overrides: Partial<AdvancedRuleInput> = {}): AdvancedRuleInput {
  return {
    currentPeriod: current, previousPeriod: previous, context: context("ga4", "gsc", "studio"),
    articles: [article("a"), article("b"), article("c")], articlesComplete: true, draftsAndReservationsComplete: true,
    strategyComplete: true, intentAssignmentsComplete: true, keywordCorpusComplete: true, keywords: [keyword()],
    canonicalPages: [page("/servicos/identidade-visual", { kind: "service" }), page("/blog/a"), page("/blog/b"), page("/blog/c")],
    briefs: [
      { id: "brief-new", cluster: "C1", intentGroupId: "ig-b", subtopicId: "subtopic-b", angleId: "angle-b", angle: "Outra abordagem, registrada no catálogo." },
      { id: "brief-gap", cluster: "C1", intentGroupId: "ig-a", subtopicId: "subtopic-c", angleId: "angle-c", angle: "Uma pauta de lacuna registrada no catálogo." },
    ],
    recentAngles: [], recentAnglesComplete: true, articleDaily: [], previousArticleDaily: [], currentQueryWeeks: [], previousQueryTotals: [],
    currentQueryPages: [], previousQueryPages: [], pageMetrics: [], pageQueryTotals: [], updateComparisons: new Map(),
    classificationsStable: true, canonicalAliasConflicts: new Set(), ...overrides,
  };
}

test("R02 requires 28 full days, three mature articles, 42 article-days, 30 views and three qualifying weeks", () => {
  const daily = ["a", "b", "c"].flatMap((id) => [1, 8, 15].map((day) => ({ pageKey: canonical(`/blog/${id}`), date: `2026-11-${String(day).padStart(2, "0")}`, views: 4, activeUsers: 1 })));
  const previousDaily = ["a", "b", "c"].flatMap((id) => [5, 12, 19].map((day) => ({ pageKey: canonical(`/blog/${id}`), date: `2026-10-${String(day).padStart(2, "0")}`, views: 4, activeUsers: 1 })));
  const input = base({ context: context("ga4", "studio"), articleDaily: daily, previousArticleDaily: previousDaily });
  const result = deriveEditorialRuleInsights(input).find((item) => item.ruleId === "R02");
  assert.ok(result);
  assert.equal(result.maturity, "repeated");
  assert.equal(result.evidence?.values.articleCount, 3);
  assert.equal(result.evidence?.values.articleDays, 84);
  assert.equal(result.evidence?.values.views, 36);
  assert.ok(result.evidence?.snapshotIds.includes("ga4:snapshot"));
  assert.ok(result.evidence?.rowKeys.length);
  assert.equal(deriveEditorialRuleInsights(base({ articleDaily: daily.slice(0, 6) })).some((item) => item.ruleId === "R02"), false);
  assert.equal(deriveEditorialRuleInsights(base({ currentPeriod: { ...current, end: "2026-11-27" }, articleDaily: daily })).some((item) => item.ruleId === "R02"), false);
});

test("R03 classifies newly observed without a percentage and requires 50 impressions in two weeks", () => {
  const rows = ["2026-11-02", "2026-11-09"].map((date, index) => ({ query: "identidade visual orçamento", pageKey: canonical("/servicos/identidade-visual"), date, impressions: 50, rowKey: `query:${index}` }));
  const result = deriveEditorialRuleInsights(base({ context: context("gsc", "studio"), currentQueryWeeks: rows })).find((item) => item.ruleId === "R03");
  assert.ok(result);
  assert.equal(result.evidence?.values.newlyObserved, true);
  assert.equal(result.evidence?.values.relativeDelta, null);
  assert.match(result.changed, /newly_observed/);
  assert.equal(deriveEditorialRuleInsights(base({ context: context("gsc", "studio"), currentQueryWeeks: rows.map((row) => ({ ...row, impressions: 49 })) })).some((item) => item.ruleId === "R03"), false);
  assert.equal(deriveEditorialRuleInsights(base({ context: context("gsc", "studio"), currentQueryWeeks: rows, previousQueryTotals: [{ query: rows[0].query, pageKey: rows[0].pageKey, impressions: 19, rowKey: "previous:19" }] })).some((item) => item.ruleId === "R03"), false);
  const growing = deriveEditorialRuleInsights(base({ context: context("gsc", "studio"), currentQueryWeeks: rows, previousQueryTotals: [{ query: rows[0].query, pageKey: rows[0].pageKey, impressions: 20, rowKey: "previous:20" }] })).find((item) => item.ruleId === "R03");
  assert.ok(growing);
  assert.equal(growing.evidence?.values.relativeDelta, 4);
});

test("R04 uses only comparable peers and all five-pair/2,000-impression boundaries", () => {
  const target: RuleQueryPage = { query: "identidade visual orçamento", pageKey: canonical("/servicos/identidade-visual"), device: "DESKTOP", country: "BRA", intentGroupId: "ig-a", brand: false, clicks: 10, impressions: 200, position: 5, rowKey: "target" };
  const peers = Array.from({ length: 5 }, (_, index): RuleQueryPage => ({ ...target, query: `peer query ${index}`, pageKey: canonical(`/blog/peer-${index}`), clicks: 40, impressions: 400, rowKey: `peer-${index}` }));
  const prior = { ...target, position: 6, rowKey: "target:previous" };
  const pages = [...base().canonicalPages, ...peers.map((row) => page(new URL(row.pageKey).pathname))];
  const result = deriveEditorialRuleInsights(base({ context: context("gsc", "studio"), canonicalPages: pages, currentQueryPages: [target, ...peers], previousQueryPages: [prior] })).find((item) => item.ruleId === "R04");
  assert.ok(result);
  assert.equal(result.evidence?.values.weightedPeerImpressions, 2000);
  assert.equal(result.evidence?.values.targetCtr, 0.05);
  assert.equal(deriveEditorialRuleInsights(base({ context: context("gsc", "studio"), canonicalPages: pages, currentQueryPages: [target, ...peers.slice(0, 4)], previousQueryPages: [prior] })).some((item) => item.ruleId === "R04"), false);
  assert.equal(deriveEditorialRuleInsights(base({ context: context("gsc", "studio"), canonicalPages: pages, currentQueryPages: [target, ...peers.map((row) => ({ ...row, country: "USA" }))], previousQueryPages: [prior] })).some((item) => item.ruleId === "R04"), false);
});

test("R05 requires the article, user, related-query and distinct-brief thresholds", () => {
  const input = base({ context: context("ga4", "gsc", "studio"), pageMetrics: [{ pageKey: article("a").pageKey!, views: 50, activeUsers: 10, rowKey: "page:a" }], pageQueryTotals: [{ pageKey: article("a").pageKey!, query: "identidade visual", intentGroupId: "ig-a", impressions: 50, rowKey: "query:a" }] });
  const result = deriveEditorialRuleInsights(input).find((item) => item.ruleId === "R05");
  assert.ok(result);
  assert.equal(result.briefId, "brief-new");
  assert.equal(deriveEditorialRuleInsights(base({ ...input, pageMetrics: [{ ...input.pageMetrics[0], activeUsers: 9 }] })).some((item) => item.ruleId === "R05"), false);
  assert.equal(deriveEditorialRuleInsights(base({ ...input, pageQueryTotals: [{ ...input.pageQueryTotals[0], impressions: 49 }] })).some((item) => item.ruleId === "R05"), false);
});

test("R07 requires complete catalog, exact P1/P2 status and a verified published destination", () => {
  const input = base({ context: context("studio"), articles: [article("a", { intentGroupIds: ["ig-other"] }), article("b", { intentGroupIds: ["ig-other"] }), article("c", { intentGroupIds: ["ig-other"] })], currentQueryPages: [], currentQueryWeeks: [] });
  const result = deriveEditorialRuleInsights(input).find((item) => item.ruleId === "R07");
  assert.ok(result);
  assert.equal(result.maturity, "strategic");
  assert.equal(deriveEditorialRuleInsights(base({ ...input, articlesComplete: false })).some((item) => item.ruleId === "R07"), false);
  assert.equal(deriveEditorialRuleInsights(base({ ...input, keywords: [keyword({ priority: "P2 condicionado", eligiblePriority: false })] })).some((item) => item.ruleId === "R07"), false);
  assert.equal(deriveEditorialRuleInsights(base({ ...input, canonicalPages: [] })).some((item) => item.ruleId === "R07"), false);
});

test("R08 needs trusted 180-day update metadata and two independent matching declines", () => {
  const target = article("a", { updatedAt: "2025-01-01", updatedAtVerified: true, classificationRevision: 3 });
  const comp = (id: string, currentPeriod: RulePeriod, baselinePeriod: RulePeriod): RuleUpdateComparison => ({ id, metric: "views", current: 70, baseline: 100, currentPeriod, baselinePeriod, rowKeys: [`${id}:current`, `${id}:baseline`], pageKey: target.pageKey!, classificationRevision: 3 });
  const comparisons = [comp("new", current, previous), comp("old", { start: "2026-09-06", end: "2026-10-03", timeZone: "America/Rio_Branco" }, { start: "2026-08-09", end: "2026-09-05", timeZone: "America/Rio_Branco" })];
  const result = deriveEditorialRuleInsights(base({ articles: [target], context: context("ga4", "studio"), updateComparisons: new Map([[target.pageKey!, comparisons]]) })).find((item) => item.ruleId === "R08");
  assert.ok(result);
  assert.equal(result.maturity, "repeated");
  assert.equal(deriveEditorialRuleInsights(base({ articles: [article("a", { updatedAt: null, updatedAtVerified: false })], context: context("ga4", "studio"), updateComparisons: new Map([[target.pageKey!, comparisons]]) })).some((item) => item.ruleId === "R08"), false);
  const overlap = [comparisons[0], { ...comparisons[1], currentPeriod: current }];
  assert.equal(deriveEditorialRuleInsights(base({ articles: [target], context: context("ga4", "studio"), updateComparisons: new Map([[target.pageKey!, overlap]]) })).some((item) => item.ruleId === "R08"), false);
});

test("R09 remains a human hypothesis and requires two canonical same-language intent pages", () => {
  const q = "identidade visual orçamento";
  const keywordValue = keyword();
  const a = page("/servicos/identidade-visual", { kind: "service" });
  const b = page("/blog/identidade-visual", { kind: "article" });
  const rows: RuleQueryPage[] = [a, b].map((item, index) => ({ query: q, pageKey: item.pageKey, device: null, country: null, intentGroupId: "ig-a", brand: false, clicks: 2, impressions: 100, position: 5, rowKey: `q:${index}`, locale: "pt" }));
  const result = deriveEditorialRuleInsights(base({ context: context("gsc", "studio"), keywords: [keywordValue], canonicalPages: [a, b], currentQueryPages: rows })).find((item) => item.ruleId === "R09");
  assert.ok(result);
  assert.match(result.interpretation, /Hipótese/);
  const mixed = [{ ...rows[0] }, { ...rows[1], locale: "en" }];
  assert.equal(deriveEditorialRuleInsights(base({ context: context("gsc", "studio"), canonicalPages: [a, b], currentQueryPages: mixed })).some((item) => item.ruleId === "R09"), false);
  assert.equal(deriveEditorialRuleInsights(base({ context: context("gsc", "studio"), canonicalPages: [a, { ...b, aliasesVerified: false }], currentQueryPages: rows })).some((item) => item.ruleId === "R09"), false);
});
