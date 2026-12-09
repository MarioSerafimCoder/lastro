# Fase 05A — Inteligência: handoff para Sol Extra Alto

Especificação de 08/12/2026. **Somente arquitetura; nenhum código funcional, migração, deploy, publicação ou configuração de produção foi alterado.** Orçamento adicional: R$ 0. `CONTRATOS.json` é a fonte normativa de consultas, indicadores, estados, limites, regras e schemas propostos. Este documento contém decisões, integração, sequência e aceite; não é um relatório de resultados comerciais.

## 1. Bases e evidências verificadas

| Repositório / checkout | Commit e estado observado |
| --- | --- |
| Lastro, diretório desta entrega | `b4916cfa5467782fecc7456d753a5e438ddb6011`, `codex/editorial-autopilot`, limpo antes destes dois documentos |
| Lastro Fase 04 | `C:/Users/MarioSerafimdaSilvaN/.codex/worktrees/seo-editorial-fase04/lastro`, `23e03415f34221460e07f7668ace649a7451bc54`, limpo |
| Studio Fase 04 | `C:/Users/MarioSerafimdaSilvaN/.codex/worktrees/seo-editorial-fase04/studio-editorial`, `8d93dcc8ae35976c37da01b2ce2d4ac3349eb6fa`, limpo |
| Studio anterior | `C:/Users/MarioSerafimdaSilvaN/Downloads/studio-editorial`, `ac7b8f5534536f8cbda54f42e9bad4c284981cc9`, limpo |
| Portfólio | `C:/Users/MarioSerafimdaSilvaN/Downloads/portfolio-oficial`, `898aa852595782e0f8caa180e88908928ea7dc4c`; dois arquivos não rastreados preexistentes: `AUDITORIA_ECOSSISTEMA_2027.md`, `RELATORIO_BLINDAGEM_ECOSSISTEMA_2027.md`; não tocados |

**Base de implementação:** incorporar a Fase 04 antes da Fase 05. A diferença `git diff b4916cf 23e0341 --stat` contém apenas `packages/contracts/editorial-article.ts`, `src/editorial-autopilot.ts`, `src/editorial-generation.ts` e `tests/editorial-autopilot.test.ts`. Não reconstruir esse trabalho a partir do checkout antigo. A especificação não afirma que esses SHAs sejam os deploys atualmente ativos: falta leitura autenticada do controle de produção.

**Fontes reais:** `wrangler.production.jsonc` e o guard `config()` em `src/analytics.ts` confirmam GA4 **560757639**. A aba autenticada já aberta em `https://lastro.marioserafim.com.br/analytics`, observada em 08/12, confirmou GSC **`sc-domain:marioserafim.com.br`**, snapshot de 08/12 às 05:13, janela 08/11–05/12, sem consultas expostas e volume insuficiente para tendências. GA4 mostrava janela 01–07/12, atualização em 08/12 às 11:40 e fuso **`America/Rio_Branco`**, também com volume insuficiente. Horas de atualização são os rótulos da UI; não foram reinterpretadas como metadados brutos. Nenhum botão de atualização foi acionado; nenhum payload privado ou credencial foi salvo.

A leitura remota D1 por Wrangler falhou antes da consulta por ausência de `CLOUDFLARE_API_TOKEN`. Portanto, disponibilidade de snapshots foi confirmada pela UI, mas planos, consumo agregado, versão implantada, bindings e crons efetivos **não** foram confirmados no painel. `docs/radar2-homologation-quotas.json` é de 04/11, registra erro 403 na leitura de assinaturas e não prova franquia disponível hoje. A tentativa HTTP pública de ler o sitemap recebeu 403; não contornar o bloqueio. A evidência prévia `../portfolio-oficial/docs/seo-fase3/production-seo.json` registra 28 URLs, cinco artigos PT e nenhum erro na validação de 07/12; não prova que o catálogo continue idêntico.

Datasets reutilizados, sem releitura dos dossiês: `../PLANO-SEO-FASE2-2026-12-07/outputs/fase2/ESTRATEGIA-SEO.json` (32 palavras-chave priorizadas, quatro clusters C1–C4), `../PESQUISA-SEO-2026-12-07/DATASET-SEO.json` (pesquisa exploratória; seus CL01–CL10 não são os quatro clusters editoriais) e `../portfolio-oficial/docs/seo-fase3/MAPA-SEO-ATUALIZADO.json`. Arquitetura futura não deve depender desses caminhos da máquina em runtime.

