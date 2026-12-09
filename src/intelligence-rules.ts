import type { IntelligenceInsight } from "../packages/contracts/intelligence";

export type ComparedMeasure = {
  metric: "sessions" | "impressions" | "clicks" | "eventCount" | "views";
  current: number; previous: number | null; currentDays?: number; previousDays?: number;
  evidenceId: string; rowKeys?: string[]; source: "ga4" | "gsc"; label?: string;
};
const period = (start: string, end: string, timeZone: string) => ({ start, end, timeZone });
const pct = (current: number, previous: number) => previous > 0 ? (current - previous) / previous : null;
const validCount = (n: number) => Number.isFinite(n) && n >= 0;
export function measuresForRuleWindow(measures: ComparedMeasure[], filters: { days: number; start?: string; end?: string }) {
  if (filters.start || filters.end) return [];
  return measures.filter((measure) => measure.metric === "eventCount" ? filters.days === 28 : filters.days === 7);
}

export function deriveIntelligenceInsights(input: {
  measures: ComparedMeasure[]; currentPeriod: { start: string; end: string }; previousPeriod: { start: string; end: string };
  sourcePeriods?: Partial<Record<"ga4" | "gsc", { current: { start: string; end: string }; previous: { start: string; end: string } }>>;
}): IntelligenceInsight[] {
  const out: IntelligenceInsight[] = [];
  const currentFor = (source: "ga4" | "gsc") => input.sourcePeriods?.[source]?.current ?? input.currentPeriod;
  const previousFor = (source: "ga4" | "gsc") => input.sourcePeriods?.[source]?.previous ?? input.previousPeriod;
  const ga = input.measures.find((m) => m.metric === "sessions" && m.source === "ga4");
  if (ga?.previous !== null && ga?.previous !== undefined && validCount(ga.current) && validCount(ga.previous) && ga.previous >= 50 && ga.current - ga.previous >= 20 && pct(ga.current, ga.previous)! >= 0.25) {
    const current = currentFor("ga4"), previous = previousFor("ga4");
    out.push({ id: `R01:ga4:${ga.evidenceId}`, ruleId: "R01", ruleVersion: "1.0", maturity: "initial", evidenceIds: [ga.evidenceId, ...(ga.rowKeys ?? [])], periods: [period(current.start, current.end, "America/Rio_Branco"), period(previous.start, previous.end, "America/Rio_Branco")], changed: `${ga.current - ga.previous} sessões (${(pct(ga.current, ga.previous)! * 100).toFixed(1)}%)`, interpretation: "As sessões cresceram acima do limiar definido para a janela comparada.", action: "Revise páginas e canais do período para localizar o contexto do aumento.", limitations: ["A variação não demonstra causalidade; sessões são reportadas separadamente dos usuários."], articleIds: [], keywordIds: [], briefId: null });
  }
  const gsc = input.measures.find((m) => m.metric === "impressions" && m.source === "gsc");
  if (gsc?.previous !== null && gsc?.previous !== undefined && validCount(gsc.current) && validCount(gsc.previous) && gsc.previous >= 100 && gsc.current - gsc.previous >= 50 && pct(gsc.current, gsc.previous)! >= 0.25) {
    const current = currentFor("gsc"), previous = previousFor("gsc");
    out.push({ id: `R01:gsc:${gsc.evidenceId}`, ruleId: "R01", ruleVersion: "1.0", maturity: "initial", evidenceIds: [gsc.evidenceId, ...(gsc.rowKeys ?? [])], periods: [period(current.start, current.end, "America/Los_Angeles"), period(previous.start, previous.end, "America/Los_Angeles")], changed: `${gsc.current - gsc.previous} impressões (${(pct(gsc.current, gsc.previous)! * 100).toFixed(1)}%)`, interpretation: "A visibilidade na pesquisa cresceu acima do limiar definido para a janela comparada.", action: "Confira as consultas e páginas que contribuíram para a variação.", limitations: ["Consultas do Search Console são parciais; a variação não demonstra causalidade."], articleIds: [], keywordIds: [], briefId: null });
  }
  for (const event of input.measures.filter((m) => m.metric === "eventCount" && m.source === "ga4")) {
    const leadEvent = event.label === "generate_lead";
    if (!validCount(event.current) || (leadEvent ? event.current < 1 : event.current < 5 || (event.currentDays ?? 1) < 2)) continue;
    out.push({ id: `R06:${event.label ?? event.evidenceId}`, ruleId: "R06", ruleVersion: "1.0", maturity: "initial", evidenceIds: [event.evidenceId, ...(event.rowKeys ?? [])], periods: [period(input.currentPeriod.start, input.currentPeriod.end, "America/Rio_Branco")], changed: `${event.current} ocorrências observadas`, interpretation: leadEvent ? "O GA4 registrou eventos generate_lead nesta janela; esta contagem não verifica um recibo do formulário." : `${event.label ?? "O evento"} ocorreu em pelo menos dois dias na janela observada.`, action: leadEvent ? "Confira a instrumentação e valide recibos no fluxo comercial existente; não presuma contratação." : "Revise a página e a chamada correspondente; acompanhe registros reais pelo fluxo comercial existente.", limitations: [leadEvent ? "A contagem depende da instrumentação e do consentimento; não valida recibos nem representa pessoa única, lead qualificado ou venda." : "Contagem de eventos não identifica pessoas únicas, qualificação, propostas ou vendas."], articleIds: [], keywordIds: [], briefId: null });
  }
  return out.sort((a, b) => a.ruleId.localeCompare(b.ruleId) || a.id.localeCompare(b.id));
}

export function rankEditorialRecommendations(insights: IntelligenceInsight[], max = 3) {
  return insights.filter((item) => item.maturity === "initial" || item.maturity === "repeated")
    .sort((a, b) => (a.maturity === b.maturity ? 0 : a.maturity === "repeated" ? -1 : 1) || a.ruleId.localeCompare(b.ruleId) || a.id.localeCompare(b.id))
    .slice(0, Math.min(3, Math.max(0, max)));
}

export function percentageChange(current: number, previous: number) {
  return previous === 0 ? null : (current - previous) / previous;
}

export function ctr(clicks: number, impressions: number): number | null {
  return impressions === 0 ? null : clicks / impressions;
}
export function weightedPosition(rows: { position: number; impressions: number }[]): number | null {
  const total = rows.reduce((sum, row) => sum + row.impressions, 0);
  return total === 0 ? null : rows.reduce((sum, row) => sum + row.position * row.impressions, 0) / total;
}
