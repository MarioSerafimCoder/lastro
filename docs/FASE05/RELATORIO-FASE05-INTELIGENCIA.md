# Relatório da Fase 05 — Lastro Intelligence Hub

**Estado: implementação parcial, pronta para revisão local. A Fase 05 ainda não atende integralmente ao critério de conclusão.** O painel, os adaptadores, os contratos, o controle fail-closed, a projeção Studio e os fluxos Jarvis foram implementados. As regras que dependem de catálogo/coorte completa, compatibilidade GA4 comprovada e instrumentação de eventos permanecem condicionadas.

## O que foi implementado

- Migração aditiva Lastro `0024_intelligence.sql` para jobs com lease, orçamento, classificação e decisões; os snapshots reutilizam `analytics_cache`. Studio `0007_intelligence_context.sql` adiciona cache de contexto. Nenhuma migration remota foi executada.
- Contratos Zod e snapshots versionados `intelligence-1.0`; normalização de domínio, caminho, escopo e agrupamento; limites de tamanho, retenção, cooldown e leases.
- Adaptadores GA4 (propriedade `560757639`, `hostName` exato `marioserafim.com.br`) e Search Console (`sc-domain:marioserafim.com.br`), reutilizando OAuth já existente. GSC é consultado com `aggregationType=byPage`, URL canônica restrita ao domínio e métricas por página, consulta e par consulta–página.
- Endpoints autenticados em `/api/intelligence/*` para overview, conteúdo, busca, conversões, classificação humana, decisão de insight, refresh e realtime condicionado. Um pedido de refresh verifica a franquia das fontes planejadas antes de gravar jobs; o worker reserva orçamento atomicamente antes de obter token ou fazer chamada externa.
- Nova aba Inteligência, no lugar de Oportunidades, com Visão geral, Conteúdo e interesses, Busca orgânica, Inteligência estratégica e Conversão; rotas antigas apontam para a seção equivalente. `commercialApi` foi separado para manter Newsletters desacoplado da montagem de Oportunidades.
- Janela customizada na interface; comparações exibem séries GA4 e GSC separadas, sem somar usuários. Estados `pending`, `conditioned`, `quota_blocked`, `unavailable`, `delayed`, `privacy`, `insufficient`, `confirmed_zero` e `available` evitam apresentar ausência de evidência como zero.
- O motor determinístico implementa somente **R01 inicial** (sessões GA4 e impressões GSC, separadamente, 7 dias completos, mínimos por base e variação) e **R06 inicial** (contagem de eventos observados em 28 dias e mínimos do contrato). No máximo três itens são exibidos; nenhuma chamada de IA interpreta dados.
- Jarvis ganhou cinco atalhos `intelligence.*`, lendo os snapshots compartilhados. Os caminhos legados de Analytics, artigos e pesquisa orgânica foram preservados para não regressar F04.
- Studio expõe `GET /integration/v1/intelligence-context` protegido por HMAC, com cache de 24 horas, cursor de até 9 páginas/500 artigos, brief catalog, memória editorial e clusters C1–C4. A projeção marca catálogo, canonical e estratégia incompletos, em vez de inventá-los.

Arquivos funcionais principais: UI `apps/web/src/App.tsx`, `Intelligence.tsx`, `intelligence-components.tsx`, `commercial-api.ts`, `Newsletters.tsx`, `Opportunities.tsx`, `experience.ts` e `intelligence.css`; contratos `packages/contracts/intelligence.ts`, `jarvis-dialogue.ts`, `jarvis-machine.ts` e `jarvis.ts`; Worker `src/index.ts`, `intelligence.ts`, `intelligence-sources.ts`, `intelligence-store.ts`, `intelligence-rules.ts`, `intelligence-normalize.ts`, `jarvis-intelligence.ts`, `jarvis-dialogue.ts`, `analytics.ts`, `search-console.ts`, `editorial-autopilot.ts` e `hash.ts`; migration `migrations/0024_intelligence.sql`; testes `tests/intelligence.test.ts`, `intelligence-rules.test.ts`, `intelligence-quota.test.ts`, `jarvis-dialogue.test.ts` e `ui.spec.ts`. No Studio: `src/intelligence-context.ts`, `editorial-context.ts`, `editorial-autopilot.ts`, `integration.ts`, `migrations/0007_intelligence_context.sql` e `tests/intelligence-context.test.ts`. O arquivo legado `Analytics.tsx` permanece no checkout; `Opportunities.tsx` conserva os tipos/componente fora da montagem principal. Nenhum dos dois painéis antigos aparece na navegação.

## Métricas e cobertura

Implementadas no contrato/UI: usuários ativos, sessões, visualizações, taxa de engajamento, cliques Search Console e evento `generate_lead`; conversões separadas para `service_view`, `contact_click`, `whatsapp_click`, `form_start`, `generate_lead` e `blog_to_service`; dados GSC agrupados por página, consulta e par consulta–página; comparações de sessões e impressões. Fórmulas e limitações constam em [DICIONARIO-DE-METRICAS.md](DICIONARIO-DE-METRICAS.md).

