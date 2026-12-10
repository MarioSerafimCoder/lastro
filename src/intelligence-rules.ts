import type { IntelligenceInsight, IntelligenceState } from "../packages/contracts/intelligence";
type IntelligenceSource = "ga4" | "gsc" | "studio" | "derived";

export type ComparedMeasure = {
  metric: "sessions" | "impressions" | "clicks" | "eventCount" | "views";
  current: number; previous: number | null; currentDays?: number; previousDays?: number;
  evidenceId: string; rowKeys?: string[]; source: "ga4" | "gsc"; label?: string;
  receiptConfirmed?: boolean;
  secondComparison?: { current: number; previous: number; evidenceId: string; currentPeriod: RulePeriod; previousPeriod: RulePeriod; rowKeys?: string[] };
};
export type RulePeriod = { start: string; end: string; timeZone: string };
export type RuleSnapshotEvidence = {
  id: string; source: IntelligenceSource; state: IntelligenceState; complete: boolean; truncated: boolean;
  privacy: boolean; sampled: boolean; rowCount: number | null; returnedRows: number;
  timeZone: string | null; limitations: string[]; stale?: boolean; relatedIds?: string[];
};
export type RuleEvidenceContext = {
  snapshots: RuleSnapshotEvidence[]; filters: Record<string, string | number | boolean | null>;
  strategyVersion: string | null;
};
export type RuleArticle = {
  id: string; pageKey: string | null; canonicalUrl: string | null; canonicalVerified: boolean;
  locale: string; status: "published" | "draft" | "reserved"; publishedAt: string | null;
  updatedAt: string | null; updatedAtVerified: boolean; cluster: string | null; topicId: string | null;
  intentGroupIds: string[]; classificationRevision?: number; subtopicIds?: string[]; briefId?: string | null; purpose?: string | null;
  migrationOrRedirect?: boolean;
};
export type RuleKeyword = {
  id: string; phrase: string; aliases: string[]; priority: string; eligiblePriority: boolean;
  intentGroupId: string | null; servicePageKey: string | null; servicePagePublished: boolean;
  targetPageKey?: string | null; strategyDistinguishesPurpose?: boolean | null;
};
export type RuleCanonicalPage = {
  pageKey: string; locale: string; status: "published" | "draft" | "reserved";
  kind: "article" | "service" | "project" | "portfolio"; canonicalVerified: boolean;
  intentGroupIds: string[]; purpose: string | null; aliasesVerified: boolean; migrationOrRedirect: boolean;
};
export type RuleDailyPage = { pageKey: string; date: string; views: number; activeUsers: number };
export type RuleQueryWeek = { query: string; pageKey: string; date: string; impressions: number; rowKey: string };
export type RuleQueryTotal = { query: string; pageKey: string; impressions: number; rowKey: string };
export type RuleQueryPage = {
  query: string; pageKey: string; device: string | null; country: string | null;
  intentGroupId: string | null; brand: boolean | null; clicks: number; impressions: number;
  position: number; rowKey: string; locale?: string | null; aliasConflict?: boolean;
};
export type RulePageMetrics = { pageKey: string; views: number; activeUsers: number; rowKey: string };
export type RuleUpdateComparison = {
  id: string; metric: "views" | "impressions"; current: number; baseline: number;
  currentPeriod: RulePeriod; baselinePeriod: RulePeriod; rowKeys: string[];
  pageKey: string; classificationRevision: number;
};
export type AdvancedRuleInput = {
  currentPeriod: RulePeriod; previousPeriod: RulePeriod; context: RuleEvidenceContext;
  recommendationContext?: RuleEvidenceContext;
  ga4Periods?: { current: RulePeriod; previous: RulePeriod }; gscPeriods?: { current: RulePeriod; previous: RulePeriod };
  articles: RuleArticle[]; articlesComplete: boolean; draftsAndReservationsComplete: boolean;
  strategyComplete: boolean; intentAssignmentsComplete: boolean; keywordCorpusComplete: boolean; keywords: RuleKeyword[];
  canonicalPages: RuleCanonicalPage[];
  briefs: Array<{ id: string; cluster: string | null; intentGroupId: string | null; subtopicId: string | null; angleId: string | null; angle: string | null }>;
  recentAngles: Array<{ briefId: string | null; angleId: string | null }>;
  recentAnglesComplete: boolean; articleDaily: RuleDailyPage[]; previousArticleDaily: RuleDailyPage[];
  currentQueryWeeks: RuleQueryWeek[]; previousQueryTotals: RuleQueryTotal[];
  currentQueryPages: RuleQueryPage[]; previousQueryPages: RuleQueryPage[];
  pageMetrics: RulePageMetrics[]; pageQueryTotals: Array<{ pageKey: string; query: string; intentGroupId: string | null; impressions: number; rowKey: string }>;
  updateComparisons: Map<string, RuleUpdateComparison[]>;
  classificationsStable: boolean; canonicalAliasConflicts: Set<string>;
};

