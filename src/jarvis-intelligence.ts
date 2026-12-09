import type { DialogueContext } from "../packages/contracts/jarvis-dialogue";
import type { Answer } from "../packages/contracts/jarvis";
import type { Env } from "./env";
import { intelligenceOverview } from "./intelligence";

const number = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
function metricText(metric: { id: string; value: number | null; state: string }) {
  if (metric.value !== null) return `${number.format(metric.value)} ${metric.id}`;
  return metric.state === "confirmed_zero" ? `0 ${metric.id}` : `${metric.id}: ${metric.state}`;
}
export async function answerDialogueIntelligence(env: Env, context: DialogueContext): Promise<Answer> {
  const days = context.period?.days === 7 || context.period?.days === 90 ? context.period.days : 28;
  const input = context.period ? { start: context.period.start, end: context.period.end, days } : { days, scope: "all" as const };
  const result = await intelligenceOverview(env, input);
  const metrics = result.metrics as Array<{ id: string; value: number | null; state: string }>;
  const ready = metrics.filter((metric) => metric.value !== null || metric.state === "confirmed_zero");
  const status = (result.sources as any);
  const sourceInfo = `GA4 ${status.ga4.state}; Search Console ${status.gsc.state}.`;
  let text: string;
  if (!ready.length) {
    text = `Ainda não há snapshots elegíveis para essa janela. ${sourceInfo} Os insights permanecem suspensos enquanto a franquia gratuita e a cobertura não estiverem comprovadas.`;
  } else {
    text = `Na janela solicitada, ${ready.slice(0, 4).map(metricText).join(", ")}. ${sourceInfo} A leitura é descritiva e não demonstra causalidade.`;
  }
  if (context.intent === "intelligence.insights") text = `Não há recomendações editoriais elegíveis sem snapshots completos e limiares cumpridos. ${sourceInfo} Não vou inferir pauta a partir de ausência de dados.`;
  if (context.intent === "intelligence.interests") text = `Ainda não há termômetro temático: a projeção do catálogo e a coorte de artigos-dia são dependências pendentes. ${sourceInfo}`;
  if (context.intent === "intelligence.conversions") text = `Os seis eventos comerciais ainda não têm entrega GA4 verificada. Cliques e envios não são pessoas, qualificação ou vendas. ${sourceInfo}`;
  if (context.intent === "intelligence.search") text = `A busca orgânica será lida por página e com o atraso nativo do Search Console. ${sourceInfo} Consultas ausentes na tabela não comprovam ausência de demanda.`;
  return {
    text: text.slice(0, 1800), source: "D1 · snapshots de Inteligência", period: {
      label: context.period?.label ?? `${days} dias completos`,
      from: context.period?.start ?? null, to: context.period?.end ?? "", days: days === 7 ? 7 : 30,
    }, syncedAt: result.generatedAt, incomplete: !ready.length || ready.length < metrics.length,
    stale: Object.values(status).some((item: any) => item.stale),
    action: { kind: "analytics.open" },
    ai: { enabled: false, reason: "Snapshots compartilhados, interpretação determinística, sem chamada adicional de IA." },
  };
}
