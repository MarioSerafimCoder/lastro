import type { Env } from "./env";
import { readBounded } from "./connectors";
import { analyticsAccessToken } from "./analytics";
import { safeSearchQuery, searchConsoleAccessToken, validSearchMetrics } from "./search-console";
import { canonicalPage } from "./intelligence-normalize";
import { attestIntelligenceGa4Quota, loadGa4Compatibility, reserveIntelligenceQuota, saveGa4Compatibility } from "./intelligence-store";
import { ApiFault } from "./errors";
import { sha256 } from "./hash";

export type DateRange = { start: string; end: string };
export const audienceQueries = {
  acquisition: "ga_acquisition", country: "ga_country", city: "ga_city",
  device: "ga_device", landing: "ga_landing", language: "ga_browser_language",
  returning: "ga_returning",
} as const;
export type AudienceQuery = typeof audienceQueries[keyof typeof audienceQueries];
type GaQueryId = "ga_overview" | "ga_daily" | "ga_pages" | "ga_article_daily" | "ga_events" | "ga_event_daily" | AudienceQuery;
type GscQueryId = "gsc_total" | "gsc_daily" | "gsc_pages" | "gsc_queries" | "gsc_query_page" | "gsc_query_daily" | "gsc_query_page_stratified";
const eventNames = ["service_view", "contact_click", "whatsapp_click", "form_start", "generate_lead", "blog_to_service"] as const;
const gaTemplates: Record<GaQueryId, { dimensions: string[]; metrics: string[]; limit: number }> = {
  ga_overview: { dimensions: [], metrics: ["activeUsers", "totalUsers", "newUsers", "sessions", "engagedSessions", "screenPageViews", "engagementRate", "userEngagementDuration"], limit: 1 },
  ga_daily: { dimensions: ["date"], metrics: ["activeUsers", "totalUsers", "newUsers", "sessions", "engagedSessions", "screenPageViews", "engagementRate", "userEngagementDuration"], limit: 90 },
  ga_pages: { dimensions: ["hostName", "pagePath"], metrics: ["screenPageViews", "activeUsers", "userEngagementDuration"], limit: 250 },
  ga_article_daily: { dimensions: ["date", "hostName", "pagePath"], metrics: ["screenPageViews"], limit: 1000 },
  ga_events: { dimensions: ["eventName"], metrics: ["eventCount"], limit: 6 },
  ga_event_daily: { dimensions: ["date", "eventName"], metrics: ["eventCount"], limit: 250 },
  ga_acquisition: { dimensions: ["sessionSourceMedium", "sessionDefaultChannelGroup"], metrics: ["sessions", "engagedSessions", "engagementRate", "activeUsers"], limit: 250 },
  ga_country: { dimensions: ["countryId", "country"], metrics: ["activeUsers", "sessions", "screenPageViews"], limit: 250 },
  ga_city: { dimensions: ["countryId", "cityId", "city"], metrics: ["activeUsers", "sessions"], limit: 250 },
  ga_device: { dimensions: ["deviceCategory"], metrics: ["activeUsers", "sessions", "screenPageViews"], limit: 250 },
  ga_landing: { dimensions: ["landingPage"], metrics: ["sessions", "engagedSessions", "engagementRate"], limit: 250 },
  ga_browser_language: { dimensions: ["languageCode"], metrics: ["activeUsers", "sessions"], limit: 250 },
  ga_returning: { dimensions: [], metrics: ["totalUsers"], limit: 1 },
};
const gscDimensions: Record<GscQueryId, string[]> = {
  gsc_total: [], gsc_daily: ["date"], gsc_pages: ["page"], gsc_queries: ["query"], gsc_query_page: ["query", "page"],
  gsc_query_daily: ["date", "query", "page"], gsc_query_page_stratified: ["query", "page", "device", "country"],
};
const hostnameFilter = { filter: { fieldName: "hostName", stringFilter: { matchType: "EXACT", value: "marioserafim.com.br" } } };
const pageRegex = "^https://marioserafim\\.com\\.br/";

