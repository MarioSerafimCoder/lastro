import { useEffect, useRef, useState } from "react";
import { createLastroClient } from "../../../packages/contracts/client";
import type {
  EditorialEligibility,
  EditorialOverview,
  EditorialRun,
  EditorialRunStatus,
} from "../../../packages/contracts/editorial-autopilot";
import { eligibilityReasons } from "../../../packages/contracts/editorial-autopilot";
import {
  evidenceLabel,
  editorialFindingLabel,
  type EditorialReference,
} from "../../../packages/contracts/editorial-article";
import { editorialDate } from "./Ecosystem";

const api = createLastroClient();
const statuses: Record<EditorialRunStatus, string> = {
  scheduled: "Na fila",
  researching: "Pesquisando",
  generating: "Redigindo",
  validating: "Verificando o artigo",
  sending: "Enviando ao Studio",
  draft_created: "Rascunho criado",
  needs_review: "Revisão necessária",
  failed: "Falha",
  skipped: "Sem geração",
};
const processing = (run: EditorialRun) =>
  ["scheduled", "researching", "generating", "validating", "sending"].includes(
    run.status,
  );
const date = (value: string) => value.split("-").reverse().join("/");

function References({ sources }: { sources: EditorialReference[] }) {
  if (!sources.length) return null;
  return (
    <ol className="autopilot-sources" aria-label="Referências">
      {sources.map((source) => (
        <li key={source.contentId}>
          <a href={source.url} target="_blank" rel="noopener noreferrer">
            {source.title}
          </a>
          <small>
            {source.publication} · {evidenceLabel(source.kind)}
          </small>
        </li>
      ))}
    </ol>
  );
}