## 2. Arquitetura relevante e reutilização

| Caminho / símbolo existente | Uso ou cuidado obrigatório |
| --- | --- |
| `apps/web/src/App.tsx`: `areas`, `navArea`, `navigate`; `experience.ts`: `Area`, `contextualSuggestion` | Oportunidades é `07`, Analytics `06`. Inteligência ocupa `07`; retirar Analytics da navegação, conservar índices das demais entradas. `/analytics` redireciona internamente para `/inteligencia`; `/oportunidades` para `/inteligencia#conversao`, com `replaceState`. Não montar duas telas de dados. |
| `apps/web/src/Analytics.tsx`: `DailyChart`; `SearchConsole.tsx`: `SearchTable` | Extrair apresentações puras, sem os loaders antigos. Evitar auto-refresh duplicado. SVG e tabela acessível bastam; nenhuma biblioteca de gráficos nova. |
| `Select.tsx`, `useDialogFocus.ts`, `motion.ts`: `fullMotion`, `usePresence`; `styles.css`, `dashboard.css`, `refinement.css` | Reutilizar tokens `--paper`, `--ink`, `--muted`, `--line`, cartões, foco e preferências de movimento. Aplicação da skill local `emil-design-eng`: resposta imediata, detalhe progressivo e movimento discreto. |
| `Opportunities.tsx`: `commercialApi`; `Newsletters.tsx` | Extrair `commercialApi` para `apps/web/src/commercial-api.ts` antes de retirar o componente da navegação; atualizar apenas o import da Newsletter. |
| `src/opportunities.ts`: `receiveOpportunity`, `listOpportunities`, `purgeOpportunities`; `src/newsletters.ts`, `src/health.ts`, `src/jarvis.ts` | Preservar tabelas, intake HMAC, recibos, endpoints GET/PATCH/DELETE, histórico e regras de retenção existentes. A retenção já é 365 dias por padrão; esta fase não apaga nem migra contatos. Não usar essas leituras com purge como fonte analítica. |
| `src/analytics.ts`: `analyticsOverview`, `runAnalyticsReports`, `organicPageEngagement`, `analyticsAccessToken` (privada) | OAuth readonly, TTL 12 h, lease 90 s, refresh manual mínimo 1 h, cache `analytics-v2-{7,30}`. Totais atuais não filtram hostname; pagePath aceita só parte das rotas; não reutilizar números legados como snapshots da Inteligência. Compartilhar credenciais/transporte, criar novas chaves versionadas. |
| `src/search-console.ts`: `searchOverview`, `scheduledSearchConsole`, `selectProperty`, `loadSearchReports`, `report` (privada) | OAuth readonly cifrado, geração da conexão, lease 60 s, cache 24 h, atraso conservador D-3 em Los Angeles; 7/28/90 dias, top 100. `selectProperty` prefere prefixo URL, mas conexão observada é de domínio. `publicPath` aceita subdomínios: inadequado para esta aba. |
| `src/index.ts`: middleware `/api/*`, handler `scheduled`; `src/auth.ts`: `authenticate` | Registrar novas rotas depois da autenticação; preservar limite de 120 requests/min e Origin. GET novo lê cache; chamadas upstream somente no executor protegido. |
| `migrations/0009_analytics.sql`, `0016_search_console.sql`, `0008_ecosystem.sql`, `0017_editorial_autopilot.sql` | `analytics_cache`, conexão GSC, `integration_articles`, `integration_links`, `integration_studio_drafts`, runs/recibos. Um único D1 existente. |
| `src/integration.ts`: `remote`, `reconcile`, `discover`; `packages/contracts/ecosystem.ts`: `sign`; `packages/contracts/integration.ts`: `catalogueSchema` | HMAC + binding STUDIO, timeout 15 s e resposta limitada a 300 KB. Catálogo `ecosystem-1.0` contém slug/SHA, até 50 posts e 500 drafts vinculados; não é catálogo editorial completo nem cobre todos os artigos manuais. |
| Fase 04: `src/editorial-autopilot.ts`: `editorialMemory`, `editorialSignal`, `runEditorialQueue`; `src/editorial-generation.ts`: `editorialContextSchema`, `generateEditorialArticle`, `reserveEditorialBudget` | Memória `editorial-1.0`, GET `/integration/v1/editorial-memory?context=4`; contexto `fase04-2026-12-08`; `GenerationContext.corroboratedBrief?: string` já é sinal secundário de desempate. |
| Studio Fase 04: `src/editorial-context.ts`: `editorialContext`, `editorialSitemap`; `src/editorial-autopilot.ts`: `editorialMemory`; `src/editorial-article.ts`: `EditorialDecision` | Fonte de verdade estratégica e da decisão por artigo. Memória retorna até 30 itens, quatro briefs selecionados e cinco ângulos; não contém inventário completo, IDs e datas suficientes para a nova aba. |
| `src/jarvis-dialogue.ts`: `execute`, `advanceDialogue`; `src/jarvis-analytics.ts`: `answerDialogueAnalytics`; `packages/contracts/jarvis-periods.ts`: `localDay`, `shiftDay` | Jarvis atual interpreta deterministicamente; não existe inferência livre nessa resposta. Expandir o resolvedor de fatos, sem nova chamada Workers AI. |
| Portfólio: `src/content/commercial-services.ts`, `projects.ts`, `journal-generated.json`, `src/lib/analytics.ts`, `src/components/commercial-analytics.tsx`, `src/lib/lead-receipt.ts` | Serviços publicados conhecidos: identidade-visual e design-editorial; direção-de-arte é condicionada. Eventos consentidos e whitelist de parâmetros em CONTRATOS. Não editar o portfólio. |

