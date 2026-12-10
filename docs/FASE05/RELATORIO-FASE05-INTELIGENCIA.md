# Fase 05C - Lastro Digital Intelligence Hub

**Estado em 09/12/2026: implementação local avançada; fase ainda parcial e operação externa bloqueada.**

As regras determinísticas R01-R09, os contratos de evidência, a projeção editorial e os fluxos de revisão foram implementados nos worktrees existentes. A aba consome somente snapshots em cache; não faz chamadas diretas às fontes. A ausência de comprovação externa mantém as coletas bloqueadas pelo gate de orçamento e impede declarar a Fase 05 concluída.

## Alterações

- R01 conserva as comparações separadas por fonte e agora consegue comprovar maturidade repetida com dois pares independentes de janelas de 7 dias. R02-R05 e R07-R09 têm algoritmos, integração com snapshots em cache, regras de elegibilidade e testes dos limiares.
- Cada insight inclui IDs de snapshots, chaves de linhas, valores e denominadores, períodos e fusos, filtros, cobertura e versão da estratégia. A tela expande esses dados.
- R06 continua tratando eventos como contagens. Uma ocorrência de generate_lead só pode gerar recomendação se houver recibo confirmado associado; essa associação não está disponível no snapshot GA4, então o indicador permanece condicionado.
- As decisões e classificações humanas usam revisão CAS. A tela lê a revisão atual, registra a decisão e atualiza o estado após a resposta.
- A lista e o ranking de conteúdo associam métricas GA4 somente a canonical e URL exatos, verificados no catálogo. O termômetro só exibe coortes R02 elegíveis.
- A projeção Studio contém 32 keywords da fonte autoritativa da Fase 02, 16 briefs internos com seus ângulos e clusters C1-C4. O hash SHA-256 da fonte fica na projeção e invalida o cache antigo. Paginação tem cursor vinculado ao hash e à revisão editorial; a cobertura marca truncamento e páginas ausentes.
- O catálogo ainda é apenas o conteúdo do blog e drafts conhecidos pelo Studio. Não contém inventário completo das páginas estáticas de serviço nem de reservas. canonicalUrl e pageKey continuam nulos, sem aproximação de rotas.
- O adaptador GA4 chama properties.checkCompatibility com as mesmas dimensões, métricas e filtro do relatório que será executado. Respostas desconhecidas ou incompatíveis falham fechadas. A resposta compatível tem cache de 24 horas.
- A consulta usa apenas dimensões padrão. Nenhuma dimensão ou parâmetro customizado novo foi adicionado.
- Realtime continua condicionado: não há stream exclusivo e verificável para este painel.