const period = (start: string, end: string, timeZone: string) => ({ start, end, timeZone });
const pct = (current: number, previous: number) => previous > 0 ? (current - previous) / previous : null;
const validCount = (n: number) => Number.isFinite(n) && n >= 0;
const sourceZone = (source: "ga4" | "gsc") => source === "ga4" ? "America/Rio_Branco" : "America/Los_Angeles";
const dayMs = 86400000;
const dayNumber = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) / dayMs : NaN;
const daysIn = (range: RulePeriod) => dayNumber(range.end) - dayNumber(range.start) + 1;
const within = (day: string, range: RulePeriod) => day >= range.start && day <= range.end;
const isoDay = (value: string | null) => value ? value.slice(0, 10) : null;
const expectedSourceStates = new Set(["available", "confirmed_zero"]);
function snapshotIds(context: RuleEvidenceContext, only?: IntelligenceSource[]) {
  return context.snapshots.filter((item) => !only || only.includes(item.source)).flatMap((item) => [item.id, ...(item.relatedIds ?? [])]).slice(0, 12);
}
function coverage(context: RuleEvidenceContext, only?: IntelligenceSource[]) {
  return context.snapshots.filter((item) => !only || only.includes(item.source)).slice(0, 12).map((item) => ({
    id: item.id, source: item.source, state: item.state, complete: item.complete, truncated: item.truncated,
    privacy: item.privacy, sampled: item.sampled, rowCount: item.rowCount, returnedRows: item.returnedRows,
    timeZone: item.timeZone, limitations: item.limitations.slice(0, 10),
  }));
}
function sourcesReady(context: RuleEvidenceContext, sources: IntelligenceSource[], requireComplete = true) {
  const rows = context.snapshots.filter((item) => sources.includes(item.source));
  return sources.every((source) => rows.some((item) => item.source === source)) &&
    rows.every((item) => expectedSourceStates.has(item.state) && !item.stale && !item.privacy && !item.sampled && !item.truncated && (!requireComplete || item.complete));
}
function makeEvidence(args: {
  context: RuleEvidenceContext; periods: RulePeriod[]; rowKeys: string[]; values: Record<string, number | string | boolean | null>;
  denominators?: Record<string, number>; sources?: IntelligenceSource[];
}) {
  return {
    snapshotIds: snapshotIds(args.context, args.sources), rowKeys: [...new Set(args.rowKeys)].slice(0, 50),
    values: args.values, denominators: args.denominators ?? {}, effectivePeriods: args.periods.slice(0, 8),
    filters: args.context.filters, coverage: coverage(args.context, args.sources), strategyVersion: args.context.strategyVersion,
  };
}
function insight(args: {
  id: string; ruleId: `R0${1|2|3|4|5|6|7|8|9}`; maturity: IntelligenceInsight["maturity"];
  context: RuleEvidenceContext; periods: RulePeriod[]; rowKeys: string[]; values: Record<string, number | string | boolean | null>;
  denominators?: Record<string, number>; sources?: IntelligenceSource[]; changed: string; interpretation: string;
  action: string; limitations: string[]; articleIds?: string[]; keywordIds?: string[]; briefId?: string | null;
}): IntelligenceInsight {
  const evidence = makeEvidence(args);
  return {
    id: args.id, ruleId: args.ruleId, ruleVersion: "rules-1", maturity: args.maturity,
    evidenceIds: [...new Set([...evidence.snapshotIds, ...evidence.rowKeys])].slice(0, 50),
    periods: args.periods.slice(0, 2), changed: args.changed, interpretation: args.interpretation,
    action: args.action, limitations: args.limitations.slice(0, 10), articleIds: (args.articleIds ?? []).slice(0, 50),
    keywordIds: (args.keywordIds ?? []).slice(0, 50), briefId: args.briefId ?? null, evidence,
  };
}

export function measuresForRuleWindow(measures: ComparedMeasure[], filters: { days: number; start?: string; end?: string }) {
  if (filters.start || filters.end) return [];
  return measures.filter((measure) => measure.metric === "eventCount" ? filters.days === 28 : filters.days === 7);
}