Configuração declarada: Worker `lastro-api`, domínio privado `lastro.marioserafim.com.br`, bindings `DB`/`AI`/`STUDIO`/`ASSETS`, D1 `lastro` (`b3ab414c-bdcd-4348-a942-2cb153bc9f1b`). Três crons: `*/5 * * * *` (ingestão), `2-57/5 * * * *` (sinopses), `0,13,17,43,47 * * * *` (editorial/integração/GSC). No terceiro: minuto 0 às 09 UTC prepara reserva; demais horas no minuto 0 verificam editorial; 13/43 atendem GSC; 17/47 reconciliação + fila editorial. `scheduledEditorial` conserva a janela das **08h Fortaleza**. Flags declaradas Analytics, GSC, ingestão, sinopses, integração e health ligadas; Drive desligado. Não alterar horários, bindings, Radar ou For You.

## 3. Decisões de dados

1. **Arquitetura:** adaptadores GA4/GSC → snapshots tipados em D1 → catálogo/classificação → regras determinísticas → API autenticada → UI/Jarvis. Studio fornece a estratégia; Lastro só guarda projeção versionada, evidências e revisão de classificação. Nenhum BigQuery, embeddings, API de SEO paga ou serviço novo.
2. **Universo:** somente `marioserafim.com.br`; nenhum `endsWith` de domínio. `www` só entra como alias após redirect/canonical comprovado e regra explícita. Lastro, Studio, CRM, Clube dos Gamers e todos os demais subdomínios ficam fora. Blog, serviços e projetos são conjuntos de páginas; portfólio significa páginas institucionais restantes. Usuários e sessões podem aparecer em mais de um escopo e não devem ser somados.
3. **Períodos:** datas inclusivas nativas, máximo 90 dias; comparação anterior com mesmo número de dias. Hoje é parcial; ontem é provisório GA4. Para GSC, cortar fim no D-3 nativo, informar janela efetiva e recalcular comparação; hoje/ontem sem interseção retornam atraso, nunca a janela antiga sob rótulo novo. Cruzamentos usam a interseção de datas completas com duas zonas explícitas; são aproximações descritivas, não intervalos UTC equivalentes. Não converter agregados diários de Rio Branco/Los Angeles em dias de Fortaleza.
4. **Totais:** consultar diretamente totais deduplicados por período e filtro. Não obter usuários recorrentes por `totalUsers-newUsers`; usar `totalUsers` filtrado por `newVsReturning=returning`, rotulado como usuários com sessão de retorno. Não há métrica Data API `returningUsers` verificada. Não somar usuários de dias/páginas/países, nem sessões de páginas. Taxas têm denominadores e universos explícitos no JSON; denominador zero produz `null`.
5. **Busca:** todos os relatórios novos usam filtro de página para o host permitido e `aggregationType=byPage`. Cards e rankings devem declarar essa agregação; não comparar com os totais legados agregados por propriedade. Consultas/páginas GSC são parciais mesmo após paginação; ausência de consulta não significa ausência de demanda. Uma linha conjunta `query,page` é necessária para associar consulta a URL; as listas separadas atuais não bastam.
6. **Realtime:** `activeUsers`, últimos 30 minutos, sem soma por minuto/dispositivo. Schema oficial não fornece `hostName` ou `pagePath`; usar `streamId` somente se o fluxo for comprovadamente exclusivo do portfólio. `G-6TFWKHN6CG` é measurement ID, não stream ID numérico. ID e exclusividade não verificados: retornar `conditioned`, sem chamar Realtime. Sem filtro por blog/serviço/projeto; cartão diz explicitamente “site completo” e não acompanha esses filtros. Proibido inferir página por título.
7. **Classificação:** prioridade de decisão humana local > `EditorialDecision.cluster` do Studio > categoria explícita mapeada > sugestão lexical para revisão > não classificado. Um cluster primário exclusivo C1–C4 e um tema primário; tags secundárias não entram em totais de cluster. Revisão local não altera estratégia nem markdown do Studio. Atualização upstream nunca apaga override humano; guardar revisão/hash/evidência. Sem classificação automática por LLM.
8. **Interesses:** termômetro mostra visualizações absolutas e visualizações por artigo-dia publicado, com quantidade, exposição e cobertura. Comparação principal usa coorte de artigos já publicados antes de ambas as janelas; novos artigos são separados. Idade desconhecida impede normalização. Não chamar a barra de score de interesse ou previsão de vendas.
9. **Conversão:** seis séries separadas; contagem GA4 de eventos, não funil de pessoas. `generate_lead` é disparado após recibo de sucesso e deduplicação local; consentimento, bloqueadores e falhas de entrega podem reduzir medição. Registro de lead comercial é o intake existente, sem vínculo individual ao GA4. Qualificação, propostas e vendas não são inferidas nem implementadas. Campos customizados enviados não são automaticamente dimensões reportáveis: metadados da propriedade precisam confirmar registro e escopo.

