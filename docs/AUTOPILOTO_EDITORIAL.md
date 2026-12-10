# Autopiloto Editorial

O Lastro seleciona de duas a três referências do Radar, redige e verifica um artigo em português e envia o Markdown completo ao Studio. A rota de recepção do Studio grava um rascunho privado no D1. A revisão e a publicação usam os controles manuais do editor.

## Migrações e configuração

| Projeto | Migração                       | Dados                                                                                           |
| ------- | ------------------------------ | ----------------------------------------------------------------------------------------------- |
| Lastro  | `0017_editorial_autopilot.sql` | Configuração, histórico, leases e reserva editorial no mesmo registro UTC de quota das sinopses |
| Studio  | `0004_editorial_autopilot.sql` | Origem, referências, metadados e recibo persistente da execução                                 |
| Studio  | `0006_editorial_review.sql`    | Hash do pedido e aprovação editorial vinculada à revisão do rascunho                            |
| Lastro  | `0023_editorial_recovery.sql`  | Versões da geração, etapas duráveis, diagnósticos e auditoria de regeneração                    |

O Lastro reutiliza o binding `AI`, o serviço `STUDIO`, `INTEGRATION_ENABLED`, `STUDIO_ORIGIN` e o secret `STUDIO_INTEGRATION_SECRET`. O Studio reutiliza `ECOSYSTEM_SECRET` com o mesmo valor do secret do Lastro, além de `STUDIO_ORIGIN`, `GITHUB_REF` e o secret `GITHUB_TOKEN` para ler a biblioteca do blog. Os bindings `DB` continuam apontando para o banco de cada projeto.

`EDITORIAL_AUTOPILOT_FREE_CONFIRMED` habilita o recurso no ambiente. A configuração de produção mantém a franquia confirmada. A configuração local exige habilitação explícita. O controle no Lastro começa desativado e habilita as execuções diárias após a homologação. A execução manual funciona com esse controle desativado quando o ambiente está habilitado.

O gatilho compartilhado roda em `0,13,17,43,47 * * * *`. Às 06h (09h UTC), reavalia uma reserva de até sete pautas. A execução diária começa às 10h de Fortaleza (13h UTC). Segundos e milissegundos do evento são aceitos dentro do minuto de disparo. A chave única da data impede uma segunda execução diária. Os ciclos de integração continuam processando a fila, e o Radar mantém os seus gatilhos.

A migração `0020_editorial_reserve.sql` adiciona a reserva, relevância e horário mínimo de entrega. O endpoint autenticado `POST /api/editorial-autopilot/reserve/refresh` permite recompor a reserva. Pautas atuais têm precedência; a reserva é revalidada contra permissões e memória antes de ser usada. Após entrega, remove-se qualquer pauta reservada que reutilize suas referências. Selos: **Em alta** (referência dos últimos sete dias relacionada ao Trends), **Reflexão** (referência recente sem correspondência no Trends) e **Retroativo** (fontes anteriores). O Trends é consultado nos EUA e no Brasil para sinalizar interesse. A seleção continua com o país disponível, ou com o Radar sozinho quando ambos estão indisponíveis. A verificação factual usa os trechos autorizados.

Falta de fontes ou esgotamento de combinações agenda uma nova seleção sem consumir inferência. Após quatro tentativas, novas evidências observadas no D1 podem reativar a execução. Combinações rejeitadas nos sete dias anteriores ficam fora da seleção, inclusive na reserva. A frequência recente da pauta reduz sua pontuação dentro da mesma faixa de atualidade. A memória editorial também considera gerações que ainda não chegaram ao Studio.

## Fontes, memória e custo