function Eligibility({
  report,
  error,
}: {
  report: EditorialEligibility | null;
  error: string;
}) {
  return (
    <section className="pub-card" aria-labelledby="editorial-eligibility">
      <h2 id="editorial-eligibility">Elegibilidade das fontes</h2>
      {error && <p role="alert">{error}</p>}
      {!report && !error && <p role="status">Consultando o Radar…</p>}
      {report && (
        <>
          <dl className="editorial-metrics">
            <div>
              <dt>Fontes ativas</dt>
              <dd>{report.collection?.active ?? "—"}</dd>
            </div>
            <div>
              <dt>Fontes com coleta funcional</dt>
              <dd>{report.collection?.functional ?? "—"}</dd>
            </div>
            <div>
              <dt>Aprovadas nos últimos 7 dias</dt>
              <dd>{report.recent.references}</dd>
            </div>
            <div>
              <dt>Com descrição ou resumo registrado</dt>
              <dd>{report.recent.rssDescriptions}</dd>
            </div>
            <div>
              <dt>Elegíveis nos últimos 7 dias</dt>
              <dd>{report.recent.eligible}</dd>
            </div>
            <div>
              <dt>Elegíveis no acervo considerado</dt>
              <dd>
                {report.eligible} · {report.publications} publicações
              </dd>
            </div>
          </dl>
          {report.collection?.issues.length > 0 && (
            <details>
              <summary>Fontes com coleta pendente ou falha</summary>
              <ul className="editorial-list">
                {report.collection.issues.map(({ name, reason }) => (
                  <li key={name}>
                    {name} · {reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div>
            <h3>Em alta no Google Trends</h3>
            <p>
              Buscas recentes usadas para priorizar pautas. Os fatos do artigo
              são conferidos nas referências do Radar.
            </p>
            {!report.trendsAvailable && (
              <p>Consulta ao Google Trends indisponível no momento.</p>
            )}
            {report.trendRegions?.map(({ region, available }) => (
              <p key={region}>
                {region} · {available ? "Disponível" : "Indisponível"}
              </p>
            ))}
            {report.trendsAvailable && report.trends.length === 0 && (
              <p>Nenhuma busca recente alinhada aos temas do Lastro.</p>
            )}
            {report.trends.length > 0 && (
              <ul className="editorial-list">
                {report.trends.map((trend) => (
                  <li
                    key={`${trend.region}-${trend.title}-${trend.publishedAt}`}
                  >
                    <a
                      href={trend.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {trend.title} · {trend.region}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {report.exclusions.length > 0 && (
            <details>
              <summary>Motivos de exclusão nos últimos 7 dias</summary>
              <ul className="editorial-list">
                {report.exclusions.map(({ reason, count, examples }) => (
                  <li key={reason}>
                    <strong>
                      {eligibilityReasons[reason]} · {count}
                    </strong>
                    {examples.map((item) => (
                      <p key={item.title}>
                        {item.url ? (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {item.title}
                          </a>
                        ) : (
                          item.title
                        )}{" "}
                        · {item.publication}
                      </p>
                    ))}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <h3>Simulação de seleção</h3>
          {report.selection ? (
            <>
              <p>{report.selection.theme}</p>
              <References sources={report.selection.sources} />
            </>
          ) : (
            <p>
              {report.publications < 2
                ? `O Radar encontrou evidências elegíveis em ${report.publications} publicação(ões). São necessárias pelo menos duas publicações independentes.`
                : "As evidências elegíveis não formaram uma pauta com referências independentes e relacionadas."}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function RunDetails({ run }: { run: EditorialRun }) {
  return (
    <>
      {run.relevance && (
        <span
          className={`editorial-relevance ${run.relevance === "Em alta" ? "trending" : run.relevance === "Reflexão" ? "reflection" : "retrospective"}`}
        >
          {run.relevance}
        </span>
      )}
      <p>
        {statuses[run.status]}
        {run.studio &&
          (run.reviewState === "needs_review"
            ? " · Enviado para revisão no Studio"
            : " · Pronto para edição")}
        {run.theme && ` · ${run.theme}`}
      </p>
      {run.reason && <p>{run.reason}</p>}
      {run.recoveredAt && (
        <p>Regeneração solicitada em {editorialDate(run.recoveredAt)}.</p>
      )}
      {run.findings.length > 0 && (
        <details>
          <summary>Diagnóstico editorial</summary>
          <ul>
            {run.findings.map((finding, index) => (
              <li key={index}>{editorialFindingLabel(finding)}</li>
            ))}
          </ul>
        </details>
      )}
      {run.retryAt && (
        <p>Nova tentativa a partir de {editorialDate(run.retryAt)}.</p>
      )}
      <References sources={run.sources} />
      {run.studio && (
        <a
          className="text-button"
          href={run.studio.adminUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Abrir no Studio ↗
        </a>
      )}
    </>
  );
}

export default function EditorialAutopilot() {
  const [data, setData] = useState<EditorialOverview | null>(null);
  const [eligibility, setEligibility] = useState<EditorialEligibility | null>(
    null,
  );
  const [eligibilityError, setEligibilityError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [action, setAction] = useState("");
  const lock = useRef(false);
  const loadEligibility = async () => {
    try {
      setEligibility(await api.editorialEligibility());
      setEligibilityError("");
    } catch {
      setEligibilityError(
        "Diagnóstico de elegibilidade indisponível. Use Atualizar para consultar novamente.",
      );
    }
  };
  const load = async () => {
    setData(await api.editorialOverview());
    setError("");
    await loadEligibility();
  };
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (lock.current || document.visibilityState === "hidden") return;
      try {
        const overview = await api.editorialOverview();
        if (active && !lock.current) {
          setData(overview);
          setError("");
        }
      } catch (err) {
        if (active && !lock.current)
          setError(
            err instanceof Error ? err.message : "Consulta indisponível.",
          );
      }
    };
    void refresh();
    void loadEligibility();
    const timer = window.setInterval(() => void refresh(), 20000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const perform = async (label: string, operation: () => Promise<string>) => {
    if (lock.current) return;
    lock.current = true;
    setAction(label);
    setError("");
    setMessage("");
    try {
      setMessage(await operation());
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Operação indisponível.");
    } finally {
      lock.current = false;
      setAction("");
    }
  };
  const busy = !!action;
  const latest = data?.history[0];
  const lastArticle = data?.latestDraft;
  return (
    <section
      className="page-section ecosystem editorial-autopilot"
      aria-label="Execuções editoriais"
    >
      <div className="section-heading autopilot-actions" aria-busy={busy}>
        <button
          className="primary-button"
          disabled={
            !data?.available || busy || (!!latest && processing(latest))
          }
          onClick={() => {
            if (window.confirm("Iniciar a execução editorial de hoje?"))
              void perform("Processando execução…", async () => {
                const run = await api.queueEditorialRun();
                return run.status === "scheduled"
                  ? "Execução na fila. O processamento ocorre no próximo ciclo de integração."
                  : `Execução de ${date(run.date)} · ${statuses[run.status]}.`;
              });
          }}
        >
          Executar agora
        </button>
        <button
          className="secondary-button"
          disabled={!data?.available || busy}
          onClick={() => {
            if (
              window.confirm("Criar um rascunho privado de homologação agora?")
            )
              void perform("Processando homologação…", async () => {
                const run = await api.queueEditorialHomologation(
                  crypto.randomUUID(),
                );
                return `Homologação · ${statuses[run.status]}.`;
              });
          }}
        >
          Homologar agora
        </button>
        <button
          className="secondary-button"
          disabled={(!data?.available && !data?.enabled) || busy}
          onClick={() => {
            const enable = !data?.enabled;
            if (
              window.confirm(
                enable
                  ? "Ativar a execução diária às 10:00 de Fortaleza?"
                  : "Desativar as próximas execuções diárias?",
              )
            )
              void perform("Salvando configuração…", async () => {
                await api.setEditorialAutomation(enable);
                return enable ? "Automação ativada." : "Automação desativada.";
              });
          }}
        >
          {data?.enabled ? "Desativar" : "Ativar"} automação
        </button>
        <button
          className="text-button"
          disabled={busy}
          onClick={() => void perform("Atualizando…", async () => "")}
        >
          Verificar fontes e testar elegibilidade
        </button>
      </div>
      {action && <p role="status">{action}</p>}
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <p role="status">Carregando execuções…</p>}
      {latest?.reason && ["failed", "needs_review"].includes(latest.status) && (
        <p className="notice error" role="alert">
          {latest.reason}
        </p>
      )}
      {data && (
        <>
          <dl className="pub-card editorial-metrics autopilot-metrics">
            <div>
              <dt>Automação diária</dt>
              <dd>
                {!data.available
                  ? "Indisponível"
                  : data.enabled
                    ? "Ativa"
                    : "Desativada"}
              </dd>
            </div>
            <div>
              <dt>Próxima entrega prevista · Fortaleza</dt>
              <dd>
                {data.nextExecution ? editorialDate(data.nextExecution) : "—"}
              </dd>
            </div>
            <div>
              <dt>Última execução</dt>
              <dd>{data.lastRunAt ? editorialDate(data.lastRunAt) : "—"}</dd>
            </div>
            <div>
              <dt>Pautas na reserva</dt>
              <dd>{data.reserve?.length ?? 0} de 7</dd>
            </div>
            {(
              [
                ["generated", "Artigos gerados"],
                ["delivered", "Entregues ao Studio"],
                ["review", "Aguardando revisão no Studio"],
                ["integrationFailures", "Falhas de integração"],
                ["validationFailures", "Impedimentos editoriais"],
              ] as const
            ).map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{data.counts[key] ?? "—"}</dd>
              </div>
            ))}
          </dl>
          {data.lastBlock && <p>Último impedimento · {data.lastBlock}</p>}
          {!data.available && (
            <p className="notice">
              A execução requer Workers AI e a integração com o Studio
              configurados.
            </p>
          )}
          <Eligibility report={eligibility} error={eligibilityError} />
          <section className="pub-card" aria-label="Reserva de pautas">
            <h2>Reserva de pautas</h2>
            <button
              className="secondary-button"
              disabled={!data.available || busy}
              onClick={() =>
                void perform("Atualizando reserva…", async () => {
                  const result = await api.refreshEditorialReserve();
                  return `Pautas na reserva: ${result.reserve.length}.`;
                })
              }
            >
              Atualizar reserva
            </button>
            <p>
              De segunda a sexta, a reserva é reavaliada às 06h, a preparação
              começa às 07h e a entrega ao Studio é prevista para as 08h de
              Fortaleza.
            </p>
            {!data.reserve?.length && (
              <p>Aguardando referências para formar a reserva.</p>
            )}
            <ul className="editorial-list">
              {data.reserve?.map((topic) => (
                <li key={topic.id}>
                  <span
                    className={`editorial-relevance ${topic.relevance === "Em alta" ? "trending" : topic.relevance === "Reflexão" ? "reflection" : "retrospective"}`}
                  >
                    {topic.relevance}
                  </span>
                  <h3>{topic.theme}</h3>
                  {topic.expiresAt && (
                    <p>Válida até {editorialDate(topic.expiresAt)}.</p>
                  )}
                  {topic.blockedReason && <p>{topic.blockedReason}</p>}
                  <References sources={topic.sources} />
                </li>
              ))}
            </ul>
          </section>
          {lastArticle && (
            <article className="pub-card">
              <h2>Último rascunho confirmado no Studio</h2>
              <h3>{lastArticle.title}</h3>
              <RunDetails run={lastArticle} />
            </article>
          )}
          <section className="pub-card" aria-labelledby="editorial-history">
            <h2 id="editorial-history">Histórico editorial</h2>
            {data.history.length === 0 && <p>Nenhuma execução registrada.</p>}
            <ul className="editorial-list">
              {data.history.map((run) => (
                <li key={run.id}>
                  <strong>
                    <time dateTime={run.date}>{date(run.date)}</time>
                    {run.kind === "homologation" && " · Homologação"}
                    {run.title && ` · ${run.title}`}
                    {run.bodyCharacters != null &&
                      ` · ${run.bodyCharacters.toLocaleString("pt-BR")} caracteres`}
                  </strong>
                  <RunDetails run={run} />
                  {run.canRetry && (
                    <button
                      className="secondary-button"
                      disabled={!data.available || busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Reprocessar a execução de ${date(run.date)}?`,
                          )
                        )
                          void perform("Reprocessando execução…", async () => {
                            const retried = await api.retryEditorialRun(run.id);
                            return `Reprocessamento · ${statuses[retried.status]}.`;
                          });
                      }}
                    >
                      {run.reviewState
                        ? "Reenviar ao Studio"
                        : "Reprocessar falha"}
                    </button>
                  )}
                  {run.canRegenerate && (
                    <button
                      className="secondary-button"
                      disabled={!data.available || busy}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Regenerar somente a execução de ${date(run.date)} com novas fontes elegíveis?`,
                          )
                        )
                          void perform("Regenerando execução…", async () => {
                            const result = await api.regenerateEditorialRun(
                              run.id,
                            );
                            return `Regeneração · ${statuses[result.status]}.`;
                          });
                      }}
                    >
                      Regenerar execução
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </section>
  );
}