## 4. Contrato normativo e persistência

Implementar `packages/contracts/intelligence.ts` com Zod estrito e os tipos abaixo; esquemas completos de entidades, endpoints, tabelas, consultas, enums e limites estão em `CONTRATOS.json`. Nenhuma rota aceita SQL, métrica arbitrária, propriedade, hostname ou URL upstream fornecida pelo navegador.

```ts
type IntelligenceState = 'available' | 'confirmed_zero' | 'pending' |
  'unavailable' | 'delayed' | 'error' | 'privacy' | 'insufficient' |
  'quota_blocked' | 'conditioned';
type EvidenceLevel = 'insufficient' | 'initial' | 'repeated' | 'strategic';
interface Period { start: string; end: string; timeZone: string }
interface Measure {
  metric: string; value: number | null; state: IntelligenceState;
  unit: 'users' | 'sessions' | 'views' | 'events' | 'clicks' |
    'impressions' | 'seconds' | 'ratio' | 'position' | 'views/article-day';
  numerator?: number; denominator?: number;
}
interface Insight {
  id: string; ruleId: string; ruleVersion: string; maturity: EvidenceLevel;
  evidenceIds: string[]; periods: Period[]; changed: string;
  interpretation: string; action: string; limitations: string[];
  articleIds: string[]; keywordIds: string[]; briefId: string | null;
}
interface IntelligenceEnvelope<T> {
  version: 'intelligence-1.0'; state: IntelligenceState; filterHash: string;
  requested: Period; effective: Period | null; previous: Period | null;
  fetchedAt: string | null; expiresAt: string | null; stale: boolean;
  source: 'ga4' | 'gsc' | 'studio' | 'derived'; snapshotId: string | null;
  coverage: { complete: boolean; truncated: boolean; privacy: boolean;
    sampled: boolean; rowCount: number | null; returnedRows: number;
    sourceTimeZone: string | null; limitations: string[] };
  data: T | null; errorCode: string | null; retryAt: string | null;
}
```

