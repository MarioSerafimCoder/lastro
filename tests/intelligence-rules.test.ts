import test from "node:test";
import assert from "node:assert/strict";
import { canonicalPage, classifyExplicitCategory, matchKeyword, resolveScope } from "../src/intelligence-normalize";
import { ctr, deriveIntelligenceInsights, measuresForRuleWindow, percentageChange, rankEditorialRecommendations, weightedPosition } from "../src/intelligence-rules";
import { intelligenceFiltersSchema, measureSchema } from "../packages/contracts/intelligence";

test("canonicalPage aceita somente o host exato e não persiste query string", () => {
  const included = canonicalPage("https://marioserafim.com.br/blog/um-post?utm_source=mail#top");
  assert.equal(included.state, "included");
  assert.equal(included.pageKey, "https://marioserafim.com.br/blog/um-post");
  assert.equal(canonicalPage("https://lastro.marioserafim.com.br/blog/um-post").state, "excluded");
  assert.equal(canonicalPage("https://marioserafim.com.br.evil.test/blog/post").state, "excluded");
  assert.equal(canonicalPage("https://marioserafim.com.br/blog%2Fprivado").state, "unresolved");
});

test("escopos e classificação lexical não elevam sugestões a demanda validada", () => {
  assert.equal(resolveScope("/en/blog/essay"), "blog");
  assert.equal(resolveScope("/servicos/identidade-visual"), "services");
  assert.equal(resolveScope("/blog-categoria"), null);
  assert.deepEqual(classifyExplicitCategory("processo"), { cluster: null, method: "unclassified" });
  assert.equal(matchKeyword("identidade visual", "identidade visual"), "exact");
  assert.equal(matchKeyword("manual para marca", "manual de marca"), "lexical_candidate");
  assert.equal(matchKeyword("marca", "identidade visual"), "unmatched");
});

test("contratos limitam filtros e preservam null para denominador zero", () => {
  assert.equal(intelligenceFiltersSchema.safeParse({ days: 180 }).success, false);
  assert.equal(intelligenceFiltersSchema.safeParse({ scope: "all", hostname: "evil.test" }).success, false);
  assert.equal(measureSchema.safeParse({ metric: "ctr", value: 0, state: "available", unit: "ratio", denominator: 0 }).success, false);
  assert.equal(ctr(0, 0), null);
  assert.equal(percentageChange(2, 0), null);
});

test("R01 exige mínimos absolutos e relativos em cada fonte separadamente", () => {
  const range = { start: "2026-11-01", end: "2026-11-07" };
  const base = { metric: "sessions" as const, current: 70, previous: 50, evidenceId: "ga:a", source: "ga4" as const };
  assert.equal(deriveIntelligenceInsights({ measures: [base], currentPeriod: range, previousPeriod: { start: "2026-10-25", end: "2026-10-31" } }).length, 1);
  assert.equal(deriveIntelligenceInsights({ measures: [{ ...base, current: 69 }], currentPeriod: range, previousPeriod: range }).length, 0);
  const gsc = { metric: "impressions" as const, current: 149, previous: 100, evidenceId: "gsc:a", source: "gsc" as const };
  assert.equal(deriveIntelligenceInsights({ measures: [gsc], currentPeriod: range, previousPeriod: range }).length, 0);
});

test("R06 conta eventos isolados e evita linguagem de funil", () => {
  const insights = deriveIntelligenceInsights({ measures: [{ metric: "eventCount", current: 5, currentDays: 2, previous: null, evidenceId: "event:a", source: "ga4", label: "contact_click" }], currentPeriod: { start: "2026-11-01", end: "2026-11-28" }, previousPeriod: { start: "2026-10-04", end: "2026-10-31" } });
  assert.equal(insights.length, 1);
  assert.match(insights[0].limitations.join(" "), /vendas/);
  assert.equal(rankEditorialRecommendations(insights, 99).length, 1);
  const lead = deriveIntelligenceInsights({ measures: [{ metric: "eventCount", current: 1, currentDays: 1, previous: null, evidenceId: "lead:a", source: "ga4", label: "generate_lead" }], currentPeriod: { start: "2026-11-01", end: "2026-11-28" }, previousPeriod: { start: "2026-10-04", end: "2026-10-31" } });
  assert.equal(lead.length, 0, "eventCount alone is not a confirmed form receipt");
  const confirmedLead = deriveIntelligenceInsights({ measures: [{ metric: "eventCount", current: 1, currentDays: 1, previous: null, evidenceId: "lead:a", source: "ga4", label: "generate_lead", receiptConfirmed: true }], currentPeriod: { start: "2026-11-01", end: "2026-11-28" }, previousPeriod: { start: "2026-10-04", end: "2026-10-31" } });
  assert.equal(confirmedLead.length, 1);
  assert.match(confirmedLead[0].interpretation, /recibo/);
  assert.match(confirmedLead[0].limitations[0], /não identificam pessoas/);
});

test("R01 usa janela nativa de 7 dias e R06 somente 28 dias; períodos customizados não acionam regras", () => {
  const measures: any[] = [
    { metric: "sessions", current: 70, previous: 50, evidenceId: "ga", source: "ga4" },
    { metric: "eventCount", current: 5, previous: null, currentDays: 2, evidenceId: "event", source: "ga4" },
  ];
  assert.deepEqual(measuresForRuleWindow(measures, { days: 7 }).map((item) => item.metric), ["sessions"]);
  assert.deepEqual(measuresForRuleWindow(measures, { days: 28 }).map((item) => item.metric), ["eventCount"]);
  assert.deepEqual(measuresForRuleWindow(measures, { days: 28, start: "2026-11-01", end: "2026-11-28" }), []);
});

test("posição reagrupada usa média ponderada por impressões", () => {
  assert.equal(weightedPosition([{ position: 1, impressions: 100 }, { position: 11, impressions: 300 }]), 8.5);
  assert.equal(weightedPosition([]), null);
});
