import type { Env } from "./env";
import { readBounded } from "./connectors";
import { analyticsAccessToken } from "./analytics";
import { searchConsoleAccessToken } from "./search-console";
import { reserveIntelligenceQuota } from "./intelligence-store";
import { ApiFault } from "./errors";

export type DateRange = { start: string; end: string };
type GaQueryId = "ga_overview" | "ga_daily" | "ga_pages" | "ga_events" | "ga_event_daily";
type GscQueryId = "gsc_total" | "gsc_daily" | "gsc_pages" | "gsc_queries" | "gsc_query_page";
const eventNames = ["service_view", "contact_click", "whatsapp_click", "form_start", "generate_lead", "blog_to_service"] as const;
const gaTemplates: Record<GaQueryId, { dimensions: string[]; metrics: string[]; limit: number }> = {
  ga_overview: { dimensions: [], metrics: ["activeUsers", "totalUsers", "newUsers", "sessions", "engagedSessions", "screenPageViews", "engagementRate", "userEngagementDuration"], limit: 1 },
  ga_daily: { dimensions: ["date"], metrics: ["activeUsers", "totalUsers", "newUsers", "sessions", "engagedSessions", "screenPageViews", "engagementRate", "userEngagementDuration"], limit: 90 },
  ga_pages: { dimensions: ["hostName", "pagePath"], metrics: ["screenPageViews", "activeUsers", "userEngagementDuration"], limit: 250 },
  ga_events: { dimensions: ["eventName"], metrics: ["eventCount"], limit: 6 },
  ga_event_daily: { dimensions: ["date", "eventName"], metrics: ["eventCount"], limit: 250 },
};
const gscDimensions: Record<GscQueryId, string[]> = {
  gsc_total: [], gsc_daily: ["date"], gsc_pages: ["page"], gsc_queries: ["query"], gsc_query_page: ["query", "page"],
};
const hostnameFilter = { filter: { fieldName: "hostName", stringFilter: { matchType: "EXACT", value: "marioserafim.com.br" } } };
const pageRegex = "^https://marioserafim\\.com\\.br/";

export function checkIntelligenceCompatibility(source: "ga4" | "gsc", queryId: string) {
  if (source === "ga4") return Object.hasOwn(gaTemplates, queryId);
  return Object.hasOwn(gscDimensions, queryId);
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
  const reserved = await reserveIntelligenceQuota(env, "ga4_core", 500);
  if (!reserved) return { state: "quota_blocked" as const, data: null, errorCode: "budget_unattested" };
  try {
    const accessToken = await analyticsAccessToken(env);
    const template = gaTemplates[queryId as GaQueryId];
    const expressions: unknown[] = [hostnameFilter];
    if (queryId === "ga_events" || queryId === "ga_event_daily") expressions.push({ filter: { fieldName: "eventName", inListFilter: { values: [...eventNames], caseSensitive: true } } });
    const response = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/560757639:runReport`, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ dateRanges: [{ startDate: range.start, endDate: range.end }], dimensions: template.dimensions.map((name) => ({ name })), metrics: template.metrics.map((name) => ({ name })), limit: template.limit, dimensionFilter: { andGroup: { expressions } }, returnPropertyQuota: true }),
    });
    if (!response.ok) { await response.body?.cancel(); return { state: response.status === 429 ? "quota_blocked" as const : "unavailable" as const, data: null, errorCode: response.status === 429 ? "provider_quota" : "ga4_unavailable" }; }
    const report = JSON.parse(await readBounded(response, 262144));
    const limited = limitedState(report);
    if (limited) return { state: limited.state, data: null, errorCode: limited.reason };
    if (!validGaReport(report, template)) return { state: "error" as const, data: null, errorCode: "ga4_schema_mismatch" };
    return { state: report.rows.length ? "available" as const : "confirmed_zero" as const, data: report, errorCode: null };
  } catch (error) {
    const code = error instanceof ApiFault ? error.code : error instanceof Error && error.name === "TimeoutError" ? "timeout" : "ga4_unavailable";
    return { state: code.includes("quota") ? "quota_blocked" as const : "unavailable" as const, data: null, errorCode: code.slice(0, 80) };
  }
}

function validGscRows(rows: any, dimensions: string[]) {
  return Array.isArray(rows) && rows.length <= 250 && rows.every((row) => Array.isArray(row.keys) && row.keys.length === dimensions.length && [row.clicks, row.impressions, row.ctr, row.position].every((value) => Number.isFinite(Number(value)) && Number(value) >= 0) && (Number(row.impressions) > 0 || (Number(row.clicks) === 0 && Number(row.ctr) === 0)));
}
export async function runIntelligenceGsc(env: Env, queryId: string, range: DateRange) {
  if (!Object.hasOwn(gscDimensions, queryId)) throw new ApiFault(400, "intelligence_query_invalid", "Consulta Search Console não permitida.");
  const reserved = await reserveIntelligenceQuota(env, "gsc", 1);
  if (!reserved) return { state: "quota_blocked" as const, data: null, errorCode: "budget_unattested" };
  try {
    const token = await searchConsoleAccessToken(env);
    const dimensions = gscDimensions[queryId as GscQueryId];
    const body: Record<string, unknown> = {
      startDate: range.start, endDate: range.end, dimensions, aggregationType: "byPage", rowLimit: 250,
      dimensionFilterGroups: [{ filters: [{ dimension: "page", operator: "includingRegex", expression: pageRegex }] }],
    };
    const response = await fetch("https://www.googleapis.com/webmasters/v3/sites/" + encodeURIComponent("sc-domain:marioserafim.com.br") + "/searchAnalytics/query", {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!response.ok) { await response.body?.cancel(); return { state: response.status === 429 ? "quota_blocked" as const : "unavailable" as const, data: null, errorCode: response.status === 429 ? "provider_quota" : "gsc_unavailable" }; }
    const rows = JSON.parse(await readBounded(response, 262144));
    if (!validGscRows(rows, dimensions)) return { state: "error" as const, data: null, errorCode: "gsc_schema_mismatch" };
    return { state: rows.length ? "available" as const : "confirmed_zero" as const, data: { aggregation: "byPage", rows }, errorCode: null };
  } catch (error) {
    const code = error instanceof ApiFault ? error.code : error instanceof Error && error.name === "TimeoutError" ? "timeout" : "gsc_unavailable";
    return { state: code.includes("quota") ? "quota_blocked" as const : "unavailable" as const, data: null, errorCode: code.slice(0, 80) };
  }
}

export async function runIntelligenceRealtime(_filters?: { device?: "desktop" | "mobile" | "tablet"; country?: string; cityId?: string }) {
  return { state: "conditioned" as const, data: null, errorCode: "stream_not_verified" };
}