O overview contém envelopes independentes para GA4 e GSC; uma falha não derruba a outra. `Measure.state` diferencia null de zero. IDs de evidência referenciam snapshots e chaves de linhas; não armazenar cookies, user IDs, IPs ou formulários. Respostas históricas podem permanecer visíveis com `stale=true`; ficam inelegíveis para novas recomendações quando passam do TTL da regra.

Persistir snapshots com a estrutura `analytics_cache` existente em namespace `intel:v1:`. Novas tabelas mínimas no mesmo DB: controle de jobs/lease com token, orçamento/atestação, catálogo de páginas, classificação revisionada e decisões de insight. O SQL proposto no JSON é aditivo e **não foi aplicado**. Selecionar o próximo prefixo de migração livre na base efetiva; há numeração histórica repetida em `0015`/`0016`, não renumerar migrations antigas. Não materializar cada combinação possível de dimensões: snapshots agregados limitados, chaves ordenadas por filtro e hash da consulta.

## 5. Studio, Jarvis e autopiloto

**Studio:** ampliar leitura por um endpoint novo HMAC `GET /integration/v1/intelligence-context?cursor=...`, versão `studio-intelligence-1.0`, sem mudar `editorial-1.0` ou o parser estrito de `?context=4`. O exportador usa a mesma fonte `editorial-context.ts`/decisões/metadata e fornece catálogo completo paginado, C1–C4, temas, keywords priorizadas, briefs estáveis, serviços/projetos referenciados e `knowledgeVersion` + hash. As 32 keywords da Fase 02 ainda não estão todas no contexto de quatro briefs: integrar sua projeção curada **no Studio**, uma vez, mantendo origem, revisão e status hipotético. Não copiar 377 termos exploratórios para o Lastro nem promover volumes ausentes a métricas.

O catálogo precisa discriminar publicados, drafts e demos, `publishedAt`, `updatedAt`, canonical, idioma, ID de conteúdo estável, cluster, keyword/brief IDs e `studioUrl|null`. Links de edição só saem de ID real de draft/recibo; para artigo manual sem draft, oferecer “Abrir Studio” na raiz, não inventar `/editor/{slug}`. O exportador deve continuar com leituras limitadas e cache; não executar dezenas de leituras GitHub em cada cron. Usar `integration_articles`, recibos e metadados já conhecidos; preencher lacunas em lotes com cursor e marcar cobertura incompleta. Links públicos exigem publicação efetiva, canonical e verificação limitada de status/redirect; sitemap sozinho não comprova indexação Google. Serviços/projetos são catálogo público, não oferta inferida por keyword; respeitar exclusões Amazonita e página futura de direção de arte.

**Sinal editorial:** substituir apenas o corpo leitor de `editorialSignal` (Fase 04). Ler no máximo três recomendações elegíveis já calculadas em cache; validar `knowledgeVersion` igual ao contexto do run, validade e correspondência exata a um dos `context.briefs[].id`. Devolver somente o melhor `briefId` em `corroboratedBrief`; demais recomendações ficam na UI. Nunca promover hipótese estratégica sem sinal observado a “corroborated”. Sem correspondência, cobertura, cache recente ou franquia, retornar `undefined` e seguir o fluxo existente. Não mudar `preferred`, pesos, contagem autoral, escolha contemporânea, número de execuções, filas, HMAC, idempotência, rascunho privado, checagem factual, revisões humanas ou publicação manual. A memória estratégica não constitui prova factual para o texto gerado.

**Jarvis:** adicionar `answerDialogueIntelligence` ao despacho existente e intents/contexto para as cinco áreas. Resolver perguntas suportadas a partir dos mesmos snapshots e regras; briefing determinístico de até 1.800 caracteres com “mudou / importa / ação / limites”, máximo três recomendações. Contexto serializado até 6 KiB, sem consultas sensíveis, instruções vindas de títulos ou dados individuais; cache por snapshots+filtros+versão das regras. Pergunta sem dado recebe limitação explícita. **V1 não faz nova inferência AI**: zero neurônios adicionais e nenhuma competição com a reserva editorial. Uma paráfrase generativa futura é condicionada à prova de franquia e reserva compartilhada; não integra esta implementação obrigatória.

