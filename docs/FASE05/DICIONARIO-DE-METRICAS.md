# Dicionário de métricas da Inteligência

Estado da implementação local em 09/12/2026. Os nomes e limiares seguem [CONTRATOS.json](CONTRATOS.json). Um valor só é exibido quando vem de snapshot validado; ausência, cobertura parcial, privacidade, atraso e zero confirmado são estados distintos.

## GA4

Propriedade configurada: 560757639. Filtro hostName exato: marioserafim.com.br. Fuso de origem: America/Rio_Branco. Cada combinação de dimensão, métrica e filtro passa por properties.checkCompatibility antes de runReport quando o cache de compatibilidade de 24 horas não está válido. O gate local reserva antes de OAuth e rede.

| Métrica | Campo/consulta | Unidade e cálculo | Limite |
|---|---|---|---|
| Usuários ativos | ga_overview.activeUsers | Total direto da janela. | Não somar usuários por página ou dia. |
| Sessões | ga_overview.sessions | Total de sessões na janela. | Não equivale a pessoas únicas. R01 compara somente janela GA4 nativa de 7 dias. |
| Visualizações | ga_overview.screenPageViews | Page views do host filtrado. | Não equivale a visitantes. |
| Engajamento | ga_overview.engagementRate | Taxa retornada pelo GA4. | Não é tempo de leitura. |
| Visualizações de página | ga_pages.screenPageViews | Total por hostName e pagePath. | A associação com artigo exige URL canonical publicada e verificada no Studio. |
| Usuários ativos por página | ga_pages.activeUsers | Valor direto por página. | Não somar linhas para estimar pessoas únicas do site. |
| Visualizações por artigo e dia | ga_article_daily.screenPageViews | Observações diárias por host e pagePath. | Exige 28 dias completos e catálogo verificável para uma coorte. |
| Eventos | ga_events.eventCount e ga_event_daily.eventCount | Contagem total e dias com ocorrência para seis eventos. | Contagem não identifica pessoas nem comprova recibo, intenção, venda ou atribuição. |

A verificação GA4 cobre as dimensões e métricas realmente usadas nos templates. Nenhuma dimensão customizada foi adicionada. A compatibilidade do template não verifica se seis eventos externos estão registrados ou chegando à propriedade. Registro de eventos e stream Realtime não foram consultados.

## Search Console

Propriedade configurada em `sc-domain:marioserafim.com.br`. O filtro é ancorado ao domínio público e usa o fuso `America/Los_Angeles`. A janela encerra em D-3. A requisição usa `aggregationType: auto` com filtro de página e o adaptador aceita apenas a resposta confirmada como `byPage`. O relatório total é limitado a uma linha. Os demais usam até 250 linhas.

| Métrica | Campo | Unidade e cálculo | Limite |
|---|---|---|---|
| Cliques | clicks | Cliques orgânicos retornados. | Não equivale a sessão GA4. |
| Impressões | impressions | Impressões retornadas por página/consulta. | Query pode ser omitida; ausência não significa demanda zero. |
| CTR | clicks / impressions | Razão calculada dentro da linha e do mesmo agrupamento; null se denominador zero. | Não comparar agrupamentos com filtros diferentes. |
| Posição média | position | Média reportada na linha. | Não representa distribuição de resultados. Reagrupamento só usa média ponderada por impressões. |

Os templates usados são gsc_pages, gsc_queries, gsc_query_page, gsc_query_daily e gsc_query_page_stratified. Cobertura query permanece explicitamente parcial mesmo abaixo do limite de linhas. Uma resposta que chega a 250 linhas é truncada e fica insuficiente. A API também não garante que todas as linhas disponíveis sejam retornadas, conforme a documentação de [Search Analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query).

## Recortes de audiência

| Recorte | Consulta | Interpretação |
|---|---|---|
| Usuários novos | `ga_overview.newUsers` | Total direto da janela. |
| Usuários recorrentes | `ga_returning.totalUsers` com `newVsReturning=returning` | Um usuário pode estar nos dois grupos durante o mesmo período. |
| Origem e canal | `ga_acquisition` | Dimensões de sessão para origem/mídia e canal padrão. |
| Países e cidades | `ga_country`, `ga_city` | Dimensões agregadas. Cidades com menos de cinco usuários ativos ficam fora da interface. |
| Dispositivos | `ga_device` | Categorias agregadas de dispositivo. |
| Páginas de entrada | `ga_landing` | Primeira página visualizada na sessão. Exibição limitada a URLs públicas reconhecidas. |
| Idioma do navegador | `ga_browser_language` | Idioma configurado no navegador. |

Cada recorte exibe até 20 grupos e informa cobertura parcial. Usuários ativos por grupo são métricas diretas do GA4. Consultar um recorte lê seu snapshot e solicitar atualização enfileira uma única consulta sob o controle de cota existente.

## Eventos comerciais