function threshold(rule: "sessions" | "impressions", current: number, previous: number) {
  const minBase = rule === "sessions" ? 50 : 100;
  const minDelta = rule === "sessions" ? 20 : 50;
  return previous >= minBase && current - previous >= minDelta && pct(current, previous)! >= 0.25;
}
export function deriveIntelligenceInsights(input: {
  measures: ComparedMeasure[]; currentPeriod: { start: string; end: string }; previousPeriod: { start: string; end: string };
  sourcePeriods?: Partial<Record<"ga4" | "gsc", { current: { start: string; end: string }; previous: { start: string; end: string } }>>;
  evidenceContext?: RuleEvidenceContext;
}): IntelligenceInsight[] {
  const context = input.evidenceContext ?? { snapshots: [], filters: {}, strategyVersion: null };
  const out: IntelligenceInsight[] = [];
  const currentFor = (source: "ga4" | "gsc") => input.sourcePeriods?.[source]?.current ?? input.currentPeriod;
  const previousFor = (source: "ga4" | "gsc") => input.sourcePeriods?.[source]?.previous ?? input.previousPeriod;
  for (const measure of input.measures.filter((item) => (item.metric === "sessions" && item.source === "ga4") || (item.metric === "impressions" && item.source === "gsc"))) {
    const metricKind = measure.metric === "sessions" ? "sessions" : "impressions";
    if (measure.previous === null || !validCount(measure.current) || !validCount(measure.previous) || !threshold(metricKind, measure.current, measure.previous)) continue;
    const source = measure.source, current = currentFor(source), previous = previousFor(source);
    const second = measure.secondComparison;
    const repeated = !!second && validCount(second.current) && validCount(second.previous) && threshold(metricKind, second.current, second.previous);
    const zone = sourceZone(source);
    const intervals = [period(current.start, current.end, zone), period(previous.start, previous.end, zone), ...(repeated ? [period(second!.previousPeriod.start, second!.previousPeriod.end, zone)] : [])];
    out.push(insight({
      id: `R01:${source}:${measure.evidenceId}`, ruleId: "R01", maturity: repeated ? "repeated" : "initial", context,
      periods: intervals, rowKeys: [...(measure.rowKeys ?? []), ...(second?.rowKeys ?? [])],
      values: { current: measure.current, previous: measure.previous, absoluteDelta: measure.current - measure.previous, relativeDelta: pct(measure.current, measure.previous), secondCurrent: repeated ? second!.current : null, secondPrevious: repeated ? second!.previous : null },
      denominators: { previous: measure.previous, secondPrevious: repeated ? second!.previous : 0 }, sources: [source],
      changed: `${measure.current - measure.previous} ${measure.metric === "sessions" ? "sessões" : "impressões"}${repeated ? "; aumento também observado na comparação independente anterior" : ""}`,
      interpretation: source === "ga4" ? "As sessões cresceram acima do limiar definido para a janela comparada." : "A visibilidade na pesquisa cresceu acima do limiar definido para a janela comparada.",
      action: source === "ga4" ? "Revise páginas e canais do período para localizar o contexto do aumento." : "Confira as consultas e páginas que contribuíram para a variação.",
      limitations: ["A variação é descritiva e não demonstra causalidade.", ...(source === "gsc" ? ["Consultas do Search Console são parciais; ausência de uma consulta não significa ausência de demanda."] : ["Sessões são reportadas separadamente dos usuários."])],
    }));
  }
  for (const event of input.measures.filter((item) => item.metric === "eventCount" && item.source === "ga4")) {
    const leadEvent = event.label === "generate_lead";
    if (!validCount(event.current) || (leadEvent ? event.current < 1 || event.receiptConfirmed !== true : event.current < 5 || (event.currentDays ?? 0) < 2)) continue;
    out.push(insight({
      id: `R06:${event.label ?? event.evidenceId}`, ruleId: "R06", maturity: "initial", context,
      periods: [period(input.currentPeriod.start, input.currentPeriod.end, "America/Rio_Branco")], rowKeys: [...(event.rowKeys ?? []), event.label ?? event.evidenceId],
      values: { eventCount: event.current, observedDays: event.currentDays ?? null, receiptConfirmed: leadEvent && event.receiptConfirmed === true },
      denominators: {}, sources: ["ga4"], changed: `${event.current} ocorrências observadas`,
      interpretation: leadEvent ? "Um envio confirmado pelo recibo gerou o evento observado; a contagem permanece separada de pessoas." : `${event.label ?? "O evento"} ocorreu em pelo menos dois dias na janela observada.`,
      action: leadEvent ? "Confira os recibos agregados no fluxo comercial existente; não presuma qualificação ou venda." : "Revise a página e a chamada correspondente; acompanhe registros reais pelo fluxo comercial existente.",
      limitations: ["Eventos são contagens separadas: não identificam pessoas, qualificações, propostas ou vendas."],
    }));
  }
  return out.sort((a, b) => a.ruleId.localeCompare(b.ruleId) || a.id.localeCompare(b.id));
}