O contador GA4 de eventos não verifica sozinho o recibo de formulário, a identidade do visitante, qualificação ou venda. A instrumentação dos seis eventos não foi adicionada nesta fase; se a propriedade não os reportar, o painel os mantém indisponíveis/condicionados. Totais `newUsers`/`totalUsers`, canais, origem/mídia, entrada, dispositivo, cidade e Realtime não estão prontos para uso: faltam consulta compatível comprovada, dimensões/stream autorizados ou requisitos de cobertura.

Regras R02–R05 e R07–R09 não estão implementadas como decisões elegíveis. Faltam coorte artigo-dia, inventário canônico completo, catálogo integral de palavras-chave priorizadas/IDs, histórico comparável e validação de cobertura. O Studio fornece 8 keywords derivadas de briefs existentes; não fornece a projeção curada integral de 32 termos. `canonicalUrl` e `pageKey` ficam nulos até verificação. Escopos que requerem o catálogo estão condicionados. Realtime informa `stream_not_verified`.

O adaptador mantém uma allowlist estática dos templates GA4. **Não executa `properties.checkCompatibility` da API** nem confirma metadados customizados da propriedade; portanto, essa allowlist protege a forma do payload, mas não prova a compatibilidade atual de cada dimensão/métrica.

## Custo, cotas e segurança

Não foi adicionada dependência ou serviço faturável, chamada de IA, Worker, cron ou banco novo. Usa-se o D1 e o cron já existentes. Uma consulta GA4 reserva conservadoramente 500 unidades de cota local; uma consulta GSC, 1 unidade. A UI pode ler cache sem nova chamada. O executor falha fechado: sem linha vigente de atestação para cada recurso planejado, não cria jobs; worker sem reserva válida não obtém OAuth nem acessa Google. Os testes usam atestações/fixtures locais, que não são prova de franquia real.

**Impacto financeiro autorizado: R$ 0,00. Consumo adicional de franquia Google/D1: não quantificado e não autorizado até atestação.** Não houve consulta externa feita manualmente, deploy, migration remota, OAuth de produção, ativação ou gravação em serviço externo durante esta execução. Antes de habilitar, revisar a franquia e baseline compartilhados segundo `AGENTS.md` e `ZERO_COST_POLICY.md`.

Testes cobrem autenticação, escopo, contrato, ausência de dados, reserva fail-closed, CAS de classificação, limites e rotas sem IA. A integração mantém credenciais existentes criptografadas e não adiciona uma segunda OAuth. Os valores apresentados no PDF são fixtures sintéticas para layout e estão identificados como tal.

## Homologação local

Última validação registrada (09/12/2026):

- Lastro: typechecks Worker e web aprovados; testes Node **261 total, 256 aprovados, 0 falhas, 5 ignorados por dependerem de checkouts/variáveis companheiras**; Playwright **54 total, 53 aprovados, 0 falhas, 1 demonstração opcional ignorada**; build Vite e dry-run Wrangler aprovados.
- Studio: Vitest **7 arquivos/61 testes aprovados**; typecheck aprovado; build Vite e dry-run Wrangler aprovados.
- Migrations locais de Lastro e Studio já aplicadas; a verificação final informou “No migrations to apply” em ambos. Nenhuma migration remota foi solicitada.
- Vite emitiu avisos de chunks acima de 500 kB (Lastro web 501,24 kB; bundle rico do Studio 706,22 kB); os builds concluíram com sucesso.
- D1 local: migrations 0024/0007; sem comandos remotos.
- Capturas: `PREVIA-INTELIGENCIA.pdf` e PNGs fixture locais ignorados pelo Git.

Não foi efetuada ativação de executor em produção. A conclusão da Fase depende de completar regras/catálogos/compatibilidade e homologar quotas sem presumir plano gratuito.

## Ativação e rollback

Não habilite executor enquanto não houver evidência atual das franquias GA4/GSC/D1 compartilhadas, compatibilidade de métricas GA4, status dos eventos e aprovação do catálogo canônico do Studio. Depois dessas comprovações, revisar a configuração de cada recurso, ativar por fonte e observar cotas antes de ampliar. A migração local é aditiva; rollback de código consiste em reverter os commits da Fase 05 na branch de revisão, sem apagar tabelas/dados nem alterar produção. Nenhuma ação em produção faz parte deste pacote.

## Revisão dos commits

- Lastro — base F04 `23e03415f34221460e07f7668ace649a7451bc54`; branch `codex/phase05-intelligence`; commit de implementação: `8da6d45`.
- Studio — base F04 `8d93dcc8ae35976c37da01b2ce2d4ac3349eb6fa`; branch `codex/phase05-intelligence`; commit de implementação: `2ce68cf`.
- Os commits são locais nas worktrees isoladas; nenhum push foi feito.