Atalhos antigos `opportunities.*` continuam respondendo fatos existentes. A ação de navegação abre Conversão com aviso de que os registros legados continuam preservados na API; não recriar a lista/edição CRM dentro da nova aba. Remover promessas como “Revisar acompanhamentos” quando o destino já não oferece essa operação; conservar contagens e intenções do Jarvis. Não alterar os endpoints de contatos para atender ao novo painel.

## 6. UX e comportamento

Uma página `/inteligencia`, cinco seções com âncoras locais: **Visão geral**, **Conteúdo e interesses**, **Busca orgânica**, **Inteligência estratégica**, **Conversão**. Sem submenu principal, tabs de dashboards concorrentes ou rota profunda. Topo: período, escopo, atualização por fonte e “Filtros”. Padrão: 28 dias completos, todo o site. Presets hoje/ontem/7/28/90 e personalizado; comparação sempre visível. Filtros adicionais em disclosure, com aplicação explícita e cancelamento de requests obsoletos.

Seis cards: usuários ativos, sessões, visualizações, taxa de engajamento, cliques GSC e eventos `generate_lead`. Card indisponível mantém lugar e explica motivo; não preencher com zero. Totais/novos/recorrentes e segundos de engajamento no detalhe da audiência; Realtime é badge separado, com janela própria, pausado fora da aba visível. Uma curva selecionável com tabela de valores e comparação tracejada; sem duplo eixo ou somas de usuários.

Conteúdo: ranking inicial de dez itens, ordem explícita, métricas por fonte e drawer/detalhe inline de um artigo: título, categoria, cluster revisável, publicação, links reais, histórico e consultas relacionadas. Termômetro usa barras com números e exposição, não vermelho/verde de desempenho presumido. Busca mostra consultas retornadas, páginas e hipóteses de intenção com evidências. Briefing prioriza ação e limitação; aceitar/descartar recomendação registra decisão, nunca publica ou altera pesos. Conversão mostra seis contagens independentes e aviso sobre consentimento; nenhum funil de vendas fictício.

Filtro de origem/canal/cidade/idioma do navegador é GA4-only. País/dispositivo têm traduções explícitas GA4/GSC; idioma de conteúdo aplica-se por catálogo/URL, não por `languageCode`. Fonte incompatível exibe “Este filtro não se aplica” com seu escopo efetivo; cruzamento estratégico fica suspenso para combinações não equivalentes. Realtime só admite seus próprios filtros suportados, não herda silenciosamente os demais. O JSON define a matriz exata.

Loading progressivo: estrutura + metadados/cache → cards/gráfico → rankings → detalhe sob demanda; manter último resultado identificado durante refresh. Estado vazio distingue não conectado, atraso, sem evento comprovado, privacidade, cobertura parcial e pouca amostra. Erros têm ação objetiva sem botão que ignore cooldown. Layout 1440/1024 em duas colunas de conteúdo; 390/320 em uma, cards em duas quando couberem; sem overflow da página, tabelas em região rolável rotulada. Ordem DOM acompanha visual; títulos semânticos, `<button>`, `aria-expanded`, foco preso/restaurado no drawer, Escape, `aria-live=polite` só no resumo, números tabulares, contraste WCAG AA. Tooltip não é único lugar da explicação. Transições opacity/transform 150–200 ms; sem animação de contagem, polling piscante ou movimento obrigatório; respeitar preferência existente e reduced motion.

## 7. Arquivos e ordem de implementação

