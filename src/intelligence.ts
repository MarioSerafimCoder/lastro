import { localDay, shiftDay } from "../packages/contracts/jarvis-periods";
import { intelligenceFiltersSchema, type AudienceDimension, type IntelligenceEnvelope, type IntelligenceFilters, type IntelligenceState } from "../packages/contracts/intelligence";
import type { Env } from "./env";
import { first, stmt } from "./db";
import { remote } from "./integration";
import { sha256 } from "./hash";
import { cachedEditorialInsights } from "./intelligence-editorial";
import { materializeEditorialRecommendations } from "./intelligence-recommendations";
import { blockIntelligenceJob, claimIntelligenceJob, enqueueIntelligenceJob, intelligenceQuotaAvailable, loadIntelligenceSnapshot, publishIntelligenceSnapshot, reserveIntelligenceQuota } from "./intelligence-store";
import { audienceQueries, ga4CompatibilityState, runIntelligenceGa4, runIntelligenceGsc, type AudienceQuery, type DateRange } from "./intelligence-sources";
import { canonicalPage } from "./intelligence-normalize";
import { safeSearchQuery } from "./search-console";
import { deriveEditorialRuleInsights, deriveIntelligenceInsights, measuresForRuleWindow, rankEditorialRecommendations, type AdvancedRuleInput, type ComparedMeasure, type RuleEvidenceContext, type RulePeriod, type RuleSnapshotEvidence } from "./intelligence-rules";

const HOUR = 3600000;
type Source = "ga4" | "gsc" | "studio";
type Query = "ga_overview" | "ga_pages" | "ga_article_daily" | "ga_events" | "ga_event_daily" | "gsc_total" | "gsc_pages" | "gsc_queries" | "gsc_query_page" | "gsc_query_daily" | "gsc_query_page_stratified" | "studio_context" | AudienceQuery;
const sourceZones: Record<Source, string> = { ga4: "America/Rio_Branco", gsc: "America/Los_Angeles", studio: "America/Fortaleza" };
function periodRange(filters: IntelligenceFilters, source: Source, now = Date.now()): DateRange {
  if (filters.start && filters.end) return { start: filters.start, end: filters.end };
  const today = localDay(now, sourceZones[source]);
  const end = source === "gsc" ? shiftDay(today, -3) : shiftDay(today, -1);
  return { start: shiftDay(end, 1 - filters.days), end };
}
const previousRange = (range: DateRange): DateRange => {
  const days = Math.round((Date.parse(range.end) - Date.parse(range.start)) / 86400000) + 1;
  return { start: shiftDay(range.start, -days), end: shiftDay(range.start, -1) };
}
function periods(range: DateRange, source: Source) { return { ...range, timeZone: sourceZones[source] }; }
function snapshotKey(source: Source, query: Query, filterHash: string) { return `intel:v1:${source}:${query}:${filterHash}`; }
function envelope<T>(args: { state: IntelligenceState; source: Source; hash: string; range: DateRange; data: T | null; fetchedAt?: number; snapshotId?: string | null; errorCode?: string | null; now?: number; coverage?: Partial<{ complete: boolean; truncated: boolean; rowCount: number | null; returnedRows: number; limitations: string[] }> }): IntelligenceEnvelope<T> {
  const now = args.now ?? Date.now();
  return {
    version: "intelligence-1.0", state: args.state, filterHash: args.hash,
    requested: periods(args.range, args.source), effective: args.state === "available" || args.state === "confirmed_zero" ? periods(args.range, args.source) : null,
    previous: periods(previousRange(args.range), args.source),
    fetchedAt: args.fetchedAt ? new Date(args.fetchedAt).toISOString() : null,
    expiresAt: args.fetchedAt ? new Date(args.fetchedAt + (args.source === "ga4" ? 12 : 24) * HOUR).toISOString() : null,
    stale: !args.fetchedAt || now - args.fetchedAt >= (args.source === "ga4" ? 12 : 24) * HOUR,
    source: args.source, snapshotId: args.snapshotId ?? null,
    coverage: { complete: args.coverage?.complete ?? (args.state === "available" || args.state === "confirmed_zero"), truncated: args.coverage?.truncated ?? false, privacy: args.state === "privacy", sampled: false, rowCount: args.coverage?.rowCount ?? null, returnedRows: args.coverage?.returnedRows ?? 0, sourceTimeZone: sourceZones[args.source], limitations: [args.source === "gsc" ? "Relatório agrupado por página; a cobertura de consultas é parcial." : "Propriedade GA4 exclusiva do host após filtro hostName exato.", ...(args.coverage?.limitations ?? [])].slice(0, 20) },
    data: args.data, errorCode: args.errorCode ?? null, retryAt: args.state === "quota_blocked" ? new Date(now + HOUR).toISOString() : null,
  };
}
async function filterHash(source: Source, query: Query, filters: IntelligenceFilters, range: DateRange, page?: string | null) {
  return sha256(JSON.stringify({ source, query, property: source === "ga4" ? "560757639" : source === "gsc" ? "sc-domain:marioserafim.com.br" : "studio-context", ...range, filters: { scope: filters.scope }, page: page ?? null, canonicalVersion: "canonical-1", queryVersion: "1" }));
}
async function sourceEnvelope(env: Env, source: Source, query: Query, filters: IntelligenceFilters, now = Date.now()) {
  const range = periodRange(filters, source, now), hash = await filterHash(source, query, filters, range), key = snapshotKey(source, query, hash);
  const cached = await loadIntelligenceSnapshot(env, key);
  if (cached) return { ...cached.body, stale: cached.nextAt <= now, fetchedAt: new Date(cached.fetchedAt).toISOString() };
  const state: IntelligenceState = filters.scope === "all" ? "pending" : "conditioned";
  return envelope({ state, source, hash, range, data: null, snapshotId: null, errorCode: filters.scope === "all" ? null : "scope_catalogue_required", now });
}
export async function readIntelligenceSource(env: Env, source: Source, query: Query, raw: unknown = {}, now = Date.now()) {
  return sourceEnvelope(env, source, query, intelligenceFiltersSchema.parse(raw), now);
}