export function checkIntelligenceCompatibility(source: "ga4" | "gsc", queryId: string) {
  if (source === "ga4") return Object.hasOwn(gaTemplates, queryId);
  return Object.hasOwn(gscDimensions, queryId);
}

function ga4DimensionFilter(queryId: string) {
  const expressions: unknown[] = [hostnameFilter];
  if (queryId === "ga_events" || queryId === "ga_event_daily") expressions.push({ filter: { fieldName: "eventName", inListFilter: { values: [...eventNames], caseSensitive: true } } });
  if (queryId === "ga_returning") expressions.push({ filter: { fieldName: "newVsReturning", stringFilter: { matchType: "EXACT", value: "returning" } } });
  return { andGroup: { expressions } };
}
async function ga4CompatibilityHash(queryId: GaQueryId) {
  const template = gaTemplates[queryId];
  return sha256(JSON.stringify({ property: "560757639", queryId, dimensions: template.dimensions, metrics: template.metrics, dimensionFilter: ga4DimensionFilter(queryId), queryVersion: "2" }));
}
export async function ga4CompatibilityState(env: Env, queryId: string, at = Date.now()): Promise<boolean | null> {
  if (!Object.hasOwn(gaTemplates, queryId)) return false;
  return loadGa4Compatibility(env, queryId, await ga4CompatibilityHash(queryId as GaQueryId), at);
}

function limitedState(report: any) {
  if (report?.metadata?.subjectToThresholding) return { state: "privacy" as const, reason: "thresholding" };
  if (report?.metadata?.dataLossFromOtherRow || report?.metadata?.samplingMetadatas?.length || report?.metadata?.dataTruncationReasons?.length)
    return { state: "insufficient" as const, reason: "partial_or_sampled" };
  return null;
}
function validGaReport(report: any, query: { dimensions: string[]; metrics: string[]; limit: number }) {
  if (report?.dimensionHeaders?.map((value: any) => value.name).join(",") !== query.dimensions.join(",")) return false;
  if (report?.metricHeaders?.map((value: any) => value.name).join(",") !== query.metrics.join(",")) return false;
  if (!Array.isArray(report.rows) || report.rows.length > query.limit) return false;
  for (const row of report.rows) {
    if (row.dimensionValues?.length !== query.dimensions.length || row.metricValues?.length !== query.metrics.length) return false;
    for (const value of row.metricValues) if (!Number.isFinite(Number(value.value)) || Number(value.value) < 0) return false;
  }
  return true;
}

