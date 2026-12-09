import { useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { IntelligenceState } from "../../../packages/contracts/intelligence";
import { EmptyPanel, EvidenceNote, MetricCard, SectionIntro, SourceState } from "./intelligence-components";
import "./intelligence.css";

type Metric = { id: string; source: string; unit: string; value: number | null; state: IntelligenceState };
type Overview = { generatedAt: string; filters: { days: number; scope: string; start?: string; end?: string }; metrics: Metric[]; sources: Record<string, { state: string; fetchedAt: string | null; stale: boolean; errorCode: string | null }>; comparisons?: Array<{ source: string; metric: string; current: number | null; previous: number | null; absoluteChange: number | null; relativeChange: number | null; state: string; currentPeriod: { start: string; end: string } }>; insights: unknown[]; realtime: { state: string; reason: string } };
type Panel = { state: string; items?: Array<any>; events?: Array<{ name: string; value: number | null; state: string; reason: string; observedDays?: number }>; coverage?: { complete: boolean; reason: string }; aggregation?: string; limitations?: string[] };
const metricTitles: Record<string, string> = { active_users: "Usuários ativos", sessions: "Sessões", views: "Visualizações", engagement_rate: "Engajamento", search_clicks: "Cliques orgânicos", generate_lead: "Evento generate_lead" };
const format = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const metricNotes: Record<string, string> = { active_users: "Total direto da janela GA4; não soma de usuários diários.", sessions: "Sessões no host principal; não somadas por página.", views: "Visualizações reportadas para marioserafim.com.br.", engagement_rate: "Taxa do relatório GA4; sem combinar filtros incompatíveis.", search_clicks: "Search Console por página; não comparável ao total por propriedade.", generate_lead: "Contagem agregada recebida do GA4; não valida recibo nem representa pessoa, qualificação ou venda." };
const eventNames = ["service_view", "contact_click", "whatsapp_click", "form_start", "generate_lead", "blog_to_service"];
const stateText = (value: string) => ({ pending: "A coleta ainda não foi executada.", conditioned: "Esta informação depende de catálogo, compatibilidade ou franquia gratuita atestada.", quota_blocked: "A operação foi pausada porque o orçamento gratuito não está comprovado.", unavailable: "A fonte não está disponível agora.", delayed: "Os dados estão atrasados; a janela efetiva aparece quando houver snapshot." } as Record<string,string>)[value] ?? "Os dados serão apresentados quando houver evidência válida.";

export default function Intelligence() {
  const [days, setDays] = useState(28), [scope, setScope] = useState("all"), [customStart, setCustomStart] = useState(""), [customEnd, setCustomEnd] = useState("");
  const [overview, setOverview] = useState<Overview | null>(null), [panels, setPanels] = useState<Record<string, Panel>>({});
  const [busy, setBusy] = useState(true), [refreshing, setRefreshing] = useState(false), [error, setError] = useState(""), [refreshNonce, setRefreshNonce] = useState(0);
  const [refreshMessage, setRefreshMessage] = useState("");
  const customLength = customStart && customEnd ? (Date.parse(customEnd) - Date.parse(customStart)) / 86400000 : null;
  const customError = customLength === null ? (customStart || customEnd ? "Preencha as duas datas do período." : "") : customLength < 0 ? "A data final precisa ser igual ou posterior à inicial." : customLength >= 90 ? "O período personalizado deve ter até 90 dias." : "";
  const customPeriodValid = !!customStart && !!customEnd && !customError;
  const query = useMemo(() => `days=${days}&scope=${encodeURIComponent(scope)}${customPeriodValid ? `&start=${encodeURIComponent(customStart)}&end=${encodeURIComponent(customEnd)}` : ""}`, [days, scope, customStart, customEnd, customPeriodValid]);
  useEffect(() => {
    let active = true; const controller = new AbortController();
    setBusy(true); setError(""); setPanels({});
    const get = async (path: string) => {
      const response = await fetch(`/api/intelligence/${path}?${query}`, { credentials: "same-origin", signal: controller.signal, headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(`Falha ao carregar ${path} (${response.status}).`);
      return response.json();
    };
    get("overview").then((data: Overview) => { if (active) setOverview(data); }).catch((e) => { if (active && e.name !== "AbortError") setError(e instanceof Error ? e.message : "Inteligência indisponível."); }).finally(() => { if (active) setBusy(false); });
    Promise.all([get("content"), get("search"), get("conversions"), get("insights")]).then(([content, search, conversions, insights]) => {
      if (active) setPanels({ content, search, conversions, insights });
    }).catch((e) => { if (active && e.name !== "AbortError") setPanels((current) => ({ ...current, error: { state: "unavailable", limitations: [e.message] } })); });
    const alignHash = () => { const id = location.hash.slice(1); if (id) document.getElementById(id)?.scrollIntoView({ block: "start" }); };
    window.addEventListener("hashchange", alignHash); if (location.hash) requestAnimationFrame(alignHash);
    return () => { active = false; controller.abort(); window.removeEventListener("hashchange", alignHash); };
  }, [query, refreshNonce]);
  async function refresh(section = "overview") {
    if (refreshing) return;
    setRefreshing(true); setRefreshMessage("");
    try {
      const response = await fetch("/api/intelligence/refresh", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filters: { days, scope, ...(customPeriodValid ? { start: customStart, end: customEnd } : {}) }, section }) });
      const value = await response.json();
      if (!response.ok) throw new Error(value?.error?.message ?? "Não foi possível solicitar atualização.");
      setRefreshMessage(value.state === "conditioned" ? "Atualização suspensa: falta catálogo para este escopo." : value.state === "quota_blocked" ? "Atualização pausada: a franquia gratuita não está atestada." : value.state === "cached" ? "Os snapshots já estão atualizados dentro do intervalo de cache." : `Solicitação de ${section} registrada. A execução depende da reserva atômica de cota.`);
    } catch (e) { setRefreshMessage(e instanceof Error ? e.message : "Atualização indisponível."); }
    finally { setRefreshing(false); }
  }
  async function classifyArticle(article: any, value: string) {
    try {
      const response = await fetch(`/api/intelligence/articles/${encodeURIComponent(article.id)}/classification`, { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expectedRevision: article.classification?.revision ?? 0, cluster: value || null, topicId: null, originVersion: article.sourceRevision, reason: "Revisão humana no painel de inteligência", evidenceIds: [] }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error?.message ?? "Não foi possível salvar a classificação.");
      setPanels((current) => ({ ...current, content: { ...current.content, items: current.content?.items?.map((item: any) => item.id === article.id ? { ...item, classification: { revision: result.revision, cluster: result.cluster, topicId: result.topic_id ?? null } } : item) } }));
      setRefreshMessage(`Classificação de “${article.title}” salva.`);
    } catch (e) { setRefreshMessage(e instanceof Error ? e.message : "Classificação indisponível."); }
  }
  const value = (id: string) => overview?.metrics.find((item) => item.id === id);
  const insights = (panels.insights as any)?.items ?? [];
  return <section className="intelligence" aria-label="Inteligência">
    <div className="intel-toolbar">
      <div><span className="intel-kicker">LASTRO · LEITURA EDITORIAL</span><p>Período, escopo e estado de cada fonte acompanham todas as leituras.</p></div>
      <div className="intel-controls">
        <label>Período<select value={customStart && customEnd ? "custom" : days} onChange={(e) => { if (e.target.value !== "custom") { setDays(Number(e.target.value)); setCustomStart(""); setCustomEnd(""); } }}><option value={7}>7 dias completos</option><option value={28}>28 dias completos</option><option value={90}>90 dias completos</option><option value="custom" disabled={!customStart || !customEnd}>Personalizado</option></select></label>
        <label>Escopo<select value={scope} onChange={(e) => setScope(e.target.value)}><option value="all">Todo o site</option><option value="portfolio">Portfólio</option><option value="blog">Blog</option><option value="services">Serviços</option><option value="projects">Projetos</option></select></label>
        <button className="secondary-button intel-refresh" onClick={() => void refresh()} disabled={refreshing || busy || !!customError}><RefreshCw size={15} aria-hidden="true" />{refreshing ? "Solicitando" : "Atualizar"}</button>
      </div>
      <div className="intel-custom-period"><label>De<input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} /></label><label>Até<input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} /></label></div>
      {customError && <p className="intel-period-error" role="alert">{customError}</p>}
    </div>
    {refreshMessage && <p className="intel-feedback" role="status">{refreshMessage}</p>}
    {error && <div className="intel-error" role="alert"><strong>Não foi possível ler a Inteligência.</strong><p>{error}</p><button className="secondary-button" onClick={() => setRefreshNonce((value) => value + 1)}>Tentar novamente</button></div>}
    <nav className="intel-section-nav" aria-label="Seções de inteligência">{[["visao-geral","Visão geral"],["conteudo","Conteúdo e interesses"],["busca","Busca orgânica"],["estrategia","Inteligência estratégica"],["conversao","Conversão"]].map(([id,label]) => <a key={id} href={`#${id}`}>{label}</a>)}</nav>
    <div className="intel-upstream-status" aria-live="polite"><span>{busy ? "Lendo snapshots" : "Fontes"}</span><span>GA4 <SourceState state={overview?.sources.ga4.state ?? "pending"} /></span><span>GSC <SourceState state={overview?.sources.gsc.state ?? "pending"} /></span><span>Studio <SourceState state={overview?.sources.studio.state ?? "pending"} /></span><span className="intel-updated">Atualizado {overview?.generatedAt ? new Date(overview.generatedAt).toLocaleString("pt-BR") : "—"}</span></div>

    <section id="visao-geral" className="intel-section">
      <SectionIntro eyebrow="01 / LEITURA DO SITE" title="Visão geral">Acompanhe audiência, visibilidade e os limites de cobertura sem misturar universos de medição.</SectionIntro>
      <div className="intel-metrics">{["active_users","sessions","views","engagement_rate","search_clicks","generate_lead"].map((id) => { const m = value(id); const metricValue = id === "engagement_rate" && m?.value !== null && m?.value !== undefined ? m.value * 100 : m?.value ?? null; return <MetricCard key={id} title={metricTitles[id]} value={metricValue} unit={id === "engagement_rate" && metricValue !== null ? "%" : ""} state={m?.state ?? "pending"} note={metricNotes[id]} />; })}</div>
      <div className="intel-detail-grid">
        <article className="intel-panel"><h3>Audiência</h3><p className="intel-panel-lead">Detalhes ficam na granularidade nativa da propriedade.</p><dl><div><dt>Novos e recorrentes</dt><dd>Condicionados à ampliação compatível GA4</dd></div><div><dt>Tempo de engajamento</dt><dd>Não é tempo de leitura do artigo</dd></div><div><dt>Em tempo real</dt><dd><SourceState state="conditioned" /> · stream exclusivo não confirmado</dd></div></dl></article>
        <article className="intel-panel"><h3>Comparação</h3>{overview?.comparisons?.some((item) => item.state === "available") ? <div className="intel-comparisons">{overview.comparisons.filter((item) => item.state === "available").map((item) => { const max = Math.max(item.current ?? 0, item.previous ?? 0, 1); const currentWidth = Math.max(2, (item.current ?? 0) / max * 100); const previousWidth = Math.max(2, (item.previous ?? 0) / max * 100); return <div className="intel-comparison" key={`${item.source}:${item.metric}`}><div className="intel-comparison-title"><strong>{item.source === "ga4" ? "Sessões GA4" : "Impressões GSC"}</strong><span>{item.absoluteChange! >= 0 ? "+" : ""}{format.format(item.absoluteChange!)}{item.relativeChange === null ? " · base anterior zero" : ` · ${(item.relativeChange * 100).toFixed(1)}%`}</span></div><div className="intel-compare-row"><small>Atual</small><i aria-label={`Atual ${item.current}`} style={{ width: `${currentWidth}%` }} /><b>{format.format(item.current!)}</b></div><div className="intel-compare-row"><small>Anterior</small><i aria-label={`Anterior ${item.previous}`} style={{ width: `${previousWidth}%` }} /><b>{format.format(item.previous!)}</b></div><small className="intel-compare-period">{item.currentPeriod.start} – {item.currentPeriod.end} · comparado na mesma fonte</small></div>; })}</div> : <EmptyPanel title="Sem comparação disponível" >Uma variação só aparece com snapshots completos, filtros e janelas equivalentes.</EmptyPanel>}</article>
      </div>
      <EvidenceNote>GA4 usa timezone da propriedade; Search Console usa America/Los_Angeles e pode encerrar em D−3. Os períodos permanecem identificados por fonte.</EvidenceNote>
    </section>

    <section id="conteudo" className="intel-section">
      <div className="intel-section-heading"><SectionIntro eyebrow="02 / INTERESSES" title="Conteúdo e interesses">O termômetro depende do catálogo completo do Studio, classificação primária e dias de publicação observáveis.</SectionIntro><button className="secondary-button intel-section-refresh" disabled={refreshing || busy} onClick={() => void refresh("content")}>Atualizar conteúdo</button></div>
      <div className="intel-two-panels"><article className="intel-panel"><h3>Conteúdos do catálogo</h3>{panels.content?.items?.length ? <><p className="intel-panel-lead">Metadados do Studio; métricas aguardam canonical verificada.</p><ol className="intel-article-list">{panels.content.items.slice(0,5).map((item: any) => <li key={item.id}><span>{item.title}</span><small>{item.category ?? "Categoria não informada"} · URL pública não verificada</small><label className="intel-classification">Cluster editorial<select aria-label={`Classificação de ${item.title}`} value={item.classification?.cluster ?? ""} onChange={(e) => void classifyArticle(item, e.target.value)}><option value="">Sem classificação</option><option value="C1">C1 · Identidade visual</option><option value="C2">C2 · Processo</option><option value="C3">C3 · Direção de arte</option><option value="C4">C4 · Referências</option></select></label></li>)}</ol></> : <EmptyPanel title="Catálogo editorial ainda não projetado">A classificação de páginas será exibida quando o Studio fornecer conteúdo publicado e metadados verificáveis.</EmptyPanel>}</article><article className="intel-panel"><h3>Termômetro temático</h3><EmptyPanel title="Sem base para comparar temas">A leitura usa visualizações absolutas e visualizações por artigo-dia; artigos sem data observável não entram no denominador.</EmptyPanel></article></div>
      <EvidenceNote>Não somamos usuários por página. Artigos recém-publicados ficam separados da coorte comparável.</EvidenceNote>
    </section>

    <section id="busca" className="intel-section">
      <div className="intel-section-heading"><SectionIntro eyebrow="03 / DESCOBERTA" title="Busca orgânica">Cliques, impressões, CTR e posição ficam no agrupamento por página e com a janela efetiva do Search Console.</SectionIntro><button className="secondary-button intel-section-refresh" disabled={refreshing || busy} onClick={() => void refresh("search")}>Atualizar busca</button></div>
      <div className="intel-panel"><div className="intel-panel-title"><h3>Consultas e páginas</h3><SourceState state={panels.search?.state ?? "pending"} /></div>{panels.search?.items?.length ? <ol className="intel-query-list">{panels.search.items.slice(0,8).map((item: any, index: number) => <li key={`${item.query}:${item.page}:${index}`}><span>{item.query || "Consulta não retornada"}</span><small>{item.page || "Página não associada"}</small><b>{item.clicks} cliques · {item.impressions} impressões · CTR {item.ctr === null ? "—" : `${(item.ctr * 100).toFixed(1)}%`} · posição {item.position === null ? "—" : item.position.toFixed(1)}</b></li>)}</ol> : <EmptyPanel title="Consultas ainda não disponíveis">{stateText(panels.search?.state ?? "pending")} A ausência de uma consulta retornada não significa ausência de demanda.</EmptyPanel>}<EvidenceNote>CTR = cliques / impressões. Posição só pode ser reagrupada como média ponderada por impressões. Sem página e consulta na mesma linha, não criamos associação.</EvidenceNote></div>
    </section>

    <section id="estrategia" className="intel-section">
      <SectionIntro eyebrow="04 / EVIDÊNCIAS" title="Inteligência estratégica">Regras determinísticas mostram o que mudou, por que merece atenção, a ação e as limitações.</SectionIntro>
      <div className="intel-panel">{insights.length ? insights.slice(0,3).map((insight: any) => <article className="intel-insight" key={insight.id}><div className="intel-panel-title"><span>{insight.ruleId} · {insight.maturity}</span><SourceState state="available" /></div><h3>{insight.changed}</h3><p>{insight.interpretation}</p><p><strong>Ação sugerida:</strong> {insight.action}</p><EvidenceNote>{(insight.limitations ?? []).join(" ")}</EvidenceNote><div className="intel-insight-actions"><button className="quiet-button" onClick={() => void fetch(`/api/intelligence/insights/${encodeURIComponent(insight.id)}/decision`, { method:"POST", credentials:"same-origin", headers:{"Content-Type":"application/json"}, body:JSON.stringify({expectedRevision:0,action:"accepted",reason:""}) })}>Registrar como aceita</button><button className="quiet-button" onClick={() => void fetch(`/api/intelligence/insights/${encodeURIComponent(insight.id)}/decision`, { method:"POST", credentials:"same-origin", headers:{"Content-Type":"application/json"}, body:JSON.stringify({expectedRevision:0,action:"dismissed",reason:""}) })}>Descartar</button></div></article>) : <EmptyPanel title="Nenhuma recomendação elegível">Insights só aparecem quando as evidências atingem os limiares e passam pelos controles de cobertura. Não há recomendações para preencher a página.</EmptyPanel>}</div>
    </section>

    <section id="conversao" className="intel-section">
      <div className="intel-section-heading"><SectionIntro eyebrow="05 / SINAIS COMERCIAIS" title="Conversão">Eventos observados separadamente; uma ocorrência não equivale a uma pessoa, lead qualificado ou venda.</SectionIntro><button className="secondary-button intel-section-refresh" disabled={refreshing || busy} onClick={() => void refresh("conversions")}>Atualizar eventos</button></div>
      <div className="intel-event-grid">{eventNames.map((name) => { const event = panels.conversions?.events?.find((item) => item.name === name); return <article className="intel-event" key={name}><span>{name}</span><strong>{event?.value ?? "—"}</strong><SourceState state={event?.state ?? "conditioned"} /><small>{name === "generate_lead" ? "Contagem GA4 não verifica o recibo do formulário." : `${event?.observedDays ?? 0} dias observados · evento não equivale a pessoa.`}</small></article>; })}</div>
      <EvidenceNote>A presença de generate_lead depende da instrumentação e do consentimento de analytics. Esta contagem GA4 não verifica recibos. Contatos legados permanecem no fluxo comercial atual.</EvidenceNote>
    </section>
    <div className="intel-footer">{overview?.filters ? `${overview.filters.start && overview.filters.end ? `${overview.filters.start} a ${overview.filters.end}` : `${overview.filters.days} dias`} · ${overview.filters.scope === "all" ? "todo o site" : overview.filters.scope}` : ""} <span>Interpretação sem novas chamadas de IA.</span></div>
  </section>;
}
