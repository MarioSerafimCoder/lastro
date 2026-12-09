# Dicionário de métricas implementadas

Os contratos normativos completos permanecem em [CONTRATOS.json](CONTRATOS.json). Este resumo descreve apenas os indicadores efetivamente disponíveis no código da Fase 05 e explicita o que depende de comprovação.

## GA4 — propriedade 560757639

Filtro obrigatório em todos os relatórios atuais: `hostName EXACT marioserafim.com.br`. Datas e fuso reportado pela propriedade (`America/Rio_Branco`) são preservados. A allowlist de templates não substitui `checkCompatibility` da API.

| Indicador | Consulta / fórmula | Unidade e interpretação | Estado/limite |
|---|---|---|---|
| Usuários ativos | `ga_overview.activeUsers`, total direto da janela | usuários estimados na janela | Não somar por dia ou página. |
| Sessões | `ga_overview.sessions` | sessões GA4 | Não é pessoa única. Base para R01 apenas em 7 dias completos. |
| Visualizações | `ga_overview.screenPageViews` | page views do host | Não equivale a visitantes. |
| Engajamento | `engagementRate` do relatório | razão GA4 entre sessões engajadas e sessões | Não combinar grupos incompatíveis nem chamar de tempo de leitura. |
| Cliques orgânicos | linhas `gsc_pages`, soma dos cliques retornados por página | cliques Search Console por URL do host | Não usar como contagem de visitantes GA4. Cobertura GSC é parcial. |
| Eventos | `eventCount` para os seis nomes da tabela abaixo | ocorrências agregadas por evento | Exige presença/compatibilidade no GA4; não identifica pessoas. |

`totalUsers`, `newUsers`, `engagedSessions` e `userEngagementDuration` podem constar dos templates, mas não são todos indicadores operacionais da tela. Sua leitura permanece condicionada a compatibilidade GA4. Dimensões de origem/canal/localização/dispositivo e Realtime ainda não estão implementadas como métricas elegíveis.

## Search Console — `sc-domain:marioserafim.com.br`

As consultas usam `aggregationType=byPage`, regex ancorada a `https://marioserafim.com.br/`, agrupamentos por página, query e query–página, limites de resposta de 250 linhas. A janela é identificada no fuso de origem (`America/Los_Angeles`) e encerra em D−3 para respeitar atraso. Ausência de query não significa ausência de demanda.

| Métrica | Fórmula | Unidade e interpretação | Limite |
|---|---|---|---|
| Cliques | soma do campo `clicks` das linhas retornadas | cliques de busca orgânica | Não corresponde a sessões/usuários. |
| Impressões | soma do campo `impressions` | aparições retornadas pelo GSC | Consultas podem ser omitidas por privacidade. |
| CTR | cliques ÷ impressões | razão; `null` quando impressões são zero | Calcular dentro do mesmo agrupamento e filtros. |
| Posição média | posição ponderada por impressões, quando usada | média reportada pelo GSC | Não descreve a distribuição da SERP. |

## Eventos comerciais

| Evento | Indicador observado | Interpretação segura |
|---|---|---|
| `service_view` | `eventCount`, dias distintos | Eventos GA4 observados, não pessoas interessadas. |
| `contact_click` | `eventCount`, dias distintos | Cliques observados, não contatos recebidos. |
| `whatsapp_click` | `eventCount`, dias distintos | Clique não equivale a conversa ou lead. |
| `form_start` | `eventCount`, dias distintos | Início medido, não envio. |
| `generate_lead` | `eventCount` | Nome do evento GA4; contagem não verifica recibo, pessoa, qualificação ou venda. |
| `blog_to_service` | `eventCount`, dias distintos | Navegação medida, não atribuição individual. |

A instrumentação desses eventos não foi adicionada. O painel só poderá mostrar valores recebidos pelo GA4 e deve manter `pending`, `conditioned` ou indisponível quando não houver cobertura suficiente.

## Comparações e regras elegíveis

- Variação absoluta = atual − anterior. Variação relativa = (atual − anterior) ÷ anterior; se a base anterior é zero, retorna `null` e não se inventa porcentagem.
- Sessões GA4 e impressões GSC são comparadas separadamente, com períodos/fusos da própria fonte.
- **R01 inicial:** janela de 7 dias completos contra os 7 anteriores; GA4 exige base ≥50, aumento ≥20 e relativo ≥25%; GSC exige base ≥100, aumento ≥50 e relativo ≥25%. Não implica causa nem maturidade repetida.
- **R06 inicial:** janela de 28 dias. Os cinco eventos de interação exigem ≥5 ocorrências em ≥2 dias; `generate_lead` exige ≥1 ocorrência observada. Essa regra não valida recibos nem vendas.
- CTR e posição têm funções utilitárias para cálculos válidos, mas as regras R03/R04/R09 de diagnóstico ainda não estão elegíveis.
- Até três insights elegíveis podem ser exibidos. R02–R05 e R07–R09 permanecem condicionadas à cobertura/catálogos ausentes.

## Estados

`pending` = ainda não coletado; `conditioned` = falta requisito de escopo, metadado ou compatibilidade; `quota_blocked` = franquia não atestada ou bloqueada; `unavailable`/`error` = falha da fonte/contrato; `delayed` = janela ainda não terminou; `privacy`/`insufficient` = limitação ou cobertura inadequada; `confirmed_zero` = fonte elegível retornou zero linhas válidas; `available` = dado validado presente. Zero só é exibido quando a origem confirma a janela sem linhas.