/** Every Google request consumes a pre-attested D1 reservation before OAuth or network I/O. */
export async function runIntelligenceGa4(env: Env, queryId: string, range: DateRange) {
  if (!Object.hasOwn(gaTemplates, queryId)) throw new ApiFault(400, "intelligence_query_invalid", "Consulta GA4 não permitida.");
  const template = gaTemplates[queryId as GaQueryId];
  const tupleHash = await ga4CompatibilityHash(queryId as GaQueryId);
  let compatible = await loadGa4Compatibility(env, queryId, tupleHash);
  let accessToken: string | null = null;
  try {
    if (compatible === false) return { state: "conditioned" as const, data: null, errorCode: "ga4_incompatible" };
    if (compatible === null) {
      if (!await reserveIntelligenceQuota(env, "ga4_core", 500)) return { state: "quota_blocked" as const, data: null, errorCode: "budget_unattested" };
      accessToken = await analyticsAccessToken(env);
      const compatibilityResponse = await fetch("https://analyticsdata.googleapis.com/v1beta/properties/560757639:checkCompatibility", {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(10000),
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ dimensions: template.dimensions.map((name) => ({ name })), metrics: template.metrics.map((name) => ({ name })), dimensionFilter: ga4DimensionFilter(queryId) }),
      });
      if (!compatibilityResponse.ok) {
        await compatibilityResponse.body?.cancel();
        return { state: compatibilityResponse.status === 429 ? "quota_blocked" as const : "unavailable" as const, data: null, errorCode: compatibilityResponse.status === 429 ? "provider_quota" : "ga4_compatibility_unavailable" };
      }
      const report = JSON.parse(await readBounded(compatibilityResponse, 65536));
      const dimensions = report.dimensionCompatibilities;
      const metrics = report.metricCompatibilities;
      const expectedDimensions = template.dimensions;
      const expectedMetrics = template.metrics;
      if (!Array.isArray(dimensions) || !Array.isArray(metrics) || dimensions.length !== expectedDimensions.length || metrics.length !== expectedMetrics.length ||
        !expectedDimensions.every((name) => dimensions.some((item: any) => item.dimensionMetadata?.apiName === name && ["COMPATIBLE", "INCOMPATIBLE"].includes(item.compatibility))) ||
        !expectedMetrics.every((name) => metrics.some((item: any) => item.metricMetadata?.apiName === name && ["COMPATIBLE", "INCOMPATIBLE"].includes(item.compatibility))))
        return { state: "error" as const, data: null, errorCode: "ga4_compatibility_unknown" };
      compatible = dimensions.every((item: any) => item.compatibility === "COMPATIBLE") && metrics.every((item: any) => item.compatibility === "COMPATIBLE");
      await saveGa4Compatibility(env, queryId, tupleHash, compatible);
      if (!compatible) return { state: "conditioned" as const, data: null, errorCode: "ga4_incompatible" };
    }
    if (!await reserveIntelligenceQuota(env, "ga4_core", 500)) return { state: "quota_blocked" as const, data: null, errorCode: "budget_unattested" };
    accessToken ??= await analyticsAccessToken(env);
    const response = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/560757639:runReport`, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ dateRanges: [{ startDate: range.start, endDate: range.end }], dimensions: template.dimensions.map((name) => ({ name })), metrics: template.metrics.map((name) => ({ name })), limit: template.limit, dimensionFilter: ga4DimensionFilter(queryId), returnPropertyQuota: true }),
    });
    if (!response.ok) { await response.body?.cancel(); return { state: response.status === 429 ? "quota_blocked" as const : "unavailable" as const, data: null, errorCode: response.status === 429 ? "provider_quota" : "ga4_unavailable" }; }
    const report = JSON.parse(await readBounded(response, 262144));
    if (!await attestIntelligenceGa4Quota(env, report?.propertyQuota))
      return { state: "quota_blocked" as const, data: null, errorCode: "ga4_quota_attestation_incomplete" };
    const limited = limitedState(report);
    if (limited) return { state: limited.state, data: null, errorCode: limited.reason };
    if (!validGaReport(report, template)) return { state: "error" as const, data: null, errorCode: "ga4_schema_mismatch" };
    const { dimensionHeaders, metricHeaders, rows, rowCount } = report;
    const data = { dimensionHeaders, metricHeaders, rows, rowCount };
    const bounded = ["ga_pages", "ga_article_daily", "ga_event_daily"].includes(queryId) ||
      (template.dimensions.length > 0 && Object.values(audienceQueries).some((query) => query === queryId));
    if (bounded && (rowCount > rows.length || (rowCount === undefined && rows.length === template.limit)))
      return { state: "insufficient" as const, data, errorCode: "row_limit", coverage: { complete: false, truncated: true, rowCount: Number.isSafeInteger(rowCount) ? rowCount : null, returnedRows: rows.length, limitations: ["A resposta atingiu o limite fixo de linhas; regras que exigem completude foram suspensas."] } };
    return { state: rows.length ? "available" as const : "confirmed_zero" as const, data, errorCode: null };
  } catch (error) {
    const code = error instanceof ApiFault ? error.code : error instanceof Error && error.name === "TimeoutError" ? "timeout" : "ga4_unavailable";
    return { state: code.includes("quota") ? "quota_blocked" as const : "unavailable" as const, data: null, errorCode: code.slice(0, 80) };
  }
}

export async function runIntelligenceGsc(env: Env, queryId: string, range: DateRange) {
  if (!Object.hasOwn(gscDimensions, queryId)) throw new ApiFault(400, "intelligence_query_invalid", "Consulta Search Console não permitida.");
  const reserved = await reserveIntelligenceQuota(env, "gsc", 1);
  if (!reserved) return { state: "quota_blocked" as const, data: null, errorCode: "budget_unattested" };
  try {
    const token = await searchConsoleAccessToken(env);
    const dimensions = gscDimensions[queryId as GscQueryId];
    const limit = dimensions.length ? 250 : 1;
    const body: Record<string, unknown> = {
      startDate: range.start, endDate: range.end, dimensions, type: "web", dataState: "final",
      aggregationType: "auto", rowLimit: limit,
      dimensionFilterGroups: [{ groupType: "and", filters: [{ dimension: "page", operator: "includingRegex", expression: pageRegex }] }],
    };
    const response = await fetch("https://www.googleapis.com/webmasters/v3/sites/" + encodeURIComponent("sc-domain:marioserafim.com.br") + "/searchAnalytics/query", {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!response.ok) { await response.body?.cancel(); return { state: response.status === 429 ? "quota_blocked" as const : "unavailable" as const, data: null, errorCode: response.status === 429 ? "provider_quota" : "gsc_unavailable" }; }
    const report = JSON.parse(await readBounded(response, 262144));
    const invalid = { state: "error" as const, data: null, errorCode: "gsc_schema_mismatch" };
    if (report?.responseAggregationType !== "byPage" ||
      (report.rows !== undefined && (!Array.isArray(report.rows) || report.rows.length > limit))) return invalid;
    const rawRows: unknown[] = report.rows ?? [];
    const rows = [];
    let privateQueries = false;
    const queryIndex = dimensions.indexOf("query"), pageIndex = dimensions.indexOf("page");
    for (const row of rawRows) {
      if (!validSearchMetrics(row)) return invalid;
      const keys = (row as { keys?: unknown }).keys ?? (dimensions.length === 0 ? [] : null);
      if (!Array.isArray(keys) || keys.length !== dimensions.length || keys.some((key) => typeof key !== "string"))
        return invalid;
      if (queryIndex >= 0 && !safeSearchQuery(keys[queryIndex])) {
        privateQueries = true;
        continue;
      }
      if (pageIndex >= 0 && canonicalPage(keys[pageIndex]).pageKey !== keys[pageIndex]) continue;
      const { clicks, impressions, ctr, position } = row;
      rows.push({ keys, clicks, impressions, ctr, position });
    }
    const data = { aggregation: "byPage", dimensions, rows };
    const truncated = limit > 1 && rawRows.length === limit;
    const coverage = {
      complete: !truncated && queryIndex < 0 && rows.length === rawRows.length,
      truncated, rowCount: null, returnedRows: rows.length,
      limitations: [
        ...(queryIndex >= 0 ? ["A cobertura de consultas do Search Console é parcial."] : []),
        ...(rows.length < rawRows.length ? ["Dimensões privadas ou fora do escopo foram omitidas."] : []),
        ...(truncated ? ["Search Console retornou o limite de linhas."] : []),
      ],
    };
    if (truncated) return { state: "insufficient" as const, data, errorCode: "row_limit", coverage };
    const state = rows.length ? "available" as const : privateQueries ? "privacy" as const :
      coverage.complete ? "confirmed_zero" as const : "insufficient" as const;
    return { state, data, errorCode: null, coverage };
  } catch (error) {
    const code = error instanceof ApiFault ? error.code : error instanceof Error && error.name === "TimeoutError" ? "timeout" : "gsc_unavailable";
    return { state: code.includes("quota") ? "quota_blocked" as const : "unavailable" as const, data: null, errorCode: code.slice(0, 80) };
  }
}

export async function runIntelligenceRealtime(_filters?: { device?: "desktop" | "mobile" | "tablet"; country?: string; cityId?: string }) {
  return { state: "conditioned" as const, data: null, errorCode: "stream_not_verified" };
}