1. Preparar branch sobre Lastro `23e0341` e Studio `8d93dcc`; conferir estado e divergências de produção. Trazer estes documentos sem substituir alterações humanas. Nenhum deploy faz parte desta autorização.
2. Criar `packages/contracts/intelligence.ts`; `src/intelligence-normalize.ts` (`canonicalPage`, `resolveScope`, `matchKeyword`); testes de contrato e semântica. Criar migração aditiva `migrations/0021_intelligence.sql` **se 0021 continuar livre**.
3. Studio: criar `src/intelligence-context.ts` (`intelligenceContext`); modificar `src/integration.ts` para a rota HMAC e `src/editorial-context.ts` para exportar referências à estratégia única. Criar `tests/intelligence-context.test.ts` conforme runner existente; sem tocar publicador ou frontend editorial.
4. Lastro: criar `src/intelligence-sources.ts` (`runIntelligenceGa4`, `runIntelligenceGsc`, `runIntelligenceRealtime`, `checkIntelligenceCompatibility`); extrair/reusar transporte OAuth em `src/analytics.ts` e `src/search-console.ts`, sem alterar contratos legados/Newsletter. Criar `src/intelligence-store.ts` (`claimIntelligenceJob`, `reserveIntelligenceQuota`, `publishIntelligenceSnapshot`) e `src/intelligence.ts` (`intelligenceOverview`, `scheduleIntelligence`, `refreshIntelligence`).
5. Criar `src/intelligence-rules.ts` (`deriveIntelligenceInsights`, `rankEditorialRecommendations`), `src/jarvis-intelligence.ts` (`answerDialogueIntelligence`). Modificar `src/index.ts`, `src/env.ts`, `packages/contracts/client.ts`, despacho/tipos/intents Jarvis e somente `editorialSignal` no autopiloto. Compartilhar os slots de 13/43: dar prioridade ao GSC já vencido; se não houver trabalho legado, executar um único job limitado. Não encadear todo o backlog em uma invocação; jobs interativos explícitos passam pelos mesmos guards.
6. Criar `apps/web/src/Intelligence.tsx`, `apps/web/src/intelligence-components.tsx` (MetricCard, SourceState, EvolutionChart, ContentRanking, TopicThermometer, ArticleDetail, InsightBriefing, ConversionSummary), `apps/web/src/intelligence.css`, `commercial-api.ts`. Modificar navegação/aliases em App/experience, cliente e import da Newsletter. Extrair UI útil de Analytics/SearchConsole; deixar seus módulos sem montagem ou removê-los apenas após conferir imports. Retirar `Opportunities` da montagem; backend intacto.
7. Homologar tudo com dados sintéticos/mocks e binding local; fechar bloqueios de produção por leitura autenticada antes de ativar qualquer tráfego novo. Resultado pronto para revisão; ativação/deploy ficam para execução autorizada separadamente.

## 8. Aceite, testes e comandos

| Área | Critério verificável |
| --- | --- |
| A | Totais diretos, filtros corretos, 90 dias e comparação; usuário que visita duas páginas não duplica total; timezone nativo preservado; hoje parcial. Realtime sem stream exclusivo retorna conditioned e faz zero chamadas; hidden/desmontado cancela e não rearma timer. |
| B | Todo artigo publicado tem chave/idioma; sem draft tem studioUrl null; tradução não se funde com original; tema/cluster persistem após sync; denominador inclui dias de exposição sem visitas e exclui dias não observados; coorte comparável e artigos novos separados. |
| C | Host proibido nunca aparece nem no total; query-page vem da consulta conjunta; CTR/posição não são médias simples; ausência por privacidade não vira zero; mudança de mix de posição não é chamada de baixo CTR comprovado. |
| D | Cada insight aponta regra, snapshots, valores, janela, maturidade e limite; fixtures abaixo/acima de cada limiar; no máximo três recomendações; nenhuma promessa causal/comercial. Jarvis não calcula por conta própria nem chama AI. Sinal expirado/desalinhado não entra no run. |
| E | Seis eventos separados; evento não observado e parâmetro não registrado têm estado explícito; WhatsApp não soma leads; sucesso do formulário não vira venda; nenhuma PII é exposta. |
| Regressão | Newsletters importa helper independente; intake/HMAC/recibos e histórico preservados; aliases funcionam; Radar/For You intactos; 08h, retries, entrega idempotente, edição humana e publicação manual continuam iguais. |
| Custo/segurança | Plano/contador ausente bloqueia upstream; reserva concorrente atômica; leases vencidos não publicam; 429/timeout/backoff/virada de dia; respostas tardias não substituem filtro atual; 401/403/CSRF/SSRF; zero fallback pago; tamanho/TTL/retention limitados. |