A compatibilidade é validada para cada combinação usada em runReport, conforme a [documentação da API GA4](https://developers.google.com/analytics/devguides/reporting/data/v1/rest/v1beta/properties/checkCompatibility). As consultas Search Console são tratadas como parciais; a API não garante que todas as linhas estejam disponíveis, conforme a [documentação Search Analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query).

## Elegibilidade real e limites

| Regra | Implementação | Estado com os dados comprovados neste checkout |
|---|---|---|
| R01 | Sessões GA4 e impressões GSC separadas, base, delta e variação relativa; repetição exige segundo par independente. | Condicionada aos snapshots e à janela nativa de 7 dias. |
| R02 | Coorte anterior à janela, 3 artigos, 42 artigo-dias, 30 visualizações e 10 visualizações em pelo menos 3 semanas. | Sem canonical e tema primário verificáveis; não há artigos elegíveis. |
| R03 | Query por página, quatro semanas e 50 impressões em pelo menos duas; comparação anterior e estado newly_observed sem percentual quando falta base. | As 32 keywords não têm aliases; plannedPath é intenção de destino. Falta catálogo que confirme serviço publicado e canonical. |
| R04 | Mesmo device, país, intenção, marca e bucket; alvo ≥200 impressões, 5 pares ≥100, pares ≥2.000 e posição estável em até 2. | Não elegível. O relatório GSC de consulta é parcial e marca não é classificada; os pares não passam por cobertura completa. |
| R05 | Artigo com 28 dias, 50 visualizações, 10 usuários, consulta relacionada e brief/ângulo distinto; hipótese sem consulta somente com catálogo completo. | Canonical e grupos de intenção ausentes; ângulos recentes não são completos. |
| R06 | Cinco eventos de interação com ≥5 ocorrências em ≥2 dias. | Contagens separadas. generate_lead não é ligado a recibo; não há afirmações sobre pessoa, qualificação, proposta ou venda. |
| R07 | Keyword P1/P2, intenção, ausência de artigo e revisão de drafts/reservas e destino publicado. | Bloqueada: catálogo de páginas e reservas incompleto; destinos publicados não verificados. |
| R08 | updatedAt confiável com 180 dias, quedas mínimas em duas comparações 28v28 não sobrepostas, mesma coorte/classificação e sem migração. | updatedAt público verificável, canonical e histórico de classificação não disponíveis. |
| R09 | Query em ao menos duas URLs canônicas da mesma intenção e idioma, ≥50 impressões por URL e ≥200 no total. | Bloqueada por cobertura parcial GSC, catálogo canônico, idiomas e intenções não confirmados. |

Um resultado que não aparece significa falta de requisito, não zero. O Search Console pode omitir queries por privacidade e cobertura. Nenhum crescimento observado prova causalidade. Volume, KD, tendência e aliases ausentes na fonte Fase 02 permanecem null ou vazios. Os 32 termos mantêm seus IDs e status originais; os grupos de intenção calculados usam igualdade normalizada exata entre grupo e rótulo de intenção, sem agrupamento fuzzy.

Os seis nomes de evento já aparecem instrumentados no código do Portfolio existente, com consentimento analítico e sem enviar conteúdo de formulário, email ou telefone. Não foi duplicada instrumentação. A presença de nomes no código não comprova registro ou recebimento pela propriedade GA4 560757639; isso continua sem verificação externa. A leitura de generate_lead também não se junta aos recibos do sistema comercial.

## Franquia e proteção de custo

**Autorização financeira adicional: R$ 0,00.** Não foram adicionados serviços pagos, dependências em runtime, workers, filas, cron, IA ou banco adicional. A única migration Lastro é uma tabela D1 local para armazenar o resultado de compatibilidade GA4 por 24 horas. As consultas existentes usam suas reservas antes de OAuth e rede.

Reserva local prevista em uma execução que precise preencher todos os snapshots de 28 dias:

- overview: até 1.500 unidades GA4, 2 GSC e 1 página Studio;
- conteúdo: até 4.000 unidades GA4 e 1 página Studio;
- busca: até 10 unidades GSC, incluindo quatro janelas de páginas e janelas query-page;
- conversões: até 2.000 unidades GA4.

Cada relatório GA4 reserva 500 unidades; cada combinação GA4 desconhecida reserva mais 500 uma única vez por solicitação para checkCompatibility. GSC e Studio reservam uma unidade por consulta/página. São unidades internas do gate e não provam a franquia nem o custo do provedor. Sem atestação atual e suficiente da franquia compartilhada, o preflight não grava jobs; o worker reserva novamente antes de token ou rede.

Não houve chamadas reais a Google ou Studio, nem refresh OAuth. Os commits de implementação foram promovidos para main no Lastro (fc589fa8241bc478068a4d986dac5c0a6d28eec5) e no Studio (84e6e5ae4c5045d88c8b4c3f6ddf9bea04242297). Em 09/12/2026, após autorização Wrangler, os backups remotos privados foram feitos e as migrations 0024/0025 do Lastro e 0007 do Studio foram aplicadas. As versões Lastro e1d41b40-b6ee-4110-a3cf-aca3e74e1fdd e Studio 865d4aa3-c69f-419a-aaf9-866be309c006 estão publicadas; lastro.marioserafim.com.br/ e /health responderam 200, assim como studio.marioserafim.com.br/. A publicação do código do Lastro concluiu, mas o Wrangler reportou falha parcial ao atualizar os cron triggers porque a conta Workers Free atingiu o limite de cinco triggers por conta. A versão do Worker ficou ativa. A leitura da conta confirmou 5/5 cron triggers: dois do Lastro e três de outros Workers; o cron de ingestão */5 * * * * não foi instalado. Nenhuma alteração de plano ou custo foi feita. A Fase 05 permanece parcial: não houve ativação de consultas reais e continuam necessárias as evidências externas abaixo.

## Homologação executada

- Lastro: typecheck Worker e web aprovados. Suíte completa final: **272 total, 267 aprovados, 0 falhas, 5 ignorados**. Após o ajuste de reserva por combinação, typechecks e suíte focada de Inteligência: **28 aprovados, 0 falhas**.
- Playwright: **54 total, 53 aprovados, 0 falhas, 1 demonstração animada opcional ignorada**. Inclui navegação antiga, desktop/mobile, estados vazios, detalhes de evidência e decisão humana.
- Studio: Vitest **7 arquivos, 63 testes aprovados**; typechecks do Worker e frontend aprovados. A projeção testa 32 keywords, cursor, página 50/51, cache, mudança de hash e teto serializado de 2 MB.
- Migrations locais: Lastro aplicou 0025; Studio informou “No migrations to apply” (0007 já estava aplicado).
- Builds Vite e dry-runs Wrangler de ambos os projetos passaram. Avisos de bundle: Lastro web 506,11 kB; editor rico Studio 706,22 kB. Não bloqueiam os builds.
- A prévia PDF tem três páginas, foi capturada da interface rodando localmente e inspecionada após renderização. As páginas identificam fixtures sintéticas; as imagens não representam métricas reais.

## Evidência ainda necessária para habilitar dados

1. Atestação vigente das franquias compartilhadas GA4 Core, Search Console, D1 e Studio, com saldo, período, limite diário e margem para todos os relatórios planejados.
2. Resultado atual de compatibilidade da propriedade GA4 560757639 e confirmação dos seis eventos nessa propriedade. Para generate_lead, evidência de ligação segura a um recibo real sem expor PII. Parâmetros customizados não são usados.
3. Export ou catálogo verificável de páginas estáticas e artigos com canonical, idioma, status de publicação, redirects/migrações, grupos de intenção e aliases curados, incluindo o mapeamento keyword-destino de serviço.
4. Inventário completo de drafts e reservas, updatedAt público confiável e classificação histórica com revisões para avaliar R07/R08.
5. Stream de propriedade exclusivo e autorizado para qualquer consulta Realtime.

Até essa evidência existir, manter GA4/GSC/Studio externos, Realtime e decisões dependentes de páginas não verificadas bloqueados. A Fase 05 permanece parcial.

## Revisões locais

O Lastro promoveu a base da Inteligência em `fc589fa`. O Studio promoveu a integração em `84e6e5a`. Os commits de implementação foram `60e59a0` e `9a98d0f`, respectivamente. A implantação inicial de 09/12 está registrada acima.

## Revisão de 10/12/2026

- A `main` remota do Lastro estava em `9de19e9`, incluindo as correções de cota `6c02f4c` e `9de19e9`. O Cloudflare mostrou o Lastro em `c86dc9c1-0587-416a-a8b4-a389d24f457f` e o Studio em `865d4aa3-c69f-419a-aaf9-866be309c006`, ambos com 100% do tráfego. Os metadados da versão do Lastro não expõem o SHA do Git. A `main` remota do Portfólio avançou para `dfad524` com uma publicação editorial.
- O checkout original do Lastro está em `codex/editorial-autopilot`, com edição local de `CONTRATOS.json`. O conteúdo dessa edição já coincide com a `main` remota. Os trabalhos desta revisão partiram de `9de19e9` em um worktree isolado.
- O D1 confirmou `sc-domain:marioserafim.com.br`. A configuração segue na propriedade GA4 `560757639`. A consulta de 10/12 não encontrou atestação vigente para GA4 Core, Realtime, Search Console ou catálogo Studio. A disponibilidade dos novos relatórios com dados reais continua sem homologação.
- A publicação do snapshot e o checkpoint do job passaram a compartilhar uma transação, com a validade do lease verificada no horário de conclusão. Um teste local forçou falha no checkpoint e confirmou a reversão da gravação. Os testes de GA4 e GSC passaram a fornecer as cotas simuladas esperadas pelas proteções mais recentes. Commit `bc16513`.
- Na primeira revisão, o leitor de recomendações do autopiloto existia sem um produtor para o cache derivado. Os recortes separados e o ranking real dependiam do catálogo canônico e de cobertura verificável. Realtime dependia da comprovação de stream exclusivo.
- Foram reaproveitados o dicionário, o mapa e a prévia existentes. As três páginas do PDF renderizaram com a identificação de dados sintéticos. A interface do Lastro foi testada com dados simulados nas larguras de 1440, 1024, 390 e 320 px. Em 320 px, os filtros passaram a ocupar linhas próprias e o texto da janela ficou legível.

Os typechecks, builds e dry-runs das configurações de produção dos dois Workers passaram. A migração `0026` passou no D1 local. A suíte completa do Lastro passou com 275 testes e dois casos de integração ignorados por localização dos checkouts. A suíte de integração foi executada depois com Lastro, Studio e CRM lado a lado e passou com 14 testes, incluindo os dois casos. O Studio passou com 63 testes. O Playwright passou com 53 testes e uma demonstração opcional ignorada. O teste visual da Inteligência também foi repetido após o ajuste dos filtros.

A recuperação da edição diária tem evidência de produção e testes locais próprios. [Relatório do autopiloto](RELATORIO-AUTOPILOTO.md) · [Dicionário](DICIONARIO-DE-METRICAS.md) · [Mapa](MAPA-DE-INTELIGENCIA.json) · [Prévia](PREVIA-INTELIGENCIA.pdf)

### Recomendações e audiência

Implementação local no commit `ea09701`, na branch `codex/phase05-editorial-recovery`.

- Às 7h43 de Fortaleza, em dias úteis, o cron existente pode calcular recomendações a partir dos snapshots GA4, Search Console e Studio. O Search Console legado e os jobs pendentes conservam prioridade. A reserva atômica `d1_editorial_signal` permite um cálculo por dia UTC. Uma atestação ausente, expirada ou bloqueada encerra o cálculo.
- A regra R05 só grava recomendações com artigo canônico, catálogo e ângulos cobertos, amostra observada suficiente e um brief editorial distinto. A seleção usa até três recomendações, uma por cluster e intenção, e exclui briefs de edições entregues nos 14 dias anteriores. Consultas parciais podem comprovar impressões nas linhas observadas. A ausência de uma consulta mantém a hipótese estratégica fora do autopiloto.
- O cache inclui regra, identificadores de evidência, períodos nativos, versão da estratégia e revisões dos snapshots. Vence em até 48 horas e expira antes se uma fonte vencer. Um snapshot substituído, atestação D1 vencida ou brief ausente do contexto da edição impede o uso. O sinal segue servindo apenas como desempate após as verificações existentes do Studio.
- O Search Console usa agrupamento automático no pedido e exige agrupamento por página na resposta. O adaptador lê `rows` do envelope oficial, valida as métricas e exclui rótulos privados e URLs fora do escopo antes de gravar dados. [Contrato da API Search Analytics](https://developers.google.com/webmaster-tools/v1/searchanalytics/query)
- A área Audiência apresenta usuários novos e recortes de origem e canal, país, cidade, dispositivo, página de entrada, idioma do navegador e recorrência. A abertura consulta somente o cache do recorte selecionado. O botão de atualização solicita um relatório por vez e cidades abaixo de cinco usuários ativos são omitidas.

O cálculo reusa as tabelas existentes e tem até oito instruções D1 incluindo a inspeção da fila no horário previsto. O índice aditivo `0027` limita a leitura do catálogo recente a até dez páginas úteis de 48.000 bytes e uma linha para detectar excesso. O resultado ocupa uma única linha de cache com até três sinais. O cálculo editorial não usa Google, Studio ou Workers AI em tempo de execução. Cada atualização explícita de audiência usa o teto existente de 500 unidades GA4 para o relatório e outras 500 se a compatibilidade ainda precisar ser verificada. O limite compartilhado permanece o mesmo.

A suíte local do Lastro passou com 283 testes, incluindo integração com Studio e CRM, sem casos ignorados. A suíte de interface passou com 53 testes e uma demonstração opcional ignorada. Typechecks, build, dry-run e aplicação de `0027` no D1 local passaram. O build ainda avisa sobre o tamanho do bundle principal.

A publicação depende de autorização para aplicar `0026` e `0027`, implantar o Worker e conferir os gatilhos existentes. A homologação com dados reais ainda depende de atestação do D1 e das fontes, catálogo canônico verificável, taxonomia aprovada de intenções e subtemas e cobertura de ângulos no Studio. O Realtime depende de stream exclusivo comprovado. Para retornar à versão anterior do Worker, preservar tabelas, índice e snapshots.

### Ajustes após a reativação da ingestão

- O Lastro estava em produção na versão `6ee12ae9-57ed-41b3-ab71-430a2a0b9971`, com `0026` e `0027` aplicadas. A vaga do gatilho da loja demo foi usada para reativar a ingestão a cada cinco minutos na conta Workers Free. Em 10/12, a consulta ao D1 registrou quatro execuções desde 09h15 de Fortaleza, uma concluída e três parciais. O D1 não registrou erros naquele recorte e a fila tinha 22 itens no momento da consulta.
- O ajuste local de ingestão pula o XML repetido em feeds sem permissão de adaptação, mesmo quando o servidor não oferece validadores HTTP. A reavaliação em até sete dias e a leitura de conteúdo alterado continuam disponíveis. A migração aditiva `0028` usa uma coluna em `sources`. A normalização de URLs é reaproveitada e as atualizações vazias de resumo são eliminadas. O caminho usa os mesmos gatilhos, sem chamadas adicionais a feeds, IA ou serviços pagos. A aferição de CPU da versão nova requer métricas de produção depois da implantação. [Limites do Workers Free](https://developers.cloudflare.com/workers/platform/limits/)
- O catálogo reaproveita comprovantes existentes para artigos publicados em português, pelo slug, SHA e URL exata. A consulta usa a mesma instrução D1 do catálogo e limita o cruzamento a onze páginas de até cinquenta registros. Uma recomendação baseada nesse comprovante deixa de ser servida se a publicação mudar. O Studio projeta IDs de ângulo de briefs conhecidos e de recibos existentes, com a cobertura incompleta indicada para o conteúdo sem recibo. Continua pendente a validação de subtemas e intenções que não têm correspondência aprovada.
- A audiência separa as páginas de entrada do blog e do portfólio a partir do mesmo relatório GA4. A leitura reaproveita o cache e a atualização continua consumindo o mesmo orçamento protegido. Outros recortes continuam condicionados à disponibilidade de dados e cobertura. O painel de conversão mostra o agregado de recibos ativos das últimas 144 horas via uma leitura indexada no D1 e mantém `generate_lead` como evento do GA4. Na consulta de 10/12, o D1 mostrou zero relatórios de páginas de entrada, zero recibos ativos nessa janela e nenhuma atestação vigente para as novas coletas. Realtime segue condicionado à comprovação do stream exclusivo.
- O código local configura o autopiloto para iniciar às **10h de Fortaleza (13h UTC)**, de segunda a sexta, com a reserva reavaliada às 06h. A edição continua privada no Studio e a produção passa ao horário novo com a publicação do Worker.