export function deriveEditorialRuleInsights(input: AdvancedRuleInput): IntelligenceInsight[] {
  const out: IntelligenceInsight[] = [];
  const { currentPeriod, previousPeriod, context } = input;
  const gaCurrent = input.ga4Periods?.current ?? currentPeriod;
  const gaPrevious = input.ga4Periods?.previous ?? previousPeriod;
  const gscCurrent = input.gscPeriods?.current ?? currentPeriod;
  const gscPrevious = input.gscPeriods?.previous ?? previousPeriod;
  const ga28 = daysIn(gaCurrent) === 28 && daysIn(gaPrevious) === 28;
  const gsc28 = daysIn(gscCurrent) === 28 && daysIn(gscPrevious) === 28;
  const published = input.articles.filter((article) => article.status === "published");
  const byKey = new Map(input.canonicalPages.filter(validCanonicalCatalogPage).map((page) => [page.pageKey, page]));

  // R02: four full weeks, a mature pre-window article cohort, and a stable primary topic.
  if (ga28 && input.articlesComplete && sourcesReady(context, ["ga4"])) {
    const topics = new Set(published.filter((article) => article.topicId && article.cluster && isoDay(article.publishedAt)! < gaCurrent.start).map((article) => article.topicId!));
    for (const topicId of topics) {
      const cohort = published.filter((article) => article.topicId === topicId && !!article.cluster && isoDay(article.publishedAt)! < gaCurrent.start && validCanonical(article));
      const currentMeasure = measureCohort(cohort, input.articleDaily, gaCurrent);
      if (!cohortEligible(cohort, currentMeasure)) continue;
      const samePriorCohort = cohort.every((article) => isoDay(article.publishedAt)! < gaPrevious.start);
      const previousMeasure = samePriorCohort ? measureCohort(cohort, input.previousArticleDaily, gaPrevious) : null;
      const repeated = !!previousMeasure && cohortEligible(cohort, previousMeasure);
      const weekSummary = currentMeasure.weekly.join(", ");
      out.push(insight({
        id: `R02:${topicId}:${gaCurrent.start}`, ruleId: "R02", maturity: repeated ? "repeated" : "initial", context,
        periods: [gaCurrent, ...(repeated ? [gaPrevious] : [])], rowKeys: [...currentMeasure.rowKeys, ...(previousMeasure?.rowKeys ?? [])],
        values: { articleCount: cohort.length, articleDays: currentMeasure.articleDays, views: currentMeasure.views, weeklyViews: weekSummary, previousViews: previousMeasure?.views ?? null },
        denominators: { articleDays: currentMeasure.articleDays }, sources: ["ga4", "studio"], changed: `${currentMeasure.views} visualizações em ${cohort.length} artigos do mesmo tema`,
        interpretation: `O tema primário ${topicId} acumulou pelo menos 10 visualizações em três das quatro semanas observadas.`,
        action: "Considere aprofundar o tema com um brief existente e um ângulo editorial distinto.",
        limitations: ["Interesse agregado por conteúdo; não descreve perfil, intenção de compra ou população representativa.", "Usuários por artigo não são somados."], articleIds: cohort.map((item) => item.id),
      }));
    }
  }

  // R03: exact/curated keyword match and >=50 impressions in two separate weeks.
  if (gsc28 && sourcesReady(context, ["gsc"], false) && sourcesReady(context, ["studio"])) {
    const queryNames = [...new Set(input.currentQueryWeeks.map((row) => row.query))];
    for (const query of queryNames) {
      const keyword = input.keywords.find((item) => item.servicePagePublished && matchCurated(query, item) && byKey.get(item.servicePageKey ?? "")?.kind === "service" && byKey.get(item.servicePageKey ?? "")?.status === "published");
      if (!keyword) continue;
      const rows = input.currentQueryWeeks.filter((row) => row.query === query && row.pageKey === keyword.servicePageKey && within(row.date, gscCurrent));
      const weekly = [0, 1, 2, 3].map((week) => rows.filter((row) => Math.floor((dayNumber(row.date) - dayNumber(gscCurrent.start)) / 7) === week).reduce((sum, row) => sum + row.impressions, 0));
      const current = weekly.reduce((sum, value) => sum + value, 0);
      if (weekly.filter((value) => value >= 50).length < 2 || current < 50) continue;
      const previous = input.previousQueryTotals.filter((row) => row.pageKey === keyword.servicePageKey && sameQuery(row.query, query)).reduce((sum, row) => sum + row.impressions, 0);
      const priorObserved = input.previousQueryTotals.some((row) => row.pageKey === keyword.servicePageKey && sameQuery(row.query, query));
      if (priorObserved && !(previous >= 20 && current >= 2 * previous && current - previous >= 30)) continue;
      const rowsForEvidence = rows.map((row) => row.rowKey);
      out.push(insight({
        id: `R03:${keyword.id}:${gscCurrent.start}`, ruleId: "R03", maturity: "initial", context,
        periods: [gscCurrent, gscPrevious], rowKeys: [...rowsForEvidence, ...input.previousQueryTotals.filter((row) => row.pageKey === keyword.servicePageKey && sameQuery(row.query, query)).map((row) => row.rowKey)],
        values: { query, currentImpressions: current, previousImpressions: priorObserved ? previous : null, newlyObserved: !priorObserved, week1: weekly[0], week2: weekly[1], week3: weekly[2], week4: weekly[3], relativeDelta: priorObserved ? pct(current, previous) : null },
        denominators: { previousImpressions: priorObserved ? previous : 0 }, sources: ["gsc", "studio"],
        changed: `${query}: ${current} impressões${priorObserved ? ` vs. ${previous} no período anterior` : " · newly_observed"}`,
        interpretation: priorObserved ? "A consulta atingiu o limiar de crescimento definido em duas semanas ou mais." : "A consulta apareceu nos dados retornados em duas semanas; sem base anterior observada, sua primeira ocorrência real é desconhecida.",
        action: "Revise a intenção e a página de serviço publicada antes de propor conteúdo.",
        limitations: ["O Search Console omite consultas; newly_observed não significa primeira busca real nem tendência consolidada."], keywordIds: [keyword.id],
      }));
    }
  }

  // R04: every target is compared only with peers in the exact same verified stratum.
  if (sourcesReady(context, ["gsc", "studio"])) {
    for (const target of input.currentQueryPages) {
      if (!byKey.has(target.pageKey) || target.impressions < 200 || target.intentGroupId === null || target.device === null || target.country === null || target.brand === null) continue;
      const bucket = positionBucket(target.position);
      if (!bucket) continue;
      const previous = input.previousQueryPages.find((row) => pairKey(row) === pairKey(target));
      if (!previous || positionBucket(previous.position) !== bucket || Math.abs(previous.position - target.position) > 2) continue;
      const peers = input.currentQueryPages.filter((row) => row.pageKey !== target.pageKey && row.device === target.device && row.country === target.country && row.intentGroupId === target.intentGroupId && row.brand === target.brand && positionBucket(row.position) === bucket && row.impressions >= 100 && byKey.has(row.pageKey));
      const distinctPeers = [...new Map(peers.map((row) => [pairKey(row), row])).values()];
      const peerImpressions = distinctPeers.reduce((sum, row) => sum + row.impressions, 0);
      const peerClicks = distinctPeers.reduce((sum, row) => sum + row.clicks, 0);
      const peerCtr = peerImpressions > 0 ? peerClicks / peerImpressions : null;
      const targetCtr = target.impressions > 0 ? target.clicks / target.impressions : null;
      if (distinctPeers.length < 5 || peerImpressions < 2000 || peerCtr === null || peerCtr <= 0 || targetCtr === null || targetCtr > 0.5 * peerCtr) continue;
      const rowKeys = [target.rowKey, previous.rowKey, ...distinctPeers.map((row) => row.rowKey)];
      out.push(insight({
        id: `R04:${awaitableId(target.pageKey, target.query)}`, ruleId: "R04", maturity: "initial", context,
        periods: [gscCurrent, gscPrevious], rowKeys,
        values: { targetClicks: target.clicks, targetImpressions: target.impressions, targetCtr, weightedPeerClicks: peerClicks, weightedPeerImpressions: peerImpressions, weightedPeerCtr: peerCtr, peerPairs: distinctPeers.length, position: target.position, previousPosition: previous.position, bucket, device: target.device, country: target.country, intentGroupId: target.intentGroupId, brand: target.brand },
        denominators: { targetImpressions: target.impressions, peerImpressions }, sources: ["gsc", "studio"],
        changed: `CTR ${(targetCtr * 100).toFixed(1)}% vs. ${(peerCtr * 100).toFixed(1)}% dos pares comparáveis`,
        interpretation: "A URL apresentou CTR igual ou inferior à metade do CTR ponderado da amostra própria no mesmo estrato.",
        action: "Revise título, snippet e correspondência de intenção da URL.", limitations: ["Hipótese de otimização, não significância estatística nem CTR ideal de mercado.", "Posição média esconde a distribuição da página de resultados."], articleIds: [target.pageKey],
      }));
    }
  }

  // R05: observed page demand plus a distinct, approved brief in a complete catalogue.
  const recommendationContext = input.recommendationContext ?? context;
  if (ga28 && gsc28 && input.articlesComplete && input.strategyComplete && input.intentAssignmentsComplete && input.recentAnglesComplete && sourcesReady(recommendationContext, ["ga4", "studio"])) {
    const queryEvidenceReady = sourcesReady(recommendationContext, ["gsc"], false);
    const articleSubtopics = new Set(published.flatMap((item) => item.subtopicIds ?? []));
    for (const article of published) {
      if (!validCanonical(article) || !article.cluster || !article.topicId || !article.publishedAt || dayNumber(currentPeriod.start) - dayNumber(isoDay(article.publishedAt)!) < 28) continue;
      const metric = input.pageMetrics.find((item) => item.pageKey === article.pageKey);
      if (!metric || metric.views < 50 || metric.activeUsers < 10) continue;
      const related = queryEvidenceReady
        ? input.pageQueryTotals.filter((item) => item.pageKey === article.pageKey && item.intentGroupId !== null && article.intentGroupIds.includes(item.intentGroupId))
        : [];
      const queryImpressions = related.reduce((sum, item) => sum + item.impressions, 0);
      const strategicOnly = related.length === 0;
      if (queryImpressions < 50 && !strategicOnly) continue;
      const brief = input.briefs.find((item) => item.cluster === article.cluster && item.intentGroupId && !article.intentGroupIds.includes(item.intentGroupId) && item.subtopicId && !articleSubtopics.has(item.subtopicId) && item.angle && !input.recentAngles.some((recent) => (recent.briefId && recent.briefId === item.id) || (recent.angleId && recent.angleId === item.angleId)));
      if (!brief) continue;
      out.push(insight({
        id: `R05:${article.id}:${brief.id}`, ruleId: "R05", maturity: strategicOnly ? "strategic" : "initial", context: recommendationContext,
        periods: [gaCurrent, gscCurrent], rowKeys: [metric.rowKey, ...related.map((item) => item.rowKey)],
        values: { articleViews: metric.views, articleActiveUsers: metric.activeUsers, relatedQueryImpressions: strategicOnly ? null : queryImpressions, briefAngleId: brief.angleId, briefCluster: brief.cluster, briefIntentGroupId: brief.intentGroupId },
        denominators: {}, sources: strategicOnly ? ["ga4", "studio"] : ["ga4", "gsc", "studio"],
        changed: strategicOnly ? `${article.id} atende à hipótese de aprofundamento editorial` : `${article.id}: ${metric.views} visualizações e ${queryImpressions} impressões relacionadas`,
        interpretation: strategicOnly ? "Hipótese estratégica sustentada pelo catálogo; não há consultas observadas suficientes para alegar demanda." : "Artigo maduro com volume mínimo observado e um subtema distinto disponível no catálogo editorial.",
        action: `Avalie o brief ${brief.id} e preserve a diferença de ângulo; nenhuma publicação é automática.`,
        limitations: ["Visualizações e engajamento não comprovam leitura até o fim ou necessidade causal."], articleIds: [article.id], keywordIds: article.intentGroupIds, briefId: brief.id,
      }));
    }
  }

  // R07: gaps need complete strategy, publishing, and draft/reservation inventories.
  if (input.articlesComplete && input.strategyComplete && input.intentAssignmentsComplete && input.keywordCorpusComplete && input.draftsAndReservationsComplete) {
    for (const keyword of input.keywords.filter((item) => item.eligiblePriority && (item.priority === "P1" || item.priority === "P2") && item.intentGroupId)) {
      const destination = keyword.targetPageKey ?? keyword.servicePageKey;
      const destinationPage = input.canonicalPages.find((page) => page.pageKey === destination && validCanonicalCatalogPage(page));
      if (!destinationPage || destinationPage.status !== "published") continue;
      const sameIntentPublished = published.some((article) => article.intentGroupIds.includes(keyword.intentGroupId!));
      if (sameIntentPublished) continue;
      const existingDraft = input.articles.some((article) => article.status !== "published" && article.intentGroupIds.includes(keyword.intentGroupId!));
      const queryRows = input.currentQueryPages.filter((row) => matchCurated(row.query, keyword));
      const queryTotals = input.currentQueryWeeks.filter((row) => matchCurated(row.query, keyword));
      const impressions = queryRows.reduce((sum, row) => sum + row.impressions, 0) || queryTotals.reduce((sum, row) => sum + row.impressions, 0);
      const hasEligibleObservedVolume = impressions >= 50 && sourcesReady(context, ["gsc"], false);
      const brief = input.briefs.find((item) => item.intentGroupId === keyword.intentGroupId);
      if (!brief) continue;
      out.push(insight({
        id: `R07:${keyword.id}`, ruleId: "R07", maturity: hasEligibleObservedVolume ? "initial" : "strategic", context,
        periods: [gscCurrent], rowKeys: [...queryRows.map((row) => row.rowKey), ...queryTotals.map((row) => row.rowKey)],
        values: { priority: keyword.priority, queryImpressions: impressions || null, queryObserved: impressions > 0, existingDraft },
        denominators: {}, sources: hasEligibleObservedVolume ? ["studio", "gsc"] : ["studio"], changed: `${keyword.id} · ${keyword.phrase}${hasEligibleObservedVolume ? ` · ${impressions} impressões` : " · hipótese estratégica sem demanda observada"}`,
        interpretation: existingDraft ? "Há uma lacuna de publicação, mas já existe draft ou reserva para esta intenção." : hasEligibleObservedVolume ? "A keyword priorizada não tem artigo publicado com a mesma intenção e atingiu o limiar observado." : "A estratégia priorizada e o catálogo verificável sustentam uma hipótese editorial sem afirmar demanda.",
        action: existingDraft ? "Revise o draft ou a reserva existente antes de abrir uma nova pauta." : `Considere o brief ${brief.id}; valide a função da página antes de planejar publicação.`,
        limitations: ["A ausência de artigo publicado não prova demanda.", "A projeção da Fase 02 não fornece volume ou aliases; nenhum volume foi inferido."], keywordIds: [keyword.id], briefId: brief.id,
      }));
    }
  }

  // R08: two independent 28-vs-28 declines on the same verified page/cohort.
  if (input.classificationsStable && input.articlesComplete && sourcesReady(context, ["studio"])) {
    for (const article of published) {
      if (!validCanonical(article) || !article.updatedAtVerified || !article.updatedAt || article.migrationOrRedirect || input.canonicalAliasConflicts.has(article.pageKey!)) continue;
      if (dayNumber(currentPeriod.end) - dayNumber(isoDay(article.updatedAt)!) < 180) continue;
      const comparisons = input.updateComparisons.get(article.pageKey!) ?? [];
      if (comparisons.length < 2) continue;
      const [newer, older] = comparisons;
      if (!validUpdateComparison(newer, article) || !validUpdateComparison(older, article) || newer.metric !== older.metric) continue;
      const metricSource: IntelligenceSource = newer.metric === "views" ? "ga4" : "gsc";
      if (!sourcesReady(context, [metricSource, "studio"]) || newer.classificationRevision !== older.classificationRevision || (article.classificationRevision !== undefined && article.classificationRevision !== newer.classificationRevision)) continue;
      const minimumBase = newer.metric === "views" ? 100 : 200;
      const minimumDrop = newer.metric === "views" ? 30 : 60;
      if (![newer, older].every((item) => item.baseline >= minimumBase && item.baseline - item.current >= minimumDrop && pct(item.current, item.baseline)! <= -0.3)) continue;
      const allPeriods = [newer.currentPeriod, newer.baselinePeriod, older.currentPeriod, older.baselinePeriod];
      if (!pairwiseNonOverlapping(allPeriods)) continue;
      out.push(insight({
        id: `R08:${article.id}:${newer.currentPeriod.end}`, ruleId: "R08", maturity: "repeated", context,
        periods: [newer.currentPeriod, newer.baselinePeriod], rowKeys: [...newer.rowKeys, ...older.rowKeys],
        values: { updatedAt: article.updatedAt, updatedAgeDays: dayNumber(currentPeriod.end) - dayNumber(isoDay(article.updatedAt)!), metric: newer.metric, recentCurrent: newer.current, recentBaseline: newer.baseline, olderCurrent: older.current, olderBaseline: older.baseline, recentRelativeDrop: pct(newer.current, newer.baseline), olderRelativeDrop: pct(older.current, older.baseline), classificationRevision: newer.classificationRevision },
        denominators: { recentBaseline: newer.baseline, olderBaseline: older.baseline }, sources: ["ga4", "gsc", "studio"],
        changed: `${article.id}: queda repetida de ${newer.metric} em duas comparações não sobrepostas`,
        interpretation: "A mesma página e classificação apresentaram quedas acima do mínimo nas duas comparações completas.",
        action: "Faça revisão humana do conteúdo, links, validade e intenção antes de editar.",
        limitations: ["Sazonalidade, mix de tráfego e atraso de fonte também podem explicar a queda; idade não prova desatualização."], articleIds: [article.id],
      }));
    }
  }

  // R09: same query and verified intent on distinct canonical pages in the same language.
  if (input.articlesComplete && input.strategyComplete && input.intentAssignmentsComplete && sourcesReady(context, ["gsc", "studio"])) {
    const queries = [...new Set(input.currentQueryPages.map((row) => row.query))];
    for (const query of queries) {
      const keyword = input.keywords.find((item) => item.intentGroupId && item.strategyDistinguishesPurpose === false && matchCurated(query, item));
      if (!keyword) continue;
      const rows = input.currentQueryPages.filter((row) => row.query === query && row.intentGroupId === keyword.intentGroupId && byKey.has(row.pageKey) && !row.aliasConflict && !input.canonicalAliasConflicts.has(row.pageKey));
      const grouped = [...new Map(rows.map((row) => [row.pageKey, row])).values()];
      const pages = grouped.filter((row) => row.impressions >= 50 && byKey.has(row.pageKey) && byKey.get(row.pageKey)!.locale === (row.locale ?? byKey.get(row.pageKey)!.locale) && byKey.get(row.pageKey)!.aliasesVerified && !byKey.get(row.pageKey)!.migrationOrRedirect);
      if (pages.length < 2 || new Set(pages.map((row) => byKey.get(row.pageKey)!.locale)).size !== 1 || pages.reduce((sum, row) => sum + row.impressions, 0) < 200) continue;
      const pageIntentKnown = pages.every((row) => byKey.get(row.pageKey)!.intentGroupIds.includes(keyword.intentGroupId!));
      if (!pageIntentKnown) continue;
      out.push(insight({
        id: `R09:${keyword.id}:${query}`, ruleId: "R09", maturity: "initial", context,
        periods: [gscCurrent], rowKeys: pages.map((row) => row.rowKey),
        values: { query, intentGroupId: keyword.intentGroupId, urlCount: pages.length, totalImpressions: pages.reduce((sum, row) => sum + row.impressions, 0), locale: byKey.get(pages[0].pageKey)!.locale },
        denominators: { totalImpressions: pages.reduce((sum, row) => sum + row.impressions, 0) }, sources: ["gsc", "studio"],
        changed: `${query} recebeu impressões em ${pages.length} URLs canônicas com a mesma intenção curada`,
        interpretation: "Hipótese de conflito de intenção para revisão humana; a estratégia não distingue a finalidade dessas páginas.",
        action: "Confira a SERP, idiomas e papéis das páginas; mantenha a distinção humana antes de alterar conteúdo.",
        limitations: ["Não diagnostica canibalização automaticamente; URLs podem atender intenções complementares."], articleIds: pages.map((row) => row.pageKey), keywordIds: [keyword.id],
      }));
    }
  }
  return out;
}