| Evento | O que é contado | O que não prova |
|---|---|---|
| service_view | Ocorrências do evento; dias distintos para mínimos. | Pessoas únicas ou intenção de compra. |
| contact_click | Ocorrências do evento; dias distintos para mínimos. | Contato recebido ou lead. |
| whatsapp_click | Ocorrências do evento; dias distintos para mínimos. | Conversa iniciada ou venda. |
| form_start | Ocorrências do evento; dias distintos para mínimos. | Formulário enviado. |
| generate_lead | Ocorrências agregadas de GA4. | Recibo, pessoa, qualificação, proposta ou venda. |
| blog_to_service | Ocorrências do evento; dias distintos para mínimos. | Atribuição individual ou causalidade. |

Os seis nomes existem no código de instrumentação atual do Portfolio. A implementação não foi duplicada nesta fase. Os eventos dependem de consentimento analítico existente e não enviam campos de formulário, email ou telefone. A propriedade 560757639 não foi consultada para confirmar o registro ou recebimento; por isso os valores externos permanecem condicionados. O sinal generate_lead não é associado a recibos pela camada GA4.

## Regras e fórmulas

A variação absoluta é atual menos anterior. A variação relativa é (atual - anterior) / anterior; com base anterior zero, percentual é null. Períodos GA4 e GSC permanecem separados por fonte e fuso.

| Regra | Unidade e limiar | Nota de interpretação |
|---|---|---|
| R01 sessões GA4 | Base ≥50, aumento ≥20 e ≥25%; janela de 7 dias completos. | Inicial com um par; repetida somente após segundo par independente que também atenda ao limiar. |
| R01 impressões GSC | Base ≥100, aumento ≥50 e ≥25%; janela de 7 dias completos. | Separado de sessões e sujeito a omissões de consulta. |
| R02 interesse temático | 28 dias/4 semanas, artigo publicado antes da janela, ≥3 artigos, ≥42 artigo-dias, ≥30 views e ≥10 views em três semanas. | Tema primário consistente; repetição usa a mesma coorte no período anterior. |
| R03 query emergente | Query exata ou alias curado para serviço publicado; ≥50 impressões em duas semanas. | Se houver base observada, atual ≥2x anterior, base ≥20 e aumento ≥30. Sem base, newly_observed, sem percentual ou alegação de primeira ocorrência real. |
| R04 CTR relativamente baixo | Alvo ≥200 impressões; ≥5 pares comparáveis com ≥100 cada e ≥2.000 somadas; alvo até metade do CTR ponderado dos pares. | Mesmo device, país, intenção, marca e bucket 1-3/4-10/11-20. Bucket estável e posição varia no máximo 2. |
| R05 aprofundamento | Artigo com idade ≥28 dias, ≥50 views, ≥10 active users, consulta relacionada ≥50 impressões e cluster conhecido. | Catálogo, briefs, subtemas e ângulos recentes precisam estar cobertos. Sem query, hipótese estratégica sem alegar demanda. |
| R06 comercial | Cada um dos cinco eventos de interação: ≥5 ocorrências em ≥2 dias. | generate_lead requer ao menos um recibo real confirmado. Contagem sozinha é insuficiente. |
| R07 lacuna editorial | Catálogo completo, keyword P1/P2 e grupo de intenção, sem artigo publicado com a intenção; drafts e reservas conferidos. | Destino publicado precisa estar verificado. Sem volume observado, a ideia é hipótese estratégica. |
| R08 possível atualização | updatedAt confiável há ≥180 dias e duas quedas repetidas em comparações 28v28 não sobrepostas. | Base ≥100 views ou ≥200 impressões; queda ≥30 views ou ≥60 impressões e ≥30% em cada par. Mesma coorte/classificação e sem migração. |
| R09 conflito de intenção | ≥2 URLs canônicas e mesmo idioma/intenção, ≥50 impressões por URL e ≥200 somadas. | Hipótese para revisão humana; não diagnostica canibalização automaticamente. |

## Estado das regras em execução

R01 e partes de R06 podem aparecer somente quando os snapshots requeridos forem compatíveis, completos e atuais. R02-R09 estão implementadas, mas permanecem sem insight elegível até existir prova de canonical, catálogo, intenção, idioma, status de publicação, reservas e cobertura que cada contrato exige.

A Fase 02 fornece 32 IDs, status e frases. Volume, KD, tendência e aliases ficam ausentes. `plannedPath` informa o destino estratégico. O catálogo reaproveita a comprovação de publicação em português registrada pela integração Studio quando o slug, a revisão SHA e a URL coincidem. Cada brief interno tem um ID estável de ângulo, reaproveitado no histórico de recibos. Os grupos de intenção só são atribuídos por igualdade normalizada exata entre uma keyword da estratégia e a keyword do brief ou do recibo. Os subtemas e as lacunas do histórico ainda exigem revisão editorial.

pending indica que falta coleta; conditioned, que falta prova ou requisito de escopo; quota_blocked, que o gate não encontrou franquia atestada; delayed, que os dados não chegaram à janela segura; privacy, que a fonte aplicou limitação de privacidade; insufficient, que há dados mas a cobertura não atinge o contrato; confirmed_zero, que a fonte confirmou nenhuma linha na janela elegível; available, que a leitura passou os controles.
