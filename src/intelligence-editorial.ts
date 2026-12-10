import type { IntelligenceEnvelope, IntelligenceFilters, IntelligenceState } from "../packages/contracts/intelligence";
import type { Env } from "./env";
import { shiftDay } from "../packages/contracts/jarvis-periods";
import { sha256 } from "./hash";
import { loadIntelligenceCatalogue, type CataloguePublication } from "./intelligence-catalogue";
import { loadIntelligenceSnapshot } from "./intelligence-store";
import { deriveEditorialRuleInsights, type AdvancedRuleInput, type RuleEvidenceContext, type RulePeriod, type RuleSnapshotEvidence } from "./intelligence-rules";

type Source = "ga4" | "gsc" | "studio";
type Query = "ga_pages" | "ga_article_daily" | "gsc_query_page" | "gsc_query_daily" | "gsc_query_page_stratified";
type Range = { start: string; end: string };
const zones: Record<Source, string> = { ga4: "America/Rio_Branco", gsc: "America/Los_Angeles", studio: "America/Fortaleza" };
const previous = (range: Range): Range => {
  const days = Math.round((Date.parse(range.end) - Date.parse(range.start)) / 86400000) + 1;
  return { start: shiftDay(range.start, -days), end: shiftDay(range.start, -1) };
};
const snapshotKey = (source: Source, query: Query, hash: string) => `intel:v1:${source}:${query}:${hash}`;
async function cachedRange(env: Env, source: Source, query: Query, filters: IntelligenceFilters, range: Range, now: number): Promise<IntelligenceEnvelope> {
  const property = source === "ga4" ? "560757639" : "sc-domain:marioserafim.com.br";
  const hash = await sha256(JSON.stringify({ source, query, property: source === "studio" ? "studio-context" : property, ...range, filters: { scope: filters.scope }, page: null, canonicalVersion: "canonical-1", queryVersion: "1" }));
  const cached = await loadIntelligenceSnapshot(env, snapshotKey(source, query, hash));
  if (cached) return { ...cached.body, stale: cached.nextAt <= now || cached.fetchedAt > now,
    fetchedAt: new Date(cached.fetchedAt).toISOString(),
    expiresAt: new Date(cached.nextAt).toISOString() };
  const state: IntelligenceState = filters.scope === "all" ? "pending" : "conditioned";
  return { version: "intelligence-1.0", state, filterHash: hash, requested: { ...range, timeZone: zones[source] }, effective: null,
    previous: { ...previous(range), timeZone: zones[source] }, fetchedAt: null, expiresAt: null, stale: true, source, snapshotId: null,
    coverage: { complete: false, truncated: false, privacy: false, sampled: false, rowCount: null, returnedRows: 0, sourceTimeZone: zones[source], limitations: [] },
    data: null, errorCode: null, retryAt: null };
}
function evidence(item: IntelligenceEnvelope): RuleSnapshotEvidence | null {
  return item.snapshotId ? { id: item.snapshotId, source: item.source, state: item.state, complete: item.coverage.complete,
    truncated: item.coverage.truncated, privacy: item.coverage.privacy, sampled: item.coverage.sampled,
    rowCount: item.coverage.rowCount, returnedRows: item.coverage.returnedRows,
    timeZone: item.coverage.sourceTimeZone, limitations: item.coverage.limitations, stale: item.stale } : null;
}
function rows(item: IntelligenceEnvelope | null): any[] {
  const values = (item?.data as { rows?: unknown } | null)?.rows;
  return Array.isArray(values) ? values : [];
}
const headerIndex = (item: IntelligenceEnvelope, type: "dimensionHeaders" | "metricHeaders", name: string) => {
  const headers = (item.data as any)?.[type];
  return Array.isArray(headers) ? headers.findIndex((entry: any) => entry?.name === name) : -1;
};
function gaPageKey(host: unknown, path: unknown): string | null {
  if (host !== "marioserafim.com.br" || typeof path !== "string" || !path.startsWith("/") || path.includes("?") || path.includes("#")) return null;
  try { const url = new URL(path, "https://marioserafim.com.br"); return url.origin === "https://marioserafim.com.br" && url.pathname === path && !url.search && !url.hash ? `${url.origin}${url.pathname}` : null; }
  catch { return null; }
}
function gscPageKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try { const url = new URL(value); return url.protocol === "https:" && url.hostname === "marioserafim.com.br" && !url.username && !url.password && !url.port && !url.search && !url.hash && !/%(?:2f|5c)/i.test(url.pathname) && `${url.origin}${url.pathname}` === value ? value : null; }
  catch { return null; }
}
function dateValue(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}
const exact = (value: string) => value.normalize("NFKC").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim();

