# Recuperação do Autopiloto Editorial

Verificação em 10/12/2026. Horários editoriais em `America/Fortaleza`.

## Ocorrências em produção

Uma consulta de leitura ao D1 examinou apenas as duas edições diárias e os códigos de diagnóstico. A versão ativa do Lastro na consulta era `c86dc9c1-0587-416a-a8b4-a389d24f457f`. O Studio estava na versão `865d4aa3-c69f-419a-aaf9-866be309c006`.

| Edição | Caracteres do corpo | Diagnóstico | Tentativas | Recibo do Studio |
| --- | ---: | --- | ---: | --- |
| 09/12/2026 | 2.508 | `length_long` e cinco registros `unsupported_claim` | 1 | Ausente |
| 10/12/2026 | 1.946 | Seis registros `unsupported_claim` | 1 | Ausente |

As duas edições terminaram em `needs_review` com motivo `critical`. O fluxo antigo encerrava a fila nessa transição, mesmo quando havia outra pauta possível. O ensaio da Fase 04 havia confirmado uma entrega privada com uma pauta autoral sem notícia em 08/12. O incidente de 10/12 confirma que ajustar o comprimento sozinho não resolve a fundamentação.

## Mudança local

- O gatilho existente abre a edição de segunda a sexta às 08h de Fortaleza. A execução manual da edição diária também bloqueia sábados e domingos. A chave única por data continua valendo.
- A geração reaproveita a adaptação determinística de comprimento, a complementação condicionada e o parecer factual. Quando a edição agendada é reprovada e há consumo contabilizável, o Lastro preserva conteúdo, diagnóstico e uso da primeira tentativa no D1 e abre uma única segunda seleção no mesmo registro diário. Uma inferência com resultado ou custo incerto conserva sua reserva.
- A segunda seleção revalida a reserva antes de consultar novamente as pautas disponíveis. As fontes da primeira tentativa e o brief escolhido ficam fora da segunda. O fluxo pode usar outra pauta atemporal do Studio quando falta um gancho noticioso bem fundamentado. A segunda pauta passa pelo mesmo intervalo de 1.900 a 2.000 caracteres, pela memória editorial e pelas mesmas verificações.
- A trilha registra a ausência de alternativa, o bloqueio por orçamento ou o segundo parecer editorial. Só o recibo assinado do Studio comprova entrega. Diagnósticos impeditivos mantêm o rascunho agendado no Lastro. O fluxo de homologação e a revisão no Studio continuam privados. O Studio preserva edições humanas em reenvios e a publicação depende de ação manual.

Arquivos principais do commit `6819d83`, na branch `codex/phase05-editorial-recovery` sobre `9de19e9`. [Fila editorial](../../src/editorial-autopilot.ts) · [Migração 0026](../../migrations/0026_editorial_alternative.sql) · [Testes](../../tests/editorial-autopilot.test.ts)

## Testes e franquia

Os testes locais reproduziram a primeira reprovação, a troca para um brief atemporal, a entrega privada única, a segunda reprovação sem envio, o bloqueio de inferência quando a cota foi fechada e a pausa do fim de semana. A suíte inclui complementação, adequação de extensão, concorrência, recuperação de recibo perdido e preservação de revisão humana com o Worker do Studio em ambiente local.

Orçamento adicional autorizado de R$ 0. Os tetos locais continuam em 1.000 neurônios UTC para a edição diária e 7.000 combinados com Radar e homologação. Cada tentativa reserva até 851 pelo mecanismo existente. Uma segunda reserva cheia só cabe se o primeiro consumo contabilizado for de até 149 e houver saldo no teto combinado. O segundo ciclo usa a mesma fila e o mesmo cron. A auditoria usa três instruções em um lote D1 por edição que entra em recuperação. A seleção alternativa faz uma leitura pontual da auditoria antes de usar a seleção já existente. As cotas locais são limites preventivos.

## Publicação e retorno

O caminho de publicação é aplicar a migração aditiva `0026` no D1 existente após backup autorizado, conferir os gatilhos ativos da conta Free e publicar a branch do Lastro. Depois, verificar em horário útil a data da edição, a trilha de tentativa e a correspondência entre o recibo e um único rascunho privado do Studio. A reconciliação de gatilhos precisa considerar o limite de cinco por conta registrado na publicação da Fase 05C.

Para retornar, reativar a versão anterior do Lastro e manter a tabela de auditoria, recibos e rascunhos existentes. O Studio dispensa alteração. Esta verificação não envolveu deploy, migração remota, reprocessamento das edições de 09–10/12 ou publicação. A nova regra ainda depende de observação em produção para comprovar a cadência.