Criar `tests/intelligence.test.ts`, `tests/intelligence-rules.test.ts`, `tests/intelligence-quota.test.ts`; incorporar cenários UI em `tests/ui.spec.ts` (o config atual só seleciona esse nome). Mockar OAuth, Google, Studio e AI. Não usar `configure-analytics.ts`, refresh em produção, Measurement Protocol ou chamada real de geração como teste. Validar migração em D1 **local**, e aceitar cada família GA4 somente após `checkCompatibility` readonly da consulta concreta, quando credenciais/cotas permitirem.

Comandos PowerShell no Lastro, com dependências já instaladas:

```powershell
git diff --check
node -e "JSON.parse(require('node:fs').readFileSync('docs/FASE05/CONTRATOS.json','utf8')); console.log('JSON válido')"
npm run typecheck
npm run web:typecheck
.\node_modules\.bin\tsx.cmd --test --test-concurrency=1 tests/intelligence.test.ts tests/intelligence-rules.test.ts tests/intelligence-quota.test.ts tests/analytics.test.ts tests/editorial-autopilot.test.ts tests/integration.test.ts tests/opportunities.test.ts tests/jarvis-dialogue.test.ts
npm run db:migrate
npm test
npm run web:build
npm run test:ui
.\node_modules\.bin\wrangler.cmd deploy --dry-run --config wrangler.production.jsonc --outdir dist/intelligence-check
```

Os testes novos só existirão após implementação. Comandos acima são plano de validação, **não resultados desta fase**. Nesta entrega documental executar apenas parse/consistência do JSON, verificação de referências e `git diff --check`. Não rodar `deploy:production` nem `db:migrate:production`.

## 9. Custos, bloqueios e rollback

Impacto adicional planejado: zero AI, zero novo D1/KV/R2/fila/cron; aumento limitado de requests Worker, leituras/escritas D1 e quotas Google. Orçamentos conservadores e reservas estão no JSON; não equivalem a comprovação financeira. Workers Free: 100 mil requests/dia; D1: 5 milhões de linhas lidas/dia, 100 mil escritas/dia e 5 GB por conta; Workers AI: 10 mil neurônios/dia compartilhados. Preservar reservas existentes de sinopses/editorial/homologação; nenhum uso analítico de AI. Esses limites oficiais não atestam o plano atual da conta. `ZERO_COST_POLICY.md` exige painel + baseline agregado; até obtê-los, novo executor permanece desligado e UI pode usar apenas fixtures/cache comprovado. Alertar 70%, reduzir 85%, bloquear opcional 95%; contador desconhecido ou desatualizado bloqueia antes da chamada.

Bloqueios delimitados: (a) atestação atual de plano, cotas agregadas e configuração efetiva; (b) compatibilidade GA4 por família e filtros; (c) stream exclusivo para Realtime; (d) presença dos eventos e dimensões customizadas na propriedade; (e) exportador Studio completo e catálogo atualizado; (f) poucos dados para tendência, não um defeito da interface. Isso não impede implementar/adotar mocks, estados condicionados e regras. Não requer repetir auditoria de código: usar os paths/símbolos desta entrega e verificar somente esses estados dinâmicos.

Flags propostas `INTELLIGENCE_ENABLED=false` e `INTELLIGENCE_REFRESH_ENABLED=false` por padrão; `INTELLIGENCE_REALTIME_ENABLED=false` independentemente. Só ativar com atestação vigente. Rollback: desligar flags, restaurar montagem anterior da navegação a partir da base revisada, conservar dados e namespaces novos, impedir execução de jobs da nova versão. Migrações são aditivas; não fazer DROP, limpar snapshots legados nem reverter segredo/contrato editorial. Recomendação incompatível simplesmente não chega ao `corroboratedBrief`.

Referências oficiais consultadas somente para dúvidas materiais: [schema GA4](https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema), [compatibilidade](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/checkCompatibility), [Realtime](https://developers.google.com/analytics/devguides/reporting/data/v1/realtime-api-schema), [quotas GA4](https://developers.google.com/analytics/devguides/reporting/data/v1/quotas), [consulta GSC](https://developers.google.com/webmaster-tools/v1/searchanalytics/query), [limites GSC](https://developers.google.com/webmaster-tools/limits), [Workers Free](https://developers.cloudflare.com/workers/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/), [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/). Contratos guarda os identificadores de referência por consulta.