function measureCohort(cohort: RuleArticle[], rows: RuleDailyPage[], range: RulePeriod) {
  const keys = new Set(cohort.map((article) => article.pageKey));
  const values = rows.filter((row) => keys.has(row.pageKey) && within(row.date, range));
  const views = values.reduce((sum, row) => sum + row.views, 0);
  const weekly = [0, 1, 2, 3].map((week) => values.filter((row) => Math.floor((dayNumber(row.date) - dayNumber(range.start)) / 7) === week).reduce((sum, row) => sum + row.views, 0));
  const articleDays = cohort.reduce((sum, article) => sum + Math.max(0, dayNumber(range.end) - Math.max(dayNumber(range.start), dayNumber(isoDay(article.publishedAt)!)) + 1), 0);
  return { views, weekly, articleDays, rowKeys: values.map((row) => `${row.pageKey}|${row.date}`) };
}
function cohortEligible(cohort: RuleArticle[], measure: ReturnType<typeof measureCohort>) {
  return cohort.length >= 3 && measure.articleDays >= 42 && measure.views >= 30 && measure.weekly.filter((value) => value >= 10).length >= 3;
}
function validCanonical(article: RuleArticle): boolean {
  return article.canonicalVerified && !!article.pageKey && article.canonicalUrl === article.pageKey && validCanonicalPage(article.pageKey);
}
function validCanonicalCatalogPage(page: RuleCanonicalPage) {
  return page.canonicalVerified && page.status === "published" && validCanonicalPage(page.pageKey);
}
function validCanonicalPage(value: string | null | undefined) {
  try { const url = new URL(value ?? ""); return url.protocol === "https:" && url.hostname === "marioserafim.com.br" && !url.username && !url.password && !url.port && !url.search && !url.hash && !/%(?:2f|5c)/i.test(url.pathname) && `${url.origin}${url.pathname}` === value; } catch { return false; }
}
function matchCurated(query: string, keyword: RuleKeyword) {
  const value = normalizeExact(query);
  return value !== "" && [keyword.phrase, ...keyword.aliases].some((candidate) => normalizeExact(candidate) === value);
}
function normalizeExact(value: string) { return value.normalize("NFKC").toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim(); }
function sameQuery(a: string, b: string) { return normalizeExact(a) === normalizeExact(b); }
function positionBucket(position: number): "1-3" | "4-10" | "11-20" | null { return position >= 1 && position <= 3 ? "1-3" : position > 3 && position <= 10 ? "4-10" : position > 10 && position <= 20 ? "11-20" : null; }
function pairKey(row: RuleQueryPage) { return `${row.query}\u0000${row.pageKey}\u0000${row.device}\u0000${row.country}\u0000${row.intentGroupId}\u0000${row.brand}`; }
function validUpdateComparison(value: RuleUpdateComparison, article: RuleArticle) {
  return value.pageKey === article.pageKey && value.classificationRevision >= 0 && value.metric && Number.isFinite(value.current) && Number.isFinite(value.baseline) && daysIn(value.currentPeriod) === 28 && daysIn(value.baselinePeriod) === 28;
}
function pairwiseNonOverlapping(periods: RulePeriod[]) {
  return periods.every((left, index) => periods.slice(index + 1).every((right) => left.end < right.start || right.end < left.start));
}
function awaitableId(pageKey: string, query: string) { return encodeURIComponent(`${pageKey}|${query}`).slice(0, 150); }

export function rankEditorialRecommendations(insights: IntelligenceInsight[], max = 3) {
  return insights.filter((item) => item.maturity === "initial" || item.maturity === "repeated" || item.maturity === "strategic")
    .sort((a, b) => (a.maturity === b.maturity ? 0 : a.maturity === "repeated" ? -1 : b.maturity === "repeated" ? 1 : a.maturity === "initial" ? -1 : b.maturity === "initial" ? 1 : 0) || a.ruleId.localeCompare(b.ruleId) || a.id.localeCompare(b.id))
    .slice(0, Math.min(3, Math.max(0, max)));
}

export function percentageChange(current: number, previous: number) { return previous === 0 ? null : (current - previous) / previous; }
export function ctr(clicks: number, impressions: number): number | null { return impressions === 0 ? null : clicks / impressions; }
export function weightedPosition(rows: { position: number; impressions: number }[]): number | null {
  const total = rows.reduce((sum, row) => sum + row.impressions, 0);
  return total === 0 ? null : rows.reduce((sum, row) => sum + row.position * row.impressions, 0) / total;
}