const audienceLabels: Record<AudienceDimension, string[]> = {
  acquisition: ["sessionSourceMedium", "sessionDefaultChannelGroup"],
  country: ["country", "countryId"], city: ["city", "countryId"],
  device: ["deviceCategory"], landing: ["landingPage"], language: ["languageCode"], returning: [],
};

export async function intelligenceAudience(env: Env, dimension: AudienceDimension, filters: IntelligenceFilters, now = Date.now()) {
  const scopedLanding = dimension === "landing" && (filters.scope === "blog" || filters.scope === "portfolio");
  const snapshot = await sourceEnvelope(env, "ga4", audienceQueries[dimension], scopedLanding ? { ...filters, scope: "all" } : filters, now);
  const data = snapshot.data as { dimensionHeaders?: Array<{name: string}>; metricHeaders?: Array<{name: string}>;
    rows?: Array<{dimensionValues: Array<{value: string}>; metricValues: Array<{value: string}>}> } | null;
  const names = audienceLabels[dimension];
  const labels = names.map((name) => data?.dimensionHeaders?.findIndex((header) => header.name === name) ?? -1);
  const metrics = data?.metricHeaders?.map(({ name }) => name) ?? [];
  const sourceRows = snapshot.state === "available" || snapshot.state === "insufficient" ? data?.rows ?? [] : [];
  let outsideScope = 0;
  const items = sourceRows.flatMap((row) => {
    const metric = (name: string) => {
      const value = row.metricValues[metrics.indexOf(name)]?.value;
      return value && Number.isFinite(Number(value)) ? Number(value) : null;
    };
    const activeUsers = metric("activeUsers");
    if (dimension === "city" && (activeUsers === null || activeUsers < 5)) return [];
    const parts = labels.map((index) => row.dimensionValues?.[index]?.value ?? "");
    if (dimension === "landing") {
      const path = parts[0];
      if (!path?.startsWith("/") || path.includes("?") || path.includes("#")) return [];
      const page = canonicalPage(path);
      if (page.path !== path || page.state !== "included") return [];
      if (scopedLanding && page.scope !== filters.scope) {
        outsideScope++;
        return [];
      }
    } else if (parts.some((value) => !safeSearchQuery(value) || /[?=#]/.test(value))) return [];
    return [{
      label: dimension === "returning" ? "Usuários recorrentes" : parts.join(" · "), activeUsers,
      sessions: metric("sessions"), engagementRate: metric("engagementRate"), totalUsers: metric("totalUsers"),
    }];
  });
  items.sort((a, b) => (b.sessions ?? b.activeUsers ?? b.totalUsers ?? 0) - (a.sessions ?? a.activeUsers ?? a.totalUsers ?? 0) ||
    a.label.localeCompare(b.label));
  const omitted = sourceRows.length - items.length - outsideScope;
  const state = omitted && !items.length ? (dimension === "city" ? "privacy" : "insufficient")
    : scopedLanding && !items.length && snapshot.state === "available" && snapshot.coverage.complete ? "confirmed_zero" : snapshot.state;
  return {
    dimension, version: snapshot.version, items: items.slice(0, 20), effective: snapshot.effective ?? (items.length ? snapshot.requested : null),
    state,
    stale: snapshot.stale,
    coverage: { complete: snapshot.coverage.complete && !omitted && items.length <= 20, omitted },
  };
}

function gscRows(env: IntelligenceEnvelope) { return Array.isArray((env.data as any)?.rows) ? (env.data as any).rows : []; }
function gscCell(row: any, index: number) { const value = row?.keys?.[index]; return typeof value === "string" ? value : null; }
function combinedSourceState(states: IntelligenceState[]): IntelligenceState {
  const priority: IntelligenceState[] = ["error", "privacy", "quota_blocked", "unavailable", "delayed", "insufficient", "conditioned", "pending"];
  return priority.find((state) => states.includes(state)) ?? "available";
}
export async function intelligenceSearch(env: Env, raw: unknown = {}, now = Date.now()) {
  const filters = intelligenceFiltersSchema.parse(raw);
  const [pages, queries, pairs] = await Promise.all([
    sourceEnvelope(env, "gsc", "gsc_pages", filters, now),
    sourceEnvelope(env, "gsc", "gsc_queries", filters, now),
    sourceEnvelope(env, "gsc", "gsc_query_page", filters, now),
  ]);
  const items = gscRows(pairs).map((row: any) => ({
    query: gscCell(row, 0), page: gscCell(row, 1), clicks: Number(row.clicks), impressions: Number(row.impressions),
    ctr: Number(row.impressions) > 0 ? Number(row.clicks) / Number(row.impressions) : null,
    position: Number(row.impressions) > 0 ? Number(row.position) : null,
  })).filter((item: any) => item.query !== null && item.page !== null);
  const snapshots = [pages, queries, pairs];
  const state: IntelligenceState = snapshots.every((item) => item.state === "available" || item.state === "confirmed_zero")
    ? items.length ? "available" : "confirmed_zero"
    : combinedSourceState(snapshots.map((item) => item.state));
  return {
    version: "intelligence-1.0", state, aggregation: "byPage", items,
    pages: gscRows(pages).map((row: any) => ({ page: gscCell(row, 0), clicks: Number(row.clicks), impressions: Number(row.impressions), ctr: Number(row.impressions) > 0 ? Number(row.clicks) / Number(row.impressions) : null, position: Number(row.impressions) > 0 ? Number(row.position) : null })),
    queries: gscRows(queries).map((row: any) => ({ query: gscCell(row, 0), clicks: Number(row.clicks), impressions: Number(row.impressions), ctr: Number(row.impressions) > 0 ? Number(row.clicks) / Number(row.impressions) : null, position: Number(row.impressions) > 0 ? Number(row.position) : null })),
    coverage: { complete: snapshots.every((item) => item.coverage.complete), effectivePeriods: snapshots.map((item) => item.effective), source: "gsc" },
    sourceSnapshots: snapshots.map((item) => ({ snapshotId: item.snapshotId, state: item.state, effective: item.effective, fetchedAt: item.fetchedAt, coverage: item.coverage })),
    limitations: ["Agrupamento byPage; consultas são parciais e não demonstram ausência de demanda.", "O limite de 250 linhas pode truncar pares query-página."],
  };
}

function gaRows(env: IntelligenceEnvelope) {
  const data: any = env.data;
  if (!Array.isArray(data?.rows) || !Array.isArray(data?.dimensionHeaders) || !Array.isArray(data?.metricHeaders)) return [];
  const eventIndex = data.dimensionHeaders.findIndex((item: any) => item.name === "eventName");
  const dateIndex = data.dimensionHeaders.findIndex((item: any) => item.name === "date");
  const valueIndex = data.metricHeaders.findIndex((item: any) => item.name === "eventCount");
  return eventIndex < 0 || valueIndex < 0 ? [] : data.rows.map((row: any) => ({
    name: row.dimensionValues?.[eventIndex]?.value, day: dateIndex < 0 ? null : row.dimensionValues?.[dateIndex]?.value,
    value: Number(row.metricValues?.[valueIndex]?.value),
  })).filter((row: any) => typeof row.name === "string" && Number.isFinite(row.value) && row.value >= 0);
}
export async function intelligenceConversions(env: Env, raw: unknown = {}, now = Date.now()) {
  const filters = intelligenceFiltersSchema.parse(raw);
  const receiptEnd = new Date(now).toISOString();
  const receiptStart = new Date(now - 6 * 86400000).toISOString();
  const [totals, daily, receipts] = await Promise.all([
    sourceEnvelope(env, "ga4", "ga_events", filters, now), sourceEnvelope(env, "ga4", "ga_event_daily", filters, now),
    env.DB.prepare(`SELECT COUNT(*) AS count FROM (
      SELECT o.id FROM opportunities AS o JOIN opportunity_receipts AS r ON r.id=o.id
      WHERE o.source='portfolio' AND o.received_at BETWEEN ? AND ? AND r.expires_at>?
      LIMIT 501
    )`).bind(receiptStart, receiptEnd, receiptEnd).first<number>("count"),
  ]);
  const totalRows = gaRows(totals), dailyRows = gaRows(daily);
  const names = ["service_view", "contact_click", "whatsapp_click", "form_start", "generate_lead", "blog_to_service"];
  const events = names.map((name) => {
    const total = totalRows.find((row: any) => row.name === name)?.value ?? (totals.state === "available" || totals.state === "confirmed_zero" ? 0 : null);
    const byDay = dailyRows.filter((row: any) => row.name === name && row.day && row.value > 0);
    const observedDays = new Set(byDay.map((row: any) => row.day)).size;
    const known = [totals, daily].every((item) => item.state === "available" || item.state === "confirmed_zero");
    const mismatch = total !== null && total > 0 && observedDays === 0;
    const state = !known ? combinedSourceState([totals.state, daily.state]) : mismatch ? "insufficient" : total === 0 ? "confirmed_zero" : "available";
    return { name, value: total, observedDays, state, reason: name === "generate_lead" ? total !== null && total > 0 ? "event_observed_in_ga4_receipt_unverified" : "no_event_observed_in_ga4" : mismatch ? "daily_total_mismatch" : observedDays < 2 || (total ?? 0) < 5 ? "minimum_days_and_events_not_met" : "observed_event_not_unique_people" };
  });
  const stable = [totals, daily].every((item) => item.state === "available" || item.state === "confirmed_zero");
  const confirmedContacts = {
    value: receipts !== null && receipts <= 500 ? receipts : null,
    start: receiptStart, end: receiptEnd,
  };
  return { state: stable ? events.some((item) => item.value !== null && item.value > 0) ? "available" : "confirmed_zero" : combinedSourceState([totals.state, daily.state]), events, confirmedContacts, coverage: { totals: totals.coverage, daily: daily.coverage }, sourceSnapshots: [totals, daily].map((item) => ({ snapshotId: item.snapshotId, state: item.state, effective: item.effective, fetchedAt: item.fetchedAt, coverage: item.coverage })) };
}
export async function intelligenceOverview(env: Env, raw: unknown = {}, now = Date.now()) {
  const filters = intelligenceFiltersSchema.parse(raw);
  const [ga4, gsc, studio, jobs] = await Promise.all([
    sourceEnvelope(env, "ga4", "ga_overview", filters, now),
    sourceEnvelope(env, "gsc", "gsc_total", filters, now),
    sourceEnvelope(env, "studio", "studio_context", filters, now),
    env.DB.prepare("SELECT COUNT(*) AS count FROM intelligence_jobs WHERE state='pending'").first<{ count: number }>(),
  ]);
  const [gaEvents, gaEventDaily] = await Promise.all([
    sourceEnvelope(env, "ga4", "ga_events", filters, now),
    sourceEnvelope(env, "ga4", "ga_event_daily", filters, now),
  ]);
  const leadEvent = gaRows(gaEvents).find((row: any) => row.name === "generate_lead");
  const leadEventKnown = gaEvents.state === "available" || gaEvents.state === "confirmed_zero";
  const metrics = [
    { id: "active_users", source: "ga4", unit: "users", value: field(ga4, "activeUsers"), state: ga4.state },
    { id: "sessions", source: "ga4", unit: "sessions", value: field(ga4, "sessions"), state: ga4.state },
    { id: "views", source: "ga4", unit: "views", value: field(ga4, "screenPageViews"), state: ga4.state },
    { id: "engagement_rate", source: "ga4", unit: "ratio", value: field(ga4, "engagementRate"), state: ga4.state },
    { id: "search_clicks", source: "gsc", unit: "clicks", value: gscMetric(gsc, "clicks"), state: gsc.state },
    { id: "generate_lead", source: "ga4", unit: "events", value: leadEvent?.value ?? (leadEventKnown ? 0 : null), state: leadEventKnown ? leadEvent?.value ? "available" as const : "confirmed_zero" as const : gaEvents.state },
  ];
  const gaPreviousRange = ga4.previous ? { start: ga4.previous.start, end: ga4.previous.end } : previousRange({ start: ga4.requested.start, end: ga4.requested.end });
  const gscPreviousRange = gsc.previous ? { start: gsc.previous.start, end: gsc.previous.end } : previousRange({ start: gsc.requested.start, end: gsc.requested.end });
  const [gaPreviousHash, gscPreviousHash] = await Promise.all([
    filterHash("ga4", "ga_overview", filters, gaPreviousRange),
    filterHash("gsc", "gsc_total", filters, gscPreviousRange),
  ]);
  const [gaPrevious, gscPrevious] = await Promise.all([
    loadIntelligenceSnapshot<any>(env, snapshotKey("ga4", "ga_overview", gaPreviousHash)),
    loadIntelligenceSnapshot<any>(env, snapshotKey("gsc", "gsc_total", gscPreviousHash)),
  ]);
  const gaOlderRange = previousRange(gaPreviousRange), gscOlderRange = previousRange(gscPreviousRange);
  const gaOldestRange = previousRange(gaOlderRange), gscOldestRange = previousRange(gscOlderRange);
  let gaOlder: any = null, gaOldest: any = null, gscOlder: any = null, gscOldest: any = null;
  if (filters.days === 7 && !filters.start) {
    const [gaOlderHash, gaOldestHash, gscOlderHash, gscOldestHash] = await Promise.all([
      filterHash("ga4", "ga_overview", filters, gaOlderRange), filterHash("ga4", "ga_overview", filters, gaOldestRange),
      filterHash("gsc", "gsc_total", filters, gscOlderRange), filterHash("gsc", "gsc_total", filters, gscOldestRange),
    ]);
    [gaOlder, gaOldest, gscOlder, gscOldest] = await Promise.all([
      loadIntelligenceSnapshot<any>(env, snapshotKey("ga4", "ga_overview", gaOlderHash)), loadIntelligenceSnapshot<any>(env, snapshotKey("ga4", "ga_overview", gaOldestHash)),
      loadIntelligenceSnapshot<any>(env, snapshotKey("gsc", "gsc_total", gscOlderHash)), loadIntelligenceSnapshot<any>(env, snapshotKey("gsc", "gsc_total", gscOldestHash)),
    ]);
  }
  const measures: ComparedMeasure[] = [];
  if ((ga4.state === "available" || ga4.state === "confirmed_zero") && (gaPrevious?.body.state === "available" || gaPrevious?.body.state === "confirmed_zero")) {
    const currentSessions = field(ga4, "sessions"), previousSessions = field(gaPrevious.body, "sessions");
    const secondCurrent = gaOlder && (gaOlder.body.state === "available" || gaOlder.body.state === "confirmed_zero") ? field(gaOlder.body, "sessions") : null;
    const secondPrevious = gaOldest && (gaOldest.body.state === "available" || gaOldest.body.state === "confirmed_zero") ? field(gaOldest.body, "sessions") : null;
    if (currentSessions !== null && previousSessions !== null) measures.push({ metric: "sessions", current: currentSessions, previous: previousSessions, evidenceId: ga4.snapshotId ?? "ga4:current", source: "ga4", secondComparison: secondCurrent !== null && secondPrevious !== null ? { current: secondCurrent, previous: secondPrevious, evidenceId: gaOlder.body.snapshotId ?? "ga4:older", currentPeriod: { ...gaOlderRange, timeZone: sourceZones.ga4 }, previousPeriod: { ...gaOldestRange, timeZone: sourceZones.ga4 } } : undefined });
  }
  if ((gsc.state === "available" || gsc.state === "confirmed_zero") && (gscPrevious?.body.state === "available" || gscPrevious?.body.state === "confirmed_zero")) {
    const currentImpressions = gscMetric(gsc, "impressions"), previousImpressions = gscMetric(gscPrevious.body, "impressions");
    const secondCurrent = gscOlder && (gscOlder.body.state === "available" || gscOlder.body.state === "confirmed_zero") ? gscMetric(gscOlder.body, "impressions") : null;
    const secondPrevious = gscOldest && (gscOldest.body.state === "available" || gscOldest.body.state === "confirmed_zero") ? gscMetric(gscOldest.body, "impressions") : null;
    if (currentImpressions !== null && previousImpressions !== null) measures.push({ metric: "impressions", current: currentImpressions, previous: previousImpressions, evidenceId: gsc.snapshotId ?? "gsc:current", source: "gsc", secondComparison: secondCurrent !== null && secondPrevious !== null ? { current: secondCurrent, previous: secondPrevious, evidenceId: gscOlder.body.snapshotId ?? "gsc:older", currentPeriod: { ...gscOlderRange, timeZone: sourceZones.gsc }, previousPeriod: { ...gscOldestRange, timeZone: sourceZones.gsc } } : undefined });
  }
  if ((gaEvents.state === "available" || gaEvents.state === "confirmed_zero") && (gaEventDaily.state === "available" || gaEventDaily.state === "confirmed_zero")) {
    const dailyRows = gaRows(gaEventDaily);
    for (const event of gaRows(gaEvents)) {
      const observedDays = new Set(dailyRows.filter((row: any) => row.name === event.name && row.value > 0).map((row: any) => row.day).filter(Boolean)).size;
      measures.push({ metric: "eventCount", current: event.value, previous: null, currentDays: observedDays, evidenceId: gaEvents.snapshotId ?? "ga4:events", rowKeys: [String(event.name)], source: "ga4", label: String(event.name) });
    }
  }
  const sourcePeriods = {
    ga4: { current: { start: ga4.requested.start, end: ga4.requested.end }, previous: gaPreviousRange },
    gsc: { current: { start: gsc.requested.start, end: gsc.requested.end }, previous: gscPreviousRange },
  };
  const advanced = await cachedEditorialInsights(env, filters, ga4.requested, gsc.requested, now);
  const overviewSnapshots = [ga4, gsc, gaEvents, gaEventDaily, gaPrevious?.body, gscPrevious?.body, gaOlder?.body, gaOldest?.body, gscOlder?.body, gscOldest?.body]
    .filter((item: any): item is IntelligenceEnvelope => !!item?.snapshotId).map((item) => ({ id: item.snapshotId!, source: item.source, state: item.state,
      complete: item.coverage.complete, truncated: item.coverage.truncated, privacy: item.coverage.privacy, sampled: item.coverage.sampled,
      rowCount: item.coverage.rowCount, returnedRows: item.coverage.returnedRows, timeZone: item.coverage.sourceTimeZone,
      limitations: item.coverage.limitations, stale: item.stale } as RuleSnapshotEvidence));
  const evidenceContext: RuleEvidenceContext = advanced.evidenceContext ?? { snapshots: overviewSnapshots, filters: { days: filters.days, scope: filters.scope, hostName: "marioserafim.com.br", gscProperty: "sc-domain:marioserafim.com.br" }, strategyVersion: null };
  const derived = deriveIntelligenceInsights({ measures: measuresForRuleWindow(measures, filters), currentPeriod: sourcePeriods.ga4.current, previousPeriod: sourcePeriods.ga4.previous, sourcePeriods, evidenceContext });
  const eligibleInsights = rankEditorialRecommendations([...derived, ...advanced.insights]);
  const comparison = (source: "ga4" | "gsc", metric: string, current: number | null, previous: number | null, currentPeriod: any, previousPeriod: any) => ({
    source, metric, current, previous, absoluteChange: current === null || previous === null ? null : current - previous,
    relativeChange: current === null || previous === null || previous === 0 ? null : (current - previous) / previous,
    state: current === null || previous === null ? "pending" : "available", currentPeriod, previousPeriod,
    limitation: previous === 0 ? "Base anterior zero; variação percentual não calculada." : "Períodos separados por fonte e fuso horário.",
  });
  const comparisons = [
    comparison("ga4", "sessions", field(ga4, "sessions"), gaPrevious && (gaPrevious.body.state === "available" || gaPrevious.body.state === "confirmed_zero") ? field(gaPrevious.body, "sessions") : null, ga4.requested, sourcePeriods.ga4.previous),
    comparison("gsc", "impressions", gscMetric(gsc, "impressions"), gscPrevious && (gscPrevious.body.state === "available" || gscPrevious.body.state === "confirmed_zero") ? gscMetric(gscPrevious.body, "impressions") : null, gsc.requested, sourcePeriods.gsc.previous),
  ];
  return { version: "intelligence-1.0", filters, generatedAt: new Date(now).toISOString(), sources: { ga4, gsc, studio }, metrics, newUsers: field(ga4, "newUsers"), comparisons, insights: eligibleInsights, jobs: { pending: jobs?.count ?? 0 }, realtime: { state: "conditioned", reason: "stream_not_verified" } };
}
function field(env: IntelligenceEnvelope, name: string): number | null {
  if (env.state === "confirmed_zero") return 0;
  const data: any = env.data; const row = data?.rows?.[0];
  if (!row) return null;
  const i = data.metricHeaders?.findIndex((v: any) => v.name === name) ?? -1;
  const value = Number(row.metricValues?.[i]?.value);
  return i >= 0 && Number.isFinite(value) ? value : null;
}
function gscMetric(env: IntelligenceEnvelope, name: string) {
  if (env.state === "confirmed_zero") return 0;
  const row: any = (env.data as any)?.rows?.[0];
  const value = Number(row?.[name]); return Number.isFinite(value) ? value : null;
}

export async function refreshIntelligence(env: Env, raw: unknown, section: "overview" | "content" | "search" | "conversions" | "article" | "audience" = "overview", now = Date.now(), audience?: AudienceDimension) {
  const request = intelligenceFiltersSchema.parse(raw);
  const scopedLanding = section === "audience" && audience === "landing" && (request.scope === "blog" || request.scope === "portfolio");
  const filters = scopedLanding ? { ...request, scope: "all" as const } : request;
  if (filters.scope !== "all") return { state: "conditioned", reason: "scope_catalogue_required", jobs: [] };
  const selected: Array<readonly [Source, Query]> = section === "overview"
    ? [["studio", "studio_context"], ["ga4", "ga_overview"], ["gsc", "gsc_total"]]
    : section === "content"
      ? [["studio", "studio_context"], ["ga4", "ga_pages"], ...(filters.days === 28 && !filters.start ? [["ga4", "ga_article_daily"] as const] : [])]
      : section === "search"
        ? [["gsc", "gsc_pages"], ["gsc", "gsc_queries"], ["gsc", "gsc_query_page"], ...(filters.days === 28 && !filters.start ? [["gsc", "gsc_query_daily"] as const, ["gsc", "gsc_query_page_stratified"] as const] : [])]
        : section === "conversions"
          ? [["ga4", "ga_events"], ["ga4", "ga_event_daily"]]
          : section === "audience" && audience ? [["ga4", audienceQueries[audience]]] : [];
  if (section === "article") return { state: "conditioned", reason: "article_id_required", jobs: [] };
  const plan: Array<{ source: Source; query: Query; range: DateRange }> = [];
  for (const [source, query] of selected) {
    const currentRange = periodRange(filters, source, now);
    let ranges = [currentRange];
    if (section === "overview" && source !== "studio") {
      ranges = filters.days === 7 && !filters.start
        ? [currentRange, previousRange(currentRange), previousRange(previousRange(currentRange)), previousRange(previousRange(previousRange(currentRange)))]
        : [currentRange, previousRange(currentRange)];
    } else if (section === "content" && source === "ga4" && !filters.start && filters.days === 28 && query === "ga_pages") {
      const secondPrevious = previousRange(previousRange(currentRange));
      ranges = [currentRange, previousRange(currentRange), secondPrevious, previousRange(secondPrevious)];
    } else if (section === "content" && source === "ga4" && !filters.start && filters.days === 28 && query === "ga_article_daily") {
      ranges = [currentRange, previousRange(currentRange)];
    } else if (section === "search" && source === "gsc" && !filters.start && filters.days === 28 && query === "gsc_pages") {
      const secondPrevious = previousRange(previousRange(currentRange));
      ranges = [currentRange, previousRange(currentRange), secondPrevious, previousRange(secondPrevious)];
    } else if (section === "search" && source === "gsc" && !filters.start && filters.days === 28 && (query === "gsc_query_page" || query === "gsc_query_page_stratified")) {
      ranges = [currentRange, previousRange(currentRange)];
    }
    for (const range of ranges) plan.push({ source, query, range });
  }
  const jobs = [];
  const todo: Array<{ source: Source; query: Query; range: DateRange; hash: string }> = [];
  for (const { source, query, range } of plan) {
    const hash = await filterHash(source, query, filters, range);
    const key = snapshotKey(source, query, hash);
    const cached = await loadIntelligenceSnapshot(env, key);
    if (cached && cached.nextAt > now) { jobs.push({ source, state: "cached", snapshotId: key }); continue; }
    todo.push({ source, query, range, hash });
  }
  const needs = new Map<string, number>();
  const compatibility = new Map<Query, boolean | null>();
  const compatibilityChecked = new Set<Query>();
  const blockedSources = new Map<Source, string>();
  const candidates: typeof todo = [];
  for (const item of todo) {
    const resource = item.source === "ga4" ? "ga4_core" : item.source === "gsc" ? "gsc" : "studio_catalogue";
    if (item.source === "ga4") {
      let known = compatibility.get(item.query);
      if (known === undefined) { known = await ga4CompatibilityState(env, item.query, now); compatibility.set(item.query, known); }
      if (known === false) { blockedSources.set(item.source, "ga4_incompatible"); continue; }
      needs.set(resource, (needs.get(resource) ?? 0) + 500 + (known === null && !compatibilityChecked.has(item.query) ? 500 : 0));
      compatibilityChecked.add(item.query);
    } else needs.set(resource, (needs.get(resource) ?? 0) + 1);
    candidates.push(item);
  }
  const readyResources = new Set<string>();
  for (const [resource, units] of needs) {
    if (await intelligenceQuotaAvailable(env, resource as "ga4_core" | "gsc" | "studio_catalogue", units, now)) readyResources.add(resource);
    else blockedSources.set(resource === "ga4_core" ? "ga4" : resource === "gsc" ? "gsc" : "studio", "budget_unattested");
  }
  const runnable = candidates.filter((item) => readyResources.has(item.source === "ga4" ? "ga4_core" : item.source === "gsc" ? "gsc" : "studio_catalogue"));
  for (const { source, query, range, hash } of runnable)
    jobs.push({ source, ...(await enqueueIntelligenceJob(env, source, query, hash, { filters, range, query, cursor: null }, now)) });
  if (!todo.length) return { state: "cached", reason: "snapshots_fresh", jobs };
  const blocked = [...blockedSources].map(([source, reason]) => ({ source, reason }));
  if (!runnable.length) {
    const incompatibleOnly = blocked.length > 0 && blocked.every((item) => item.reason === "ga4_incompatible");
    return { state: incompatibleOnly ? "conditioned" : "quota_blocked", reason: incompatibleOnly ? "ga4_incompatible" : "budget_unattested", jobs, blockedSources: blocked };
  }
  return { state: blocked.length ? "partial" : "pending", jobs, blockedSources: blocked };
}

/** Runs at most one bounded queued report, only after a D1 quota attestation exists. */
export async function scheduleIntelligence(env: Env, now = Date.now()) {
  const lease = await claimIntelligenceJob(env, now);
  if (!lease) {
    const slot = new Date(now);
    // 07:43 Fortaleza, in the existing shared slot after Search Console.
    if (slot.getUTCHours() !== 10 || slot.getUTCMinutes() !== 43 ||
      slot.getUTCDay() === 0 || slot.getUTCDay() === 6) return { processed: false };
    const filters = { days: 28, scope: "all" } as const;
    const at = Math.max(Date.now(), now);
    const state = await materializeEditorialRecommendations(
      env, periodRange(filters, "ga4", at), periodRange(filters, "gsc", at), at,
    );
    return { processed: state !== "quota_blocked", state };
  }
  let payload: { filters: IntelligenceFilters; range: DateRange; query: Query };
  try { payload = JSON.parse(lease.payload_json); } catch { await blockIntelligenceJob(env, lease, "invalid_payload", now); return { processed: true, state: "blocked" }; }
  const source = lease.source as Source;
  if ((source !== "ga4" && source !== "gsc" && source !== "studio") || payload.query !== lease.query_id) {
    await blockIntelligenceJob(env, lease, "invalid_source", now); return { processed: true, state: "blocked" };
  }
  let result: { state: IntelligenceState; data: unknown | null; errorCode: string | null; coverage?: Partial<{ complete: boolean; truncated: boolean; rowCount: number | null; returnedRows: number; limitations: string[] }> };
  if (source === "studio") {
    const reserved = await reserveIntelligenceQuota(env, "studio_catalogue", 1, now);
    if (!reserved) result = { state: "quota_blocked", data: null, errorCode: "budget_unattested" };
    else {
      try {
        const cursor = typeof (payload as any).cursor === "string" ? (payload as any).cursor : null;
        const projection = await remote(env, "studio", `/integration/v1/intelligence-context${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
        if (projection?.version !== "studio-intelligence-1.0" || typeof projection.contentHash !== "string" || !Array.isArray(projection.articles) || projection.articles.length > 50 || (projection.nextCursor !== null && (typeof projection.nextCursor !== "string" || projection.nextCursor.length > 256))) throw new Error("studio_schema_mismatch");
        result = { state: projection.coverage?.complete ? "available" : "insufficient", data: projection, errorCode: null };
        if (projection.nextCursor && await intelligenceQuotaAvailable(env, "studio_catalogue", 1, now)) {
          const nextHash = await sha256(projection.nextCursor);
          await enqueueIntelligenceJob(env, "studio", "studio_context", nextHash, { filters: payload.filters, range: payload.range, query: "studio_context", cursor: projection.nextCursor }, now + 1);
        }
      } catch (error) { result = { state: "unavailable", data: null, errorCode: error instanceof Error && /^[a-z_]{1,80}$/.test(error.message) ? error.message : "studio_unavailable" }; }
    }
  } else {
    // Data API checks remain readonly and every report has its own D1 reservation.
    result = source === "ga4" ? await runIntelligenceGa4(env, payload.query, payload.range) : await runIntelligenceGsc(env, payload.query, payload.range);
  }
  const hash = lease.filter_hash, key = snapshotKey(source, payload.query, hash);
  const finishedAt = Math.max(now, Date.now());
  const wrapped = envelope({ state: result.state, source, hash, range: payload.range, data: result.data, fetchedAt: finishedAt, snapshotId: key, errorCode: result.errorCode, now: finishedAt, coverage: result.coverage });
  const ttl = result.state === "quota_blocked" ? 3600 : result.state === "unavailable" || result.state === "error" ? 900 : source === "ga4" ? 43200 : 86400;
  const published = await publishIntelligenceSnapshot(env, lease, key, wrapped, ttl, finishedAt);
  return { processed: true, state: result.state, published };
}

export { cachedEditorialSignal } from "./intelligence-recommendations";