- A seleção considera atualidade, autoridade, qualidade, originalidade, proximidade temática e frequência de uso. As publicações dos últimos sete dias recebem prioridade. Uma referência dos últimos 30 dias pode ser complementada por material de até 180 dias. Referências marcadas como perenes continuam disponíveis. A seleção prioriza pautas atuais, depois aprofundamentos com contexto e, por fim, análises atemporais. Entre pautas da mesma faixa de recência, prefere três publicações independentes. Duas publicações podem sustentar uma análise quando os dois trechos abordam diretamente o assunto e compartilham conteúdo temático. A seleção descarta material sindicado e URLs já utilizadas.
- A evidência vem dos trechos ou resumos autorizados já registrados na coleta. A URL canônica deve coincidir com a evidência e o item aprovado do Radar. A seleção valida o vínculo com o feed, a data, a permissão e o formato HTTPS. A disponibilidade HTTP no momento da execução e o texto integral ficam fora da checagem. Metadados isolados são insuficientes.
- A memória do Studio combina títulos, resumos e argumentos ou aberturas de até 30 textos recentes. A consulta lê o D1 e os arquivos do blog pelo fluxo GitHub existente. Para respeitar o limite de subrequisições, a consulta admite até 40 arquivos remotos sem versão local. Acima disso, a geração aguarda uma revisão da estratégia de leitura. A comparação de textos anteriores roda no Lastro. O modelo recebe somente a pauta e os trechos selecionados.
- Até três chamadas por artigo. Gemma 4 26B A4B usa até 2.200 tokens de saída na redação e até 550 na complementação condicional. Llama 3.3 70B FP8 Fast usa até 1.000 na checagem da versão final. A reserva conservadora atual é de 851 neurônios por execução. As reservas diárias do Radar e do autopiloto somam até 7.000 neurônios. O saldo real é compartilhado pela conta e a franquia do provedor é de 10.000/dia. Um erro de quota no binding bloqueia novas reservas no dia UTC. [Gemma](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) · [Llama](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/) · [Franquia e preços](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- `generation_usage` e `verification_usage` registram tokens e neurônios do provedor quando retornados, além do cálculo separado pelas taxas publicadas. A reserva e os dados observados têm significados distintos.

Uma consulta de leitura ao D1 de produção em 12/11/2026 encontrou 73 referências aprovadas dos últimos sete dias e nenhuma com evidência autorizada nesse período. O recorte de 30 dias encontrou evidência de apenas uma publicação. O caminho gratuito é aprovar, na Curadoria, fontes com autorização explícita de reutilização ou licença aberta compatível, registrar as permissões existentes no Radar e validar que a coleta produz evidências independentes relacionadas. Enquanto faltar evidência, o histórico registra a execução sem geração.

Para um RSS fora do recorte BR/US, a coleta exige autorização de metadados, autorização editorial e licença aberta registrada. A fonte continua sujeita à aprovação e aos mesmos limites de cadência. O RSS só segue redirecionamentos HTTPS autorizados. Para fonte com autorização editorial, o host de destino deve corresponder ao host do feed. Restrições por item e sinais de republicação impedem a captura textual. A reserva exibe o prazo de validade e sinaliza referências que perderam elegibilidade.

## Contrato e recuperação

- `GET /integration/v1/editorial-memory` devolve `{ version, items }`, com itens `{ title, summary, argument }`.
- `POST /integration/v1/editorial-drafts` recebe `editorial-1.0`. O contrato vive em `packages/contracts/editorial-article.ts` no Lastro e `src/editorial-article.ts` no Studio. O campo opcional `review` leva os diagnósticos corrigíveis por regra, bloco e fonte. Pedidos antigos continuam válidos. A resposta traz versão, ID, revisão e URL administrativa. Todas as rotas de integração passam pela verificação HMAC existente.
- O Studio cria o documento com `status: draft` e grava o recibo no mesmo lote do rascunho. Um reenvio idêntico devolve o ID e a revisão atuais. Um pedido diferente com o mesmo ID de execução recebe HTTP 409 quando o recibo tem hash. Após exclusão, o recibo preservado responde HTTP 410. A consulta assinada `GET /integration/v1/editorial-drafts/:runId` reconcilia o recibo se as permissões tiverem mudado após uma tentativa.
- O ADM revisa os impedimentos no Studio e confirma a revisão salva. Alterações posteriores exigem nova aprovação. A publicação continua separada e depende de uma ação manual. O painel do Lastro consulta a quantidade de revisões pendentes pela rota assinada `GET /integration/v1/editorial-review-queue`.
- O Lastro grava a geração original antes de adaptar a extensão e salva a versão usada na checagem. O relatório e os diagnósticos ficam no D1. Falha factual crítica, risco de segurança ou proveniência revogada isolam a execução. Erros de extensão, coerência ou parecer inconclusivo podem seguir com revisão obrigatória, desde que passem nas verificações de segurança, contrato e proveniência.
- O lease persistente garante uma execução ativa. A retomada usa a geração e o parecer já gravados. Quando uma chamada à IA começou e seu resultado ficou incerto, a fase não é repetida automaticamente. Falhas transitórias de envio têm espera mínima de 15 minutos e podem ser reprocessadas com o mesmo payload. A ação **Regenerar execução** é individual e fica disponível para registros históricos elegíveis sem texto ou recibo. Ela preserva o ID, a data editorial e os dados da tentativa anterior.

## Homologação

A ação **Homologar agora** cria uma execução independente e usa o UUID enviado pelo cliente como chave idempotente. O mesmo fluxo seleciona a pauta, gera, verifica e envia ao Studio imediatamente. A fila também coleta execuções enfileiradas pelo operador no D1 com `kind='homologation'` e `release_at=0`. A migração `0021_editorial_homologation.sql` preserva os registros existentes e mantém a unicidade diária.

Um operador com acesso de escrita ao D1 pode despachar uma homologação pendente via `POST /ops/editorial-homologation/:id`. Gere uma credencial aleatória de 32 bytes em hexadecimal e registre somente seu SHA-256 em `dispatch_hash`, com validade curta em `dispatch_expires_at` em milissegundos Unix. Envie a credencial no cabeçalho Authorization Bearer, sem gravá-la em logs. O despacho consome a credencial e só aceita a execução de homologação correspondente, na data editorial vigente e antes da primeira tentativa. A migração `0022_editorial_dispatch.sql` também guarda os vereditos por bloco, sem armazenar o texto das citações em logs.

Os limites por dia UTC são de 1.000 neurônios para a automação e 1.500 para homologação. A reserva conjunta com o Radar fica abaixo da franquia de 10.000. Chamadas concluídas com uso conhecido liberam a parcela não utilizada. Falhas com consumo incerto mantêm a reserva. Um texto curto pode receber uma complementação adicional sob a reserva original. Um texto longo pode perder até três frases finais de parágrafos, preservando as citações e a primeira frase de cada bloco. A versão final passa pela checagem inteira e o Lastro registra a impressão digital do payload antes de enviá-lo.

1. No checkout do Studio, instale as dependências com `pnpm install --frozen-lockfile` e execute `pnpm check`, `pnpm test` e `pnpm build`.
2. No Lastro, aponte `EDITORIAL_STUDIO_DIR` para a pasta do checkout do Studio e rode `npm test`. O teste integrado abre o Worker compilado do Studio no runtime do próprio projeto, aplica as migrações em dois bancos locais e exercita HMAC, perda de recibo, reenvio, edição autenticada e exclusão. A geração do teste integrado usa uma resposta controlada.
3. Execute `npm run typecheck`, `npm run web:typecheck`, `npm run build` e `npm run test:ui -- --grep "autopiloto editorial"` no Lastro.
4. Em ambiente isolado, aplique as duas migrações localmente ou nos bancos de homologação. Use a URL e o secret HMAC desse ambiente. Confirme a franquia da conta antes de habilitar o binding de IA no teste. Com uma pauta de referências autorizadas, use **Executar agora** e confira tese, voz, fatos e fontes diretamente no editor do Studio.
5. Na homologação, confira que o rascunho abre pelo link do Lastro, salve uma edição e valide que o reenvio devolve o mesmo ID e a revisão atual. Confira que o artigo segue privado no D1 e que a operação não cria arquivo no GitHub.

### Medição de 12/11/2026

A execução integrada local criou o rascunho no Studio a partir de três evidências controladas. O teste confirmou revisão 2 depois da edição humana e do reenvio. Na homologação inicial de Workers AI, a amostra de redação teve 712 palavras. O verificador apontou extrapolações e o artigo ficou retido. O provedor reportou 38,60 neurônios para a redação e 185,27 para a checagem, totalizando 223,87. As amostras anteriores de comparação entre modelos levaram o total observado da homologação inicial a 645,79 neurônios.

## Auditoria de elegibilidade de 12/11/2026

O recorte de sete dias teve 73 referências aprovadas. A tabela registra tanto a presença de texto quanto o motivo principal de exclusão. Uma referência com descrição pode aparecer também entre as restritas.

| Condição                                                 | Referências | Exemplo do Radar                                                                                                                                                        |
| -------------------------------------------------------- | ----------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sem texto identificado no registro ou no feed consultado |          30 | [Redescoberta de uma pintura de Caravaggio, ARTnews](https://www.artnews.com/art-news/news/lost-caravaggio-painting-rediscovered-paris-terzaghi-1234805289)             |
| Com descrição ou resumo registrado                       |          43 | [Paris Photo no Grand Palais, ARTnews](https://www.artnews.com/art-news/market/paris-photo-2026-report-photography-bicentennial-1234805587)                             |
| Com texto e permissão ainda não verificada               |           4 | [Adobe e a evolução do Firefly, B9](https://www.b9.com.br/adobe-made-to-create-firefly-agentes-ia-criatividade-humana)                                                  |
| Com evidência e permissão válidas                        |           0 | Fora dos sete dias, há a [nota sobre o Papo de IA, InternetLab](https://internetlab.org.br/pt/opiniao/nota-sobre-a-mencao-a-pesquisa-papo-de-ia-em-comunicado-da-meta/) |
| Bloqueadas pela política de direitos registrada no Radar |          68 | [Parceria da Artnet com a Kalshi, Hyperallergic](https://hyperallergic.com/art-bros-about-to-get-more-insufferable-as-artnet-partners-with-kalshi)                      |
| Bloqueadas por insuficiência de texto já autorizado      |           0 | Nenhum caso no recorte                                                                                                                                                  |

O feed atual reencontrou 24 dos 73 itens. Em 22 havia descrição no feed. Os outros dois ofereciam corpo e já tinham prévia registrada. A referência da [nova identidade da Caixa](https://www.meioemensagem.com.br/comunicacao/caixa-apresenta-nova-identidade-visual-apos-quase-30-anos) ficou sem texto identificado como motivo principal. A ausência de registro em um feed rotativo vale para o material consultado na auditoria.

O painel **Elegibilidade das fontes** mostra a janela de sete dias, a quantidade de publicações com evidência e uma simulação sem chamada à IA. A migração `0018_editorial_evidence_observations.sql` registra a presença de descrição e corpo. O coletor usa a descrição autorizada quando o corpo rende apenas um fragmento insuficiente e o resumo é adequado. O cache mantém o texto somente quando a fonte e o item permitem esse processamento. As referências do rascunho incluem licença e crédito identificado no feed, quando disponíveis.

A simulação com o acervo de produção encontrou 12 referências elegíveis de três publicações. A pauta de IA e criação reuniu a [nota do InternetLab](https://internetlab.org.br/pt/opiniao/nota-sobre-a-mencao-a-pesquisa-papo-de-ia-em-comunicado-da-meta/), uma [análise da Creative Commons](https://creativecommons.org/2026/09/21/a-principled-approach-as-the-sands-shift/) e um [ensaio da BaixaCultura](https://baixacultura.org/2026/07/13/desnaturalizar-a-ia-os-comuns-digitais-como-materia-prima-de-um-novo-cercamento/). O conjunto liga os limites de uma pesquisa, a governança do reuso e a crítica ao uso de trabalho coletivo. O site do InternetLab atribui a nota ao InternetLab Institucional e o feed lista Fernanda Campagnucci. O formato identifica separadamente a publicação e o crédito recebido no feed.

O reprocessamento no D1 atualizou 37 referências. Em 13 havia evidência autorizada para recaptura. Nas outras 24 foram registradas observações de disponibilidade, sem armazenar novos trechos.

Com esse trio, Workers AI gerou **O custo do cercamento**, com 848 palavras. Os validadores automáticos aceitaram a amostra. A checagem conferiu 13 blocos com índices explícitos e exigiu suporte literal nos trechos para os três blocos factuais. A leitura humana ainda apontou linguagem técnica imprecisa sobre tokenização e generalizações que pedem edição. O teste gerou Markdown privado e não acionou o Studio ou a publicação em produção. O provedor reportou 46,88 neurônios para a redação e 163,21 para a checagem final. Incluindo as tentativas retidas, a homologação desta revisão consumiu 419,94 neurônios.

## Ativação em produção

Após autorização para deploy, confirme a disponibilidade de evidência, o plano gratuito e o saldo de IA. Aplique a migração do Studio e implante o Studio antes do Lastro. Aplique a migração do Lastro e implante o Lastro usando `wrangler.production.jsonc`, com a franquia confirmada na configuração. Valide uma execução manual e a edição do rascunho. Em seguida, ative **Autopiloto Editorial** na interface e confira o horário apresentado. Para pausar novas execuções diárias, use **Desativar automação**.

## Revisão do limite editorial

Quando a primeira resposta fica aquém do tamanho exigido, o Lastro pode encaixar acréscimos opcionais de interpretação produzidos na mesma resposta. O ajuste precisa preservar a faixa de 1.900 a 2.000 caracteres e as citações exigidas. O artigo ajustado passa pela validação de originalidade e pela checagem factual completa.

A versão 1.2 mede de 1.900 a 2.000 caracteres de corpo visível. Ela conta cada sequência de espaços ou quebras como um espaço, remove marcações de formatação aceitas e ignora as referências e os metadados. O histórico exibe a contagem, inclusive quando a extensão impede o envio. A integração aceita entregas pendentes das duas versões anteriores para preservar reenvios.

O verificador anterior podia aceitar como interpretação um bloco com uma alegação técnica sem marcador. A checagem passou a examinar alegações dentro de opiniões e exemplos, exigir suporte explícito para mecanismos e escopo e reter termos técnicos monitorados sem citação literal compatível. A homologação com Creative Commons, InternetLab e BaixaCultura gerou três saídas retidas. Uma versão revisada manualmente com 1.996 caracteres passou no verificador e foi entregue como rascunho privado ao Studio. As três gerações e duas verificações somaram 312,30 neurônios.

A simulação com dados de produção contou 12 referências elegíveis de três publicações. Após descontar as referências usadas e aplicar as mesmas regras no dia seguinte, o seletor não encontrou outra pauta. A consulta de faturamento da conta respondeu HTTP 403 e a confirmação da franquia da produção segue pendente.