/** Builds rule inputs only from cached, matching source windows; it performs no network requests. */
export async function cachedEditorialInsights(env: Env, filters: IntelligenceFilters, gaRange: Range, gscRange: Range, now: number, signalsOnly = false) {
  const unavailable = { insights: [] as ReturnType<typeof deriveEditorialRuleInsights>, evidenceContext: null, snapshotRefs: [],
    publications: new Map<string, CataloguePublication>() };
  if (filters.scope !== "all" || filters.start || filters.days !== 28) return unavailable;
  const gaCurrent = { start: gaRange.start, end: gaRange.end };
  const gaPrevious = previous(gaCurrent), gaOlder = previous(gaPrevious), gaOldest = previous(gaOlder);
  const gscCurrent = { start: gscRange.start, end: gscRange.end }, gscPrevious = previous(gscCurrent);
  const [gaPageWindows, dailyCurrent, dailyPrevious, queryDaily, queryCurrent, queryPrevious, stratifiedCurrent, stratifiedPrevious, catalogue] = await Promise.all([
    Promise.all((signalsOnly ? [gaCurrent] : [gaCurrent, gaPrevious, gaOlder, gaOldest]).map((range) => cachedRange(env, "ga4", "ga_pages", filters, range, now))),
    signalsOnly ? null : cachedRange(env, "ga4", "ga_article_daily", filters, gaCurrent, now),
    signalsOnly ? null : cachedRange(env, "ga4", "ga_article_daily", filters, gaPrevious, now),
    signalsOnly ? null : cachedRange(env, "gsc", "gsc_query_daily", filters, gscCurrent, now),
    cachedRange(env, "gsc", "gsc_query_page", filters, gscCurrent, now),
    signalsOnly ? null : cachedRange(env, "gsc", "gsc_query_page", filters, gscPrevious, now),
    signalsOnly ? null : cachedRange(env, "gsc", "gsc_query_page_stratified", filters, gscCurrent, now),
    signalsOnly ? null : cachedRange(env, "gsc", "gsc_query_page_stratified", filters, gscPrevious, now),
    loadIntelligenceCatalogue(env, signalsOnly ? now : undefined),
  ]);
  const currentGa = gaPageWindows[0];
  if (signalsOnly && (!catalogue.coverage.complete || !catalogue.coverage.canonicalLinksVerified ||
    !currentGa.snapshotId || !queryCurrent.snapshotId || currentGa.stale || queryCurrent.stale)) return unavailable;
  const { results: classificationRows } = await env.DB.prepare(`SELECT c.page_id,c.revision,c.cluster,c.topic_id
    FROM json_each(?) ids JOIN intelligence_classifications c
      ON c.page_id=ids.value AND c.revision=(SELECT MAX(revision) FROM intelligence_classifications WHERE page_id=ids.value)`)
    .bind(JSON.stringify(catalogue.articles.map(({ id }) => id)))
    .all<{ page_id: string; revision: number; cluster: string | null; topic_id: string | null }>();
  const classifications = new Map(classificationRows.map((item) => [item.page_id, item]));
  const articles = catalogue.articles.map((item: any) => {
    const current = classifications.get(item.id);
    return { id: String(item.id), pageKey: typeof item.pageKey === "string" ? item.pageKey : null,
      canonicalUrl: typeof item.canonicalUrl === "string" ? item.canonicalUrl : null, canonicalVerified: item.canonicalVerified === true,
      locale: item.locale === "en" ? "en" : "pt", status: item.status === "published" ? "published" as const : item.status === "reserved" ? "reserved" as const : "draft" as const,
      publishedAt: typeof item.publishedAt === "string" ? item.publishedAt : null, updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : null,
      updatedAtVerified: item.updatedAtVerified === true, cluster: current ? current.cluster : item.cluster ?? null, topicId: current?.topic_id ?? null,
      intentGroupIds: Array.isArray(item.intentGroupIds) ? item.intentGroupIds.filter((id: any) => typeof id === "string") : [],
      classificationRevision: current?.revision ?? 0, subtopicIds: Array.isArray(item.subtopicIds) ? item.subtopicIds.filter((id: any) => typeof id === "string") : [],
      briefId: typeof item.briefId === "string" ? item.briefId : null, purpose: typeof item.purpose === "string" ? item.purpose : null,
      migrationOrRedirect: item.migrationOrRedirect === false ? false : true };
  });
  const canonicalArticles = new Map(articles.filter((item: any) => item.canonicalVerified && item.pageKey && item.pageKey === item.canonicalUrl).map((item: any) => [item.pageKey, item]));
  const strategy: any = catalogue.strategy ?? {};
  const keywords = (Array.isArray(strategy.keywords) ? strategy.keywords : []).filter((item: any) => item && typeof item.id === "string" && typeof item.phrase === "string").map((item: any) => ({
    id: item.id, phrase: item.phrase, aliases: Array.isArray(item.aliases) ? item.aliases.filter((value: any) => typeof value === "string") : [],
    priority: typeof item.priority === "string" ? item.priority : "", eligiblePriority: item.eligiblePriority === true,
    intentGroupId: typeof item.intentGroupId === "string" ? item.intentGroupId : null,
    servicePageKey: typeof item.servicePageKey === "string" ? item.servicePageKey : null, servicePagePublished: item.servicePagePublished === true,
    targetPageKey: typeof item.targetPageKey === "string" ? item.targetPageKey : null,
    strategyDistinguishesPurpose: typeof item.strategyDistinguishesPurpose === "boolean" ? item.strategyDistinguishesPurpose : null,
  }));
  const canonicalPages = articles.map((item: any) => ({ pageKey: item.pageKey ?? "", locale: item.locale, status: item.status, kind: "article" as const,
    canonicalVerified: item.canonicalVerified, intentGroupIds: item.intentGroupIds, purpose: item.purpose,
    aliasesVerified: item.aliasesVerified === true, migrationOrRedirect: item.migrationOrRedirect }));
  const briefs = (Array.isArray(strategy.briefs) ? strategy.briefs : []).map((item: any) => ({ id: String(item.id),
    cluster: typeof item.cluster === "string" ? item.cluster : null, intentGroupId: typeof item.intentGroupId === "string" ? item.intentGroupId : null,
    subtopicId: typeof item.subtopicId === "string" ? item.subtopicId : null, angleId: typeof item.angleId === "string" ? item.angleId : null,
    angle: typeof item.angle === "string" ? item.angle : null }));
  const recentAngles = (Array.isArray(strategy.recentAngles) ? strategy.recentAngles : []).map((item: any) => ({ briefId: typeof item.briefId === "string" ? item.briefId : null, angleId: typeof item.angleId === "string" ? item.angleId : null }));
  const metricsByPage = (snapshot: IntelligenceEnvelope) => {
    const host = headerIndex(snapshot, "dimensionHeaders", "hostName"), path = headerIndex(snapshot, "dimensionHeaders", "pagePath");
    const views = headerIndex(snapshot, "metricHeaders", "screenPageViews"), users = headerIndex(snapshot, "metricHeaders", "activeUsers");
    const metrics = new Map<string, Omit<AdvancedRuleInput["pageMetrics"][number], "pageKey">>();
    for (const [index, row] of rows(snapshot).entries()) {
      const dim = row.dimensionValues?.map((value: any) => value?.value) ?? [];
      const pageKey = gaPageKey(dim[host], dim[path]);
      if (pageKey && canonicalArticles.has(pageKey) && !metrics.has(pageKey))
        metrics.set(pageKey, { views: Number(row.metricValues?.[views]?.value) || 0, activeUsers: users < 0 ? 0 : Number(row.metricValues?.[users]?.value) || 0, rowKey: `${snapshot.snapshotId}:row:${index}` });
    }
    return metrics;
  };
  const gaPageMetrics = gaPageWindows.map(metricsByPage);
  const pageMetrics = Array.from(gaPageMetrics[0], ([pageKey, metric]) => ({ pageKey, ...metric }));
  const daily = (snapshot: IntelligenceEnvelope | null): AdvancedRuleInput["articleDaily"] => {
    if (!snapshot) return [];
    const date = headerIndex(snapshot, "dimensionHeaders", "date"), host = headerIndex(snapshot, "dimensionHeaders", "hostName"), path = headerIndex(snapshot, "dimensionHeaders", "pagePath"), views = headerIndex(snapshot, "metricHeaders", "screenPageViews");
    return rows(snapshot).flatMap((row: any, index: number) => {
      const dim = row.dimensionValues?.map((value: any) => value?.value) ?? [], key = gaPageKey(dim[host], dim[path]), day = dateValue(dim[date]);
      if (!key || !canonicalArticles.has(key) || !day || views < 0) return [];
      return [{ pageKey: key, date: day, views: Number(row.metricValues?.[views]?.value) || 0, activeUsers: 0, rowKey: `${snapshot.snapshotId}:row:${index}` }];
    });
  };
  const keywordFor = (query: string) => keywords.find((item: any) => [item.phrase, ...item.aliases].some((alias: string) => exact(alias) === exact(query)));
  const gscRows = (snapshot: IntelligenceEnvelope | null) => {
    if (!snapshot) return [];
    const dims = (snapshot.data as any)?.dimensions;
    if (!Array.isArray(dims)) return [];
    const get = (row: any, name: string) => row.keys?.[dims.indexOf(name)];
    return rows(snapshot).map((row: any, index: number) => ({ row, index, query: get(row, "query"), pageKey: gscPageKey(get(row, "page")), date: get(row, "date"), device: get(row, "device"), country: get(row, "country") }))
      .filter((item: any) => typeof item.query === "string" && item.pageKey);
  };
  const queryWeeks = gscRows(queryDaily).flatMap((item: any) => typeof item.date === "string" ? [{ query: item.query, pageKey: item.pageKey, date: item.date, impressions: Number(item.row.impressions) || 0, rowKey: `${queryDaily?.snapshotId}:row:${item.index}` }] : []);
  const queryTotals = (snapshot: IntelligenceEnvelope | null) => gscRows(snapshot).map((item: any) => ({ query: item.query, pageKey: item.pageKey, impressions: Number(item.row.impressions) || 0, rowKey: `${snapshot?.snapshotId}:row:${item.index}` }));
  const queryPages = (snapshot: IntelligenceEnvelope | null) => gscRows(snapshot).map((item: any) => {
    const keyword = keywordFor(item.query), article: any = canonicalArticles.get(item.pageKey);
    return { query: item.query, pageKey: item.pageKey, device: typeof item.device === "string" ? item.device : null, country: typeof item.country === "string" ? item.country : null,
      intentGroupId: keyword?.intentGroupId ?? null, brand: null, clicks: Number(item.row.clicks) || 0, impressions: Number(item.row.impressions) || 0,
      position: Number(item.row.position) || 0, rowKey: `${snapshot?.snapshotId}:row:${item.index}`, locale: article?.locale ?? null, aliasConflict: false };
  });
  const pageQueryTotals = gscRows(queryCurrent).map((item: any) => ({ pageKey: item.pageKey, query: item.query, intentGroupId: keywordFor(item.query)?.intentGroupId ?? null, impressions: Number(item.row.impressions) || 0, rowKey: `${queryCurrent.snapshotId}:row:${item.index}` }));
  const updateComparisons: AdvancedRuleInput["updateComparisons"] = new Map();
  const updatePeriods = [gaCurrent, gaPrevious, gaOlder, gaOldest].map((item) => ({ ...item, timeZone: zones.ga4 }));
  for (const article of signalsOnly ? [] : articles) {
    if (!article.pageKey) continue;
    const values = gaPageMetrics.map((metrics) => metrics.get(article.pageKey!));
    if (values.every((value) => value !== undefined)) updateComparisons.set(article.pageKey, [
      { id: `${article.id}:newer`, metric: "views", current: values[0]!.views, baseline: values[1]!.views, currentPeriod: updatePeriods[0], baselinePeriod: updatePeriods[1], rowKeys: [values[0]!.rowKey, values[1]!.rowKey], pageKey: article.pageKey, classificationRevision: article.classificationRevision },
      { id: `${article.id}:older`, metric: "views", current: values[2]!.views, baseline: values[3]!.views, currentPeriod: updatePeriods[2], baselinePeriod: updatePeriods[3], rowKeys: [values[2]!.rowKey, values[3]!.rowKey], pageKey: article.pageKey, classificationRevision: article.classificationRevision },
    ]);
  }
  const snapshots = [dailyCurrent, dailyPrevious, ...gaPageWindows, queryDaily, queryCurrent, queryPrevious, stratifiedCurrent, stratifiedPrevious].flatMap((snapshot) => {
    const entry = snapshot && evidence(snapshot);
    return entry ? [entry] : [];
  });
  if (catalogue.snapshotIds.length) snapshots.push({ id: catalogue.snapshotIds[0], relatedIds: catalogue.snapshotIds.slice(1), source: "studio",
    state: catalogue.coverage.complete ? "available" : catalogue.articles.length ? "insufficient" : "pending", complete: catalogue.coverage.complete,
    truncated: catalogue.coverage.truncated, privacy: false, sampled: false, rowCount: catalogue.coverage.totalKnown, returnedRows: catalogue.coverage.returnedRows,
    timeZone: zones.studio, limitations: catalogue.coverage.complete ? [] : ["Catálogo Studio incompleto ou ainda não paginado integralmente."],
    stale: !catalogue.fetchedAt || now - Date.parse(catalogue.fetchedAt) >= 24 * 60 * 60 * 1000 });
  const context: RuleEvidenceContext = { snapshots: snapshots.slice(0, 12), filters: { scope: filters.scope, days: filters.days, hostName: "marioserafim.com.br", gscProperty: "sc-domain:marioserafim.com.br", gscDelayDays: 3 }, strategyVersion: typeof strategy.knowledgeVersion === "string" ? strategy.knowledgeVersion : null };
  const recommendationContext: RuleEvidenceContext = {
    ...context,
    snapshots: snapshots.filter((item) => item.id === currentGa.snapshotId || item.id === queryCurrent.snapshotId || item.source === "studio"),
  };
  const period = (range: Range, source: Source): RulePeriod => ({ ...range, timeZone: zones[source] });
  const input: AdvancedRuleInput = {
    currentPeriod: period(gaCurrent, "ga4"), previousPeriod: period(gaPrevious, "ga4"), recommendationContext,
    ga4Periods: { current: period(gaCurrent, "ga4"), previous: period(gaPrevious, "ga4") },
    gscPeriods: { current: period(gscCurrent, "gsc"), previous: period(gscPrevious, "gsc") }, context, articles,
    articlesComplete: catalogue.coverage.complete, draftsAndReservationsComplete: strategy.reservationsComplete === true,
    strategyComplete: strategy.keywordCorpusComplete === true && strategy.briefCatalogComplete === true,
    intentAssignmentsComplete: strategy.intentAssignmentsComplete === true, keywordCorpusComplete: strategy.keywordCorpusComplete === true,
    keywords, canonicalPages, briefs, recentAngles, recentAnglesComplete: strategy.recentAnglesComplete === true,
    articleDaily: daily(dailyCurrent), previousArticleDaily: daily(dailyPrevious), currentQueryWeeks: queryWeeks,
    previousQueryTotals: queryTotals(queryPrevious), currentQueryPages: queryPages(stratifiedCurrent), previousQueryPages: queryPages(stratifiedPrevious),
    pageMetrics, pageQueryTotals, updateComparisons, classificationsStable: false, canonicalAliasConflicts: new Set(),
  };
  const snapshotRefs = signalsOnly ? [
    ...[currentGa, queryCurrent].map((snapshot) => ({
      id: snapshot.snapshotId!, fetchedAt: Date.parse(snapshot.fetchedAt!), expiresAt: Date.parse(snapshot.expiresAt!),
    })),
    ...catalogue.snapshotRefs,
  ] : [];
  return { insights: deriveEditorialRuleInsights(input), evidenceContext: context, snapshotRefs, publications: catalogue.publications };
}
