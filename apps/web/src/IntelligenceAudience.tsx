import { useEffect, useState } from "react";
import type {
  AudienceDimension,
  IntelligenceState,
} from "../../../packages/contracts/intelligence";
import { SourceState } from "./intelligence-components";

const breakdowns: Record<AudienceDimension, string> = {
  acquisition: "Origem e canais",
  country: "Países",
  city: "Cidades",
  device: "Dispositivos",
  landing: "Páginas de entrada",
  language: "Idioma do navegador",
  returning: "Usuários recorrentes",
};
const format = new Intl.NumberFormat("pt-BR");
const percent = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  maximumFractionDigits: 1,
});

type Audience = {
  state: IntelligenceState;
  stale: boolean;
  effective: { start: string; end: string; timeZone: string } | null;
  coverage: { complete: boolean; omitted: number };
  items: Array<{
    label: string;
    activeUsers: number | null;
    sessions: number | null;
    engagementRate: number | null;
    totalUsers: number | null;
  }>;
};

export default function IntelligenceAudience({
  query,
  newUsers,
  disabled,
  onRefresh,
}: {
  query: string;
  newUsers?: number | null;
  disabled: boolean;
  onRefresh: (dimension: AudienceDimension) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [dimension, setDimension] = useState<AudienceDimension>("acquisition");
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    data: Audience | null;
  } | null>(null);
  const key = `${query}&dimension=${dimension}`;
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch(`/api/intelligence/audience?${key}`, {
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error("audience_unavailable");
        return response.json() as Promise<Audience>;
      })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key, data: null });
      });
    return () => controller.abort();
  }, [key, open, reload]);

  const current = result?.key === key ? result : null;
  const data = current?.data;
  const state = data
    ? data.stale && data.items.length
      ? "delayed"
      : data.state
    : current
      ? "unavailable"
      : "pending";
  return (
    <article className="intel-panel" id="audiencia">
      <h3>Audiência</h3>
      <dl>
        <div>
          <dt>Novos usuários</dt>
          <dd>{newUsers == null ? "—" : format.format(newUsers)}</dd>
        </div>
        <div>
          <dt>Em tempo real</dt>
          <dd>
            <SourceState state="conditioned" /> · stream exclusivo não
            confirmado
          </dd>
        </div>
      </dl>
      <details
        className="intel-audience"
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary>Recortes de audiência</summary>
        {open && (
          <>
            <div className="intel-controls intel-audience-controls">
              <label>
                Recorte
                <select
                  value={dimension}
                  onChange={(e) =>
                    setDimension(e.target.value as AudienceDimension)
                  }
                >
                  {Object.entries(breakdowns).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="quiet-button"
                disabled={disabled}
                onClick={() => void onRefresh(dimension)}
              >
                Solicitar atualização
              </button>
              <button
                type="button"
                className="quiet-button"
                onClick={() => setReload((value) => value + 1)}
              >
                Consultar cache
              </button>
            </div>
            <p className="intel-panel-lead" aria-live="polite">
              <SourceState state={state} />
              {data?.effective &&
                ` · ${data.effective.start} – ${data.effective.end} · ${data.effective.timeZone}`}
            </p>
            {data?.items.length ? (
              <ol className="intel-query-list">
                {data.items.map(
                  ({
                    label,
                    activeUsers,
                    sessions,
                    engagementRate,
                    totalUsers,
                  }) => (
                    <li key={label}>
                      <span>
                        {label}
                        {totalUsers !== null &&
                          ` · ${format.format(totalUsers)}`}
                      </span>
                      <small>
                        {[
                          activeUsers === null
                            ? null
                            : `${format.format(activeUsers)} usuários ativos`,
                          sessions === null
                            ? null
                            : `${format.format(sessions)} sessões`,
                          engagementRate === null
                            ? null
                            : `${percent.format(engagementRate)} de engajamento`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </li>
                  ),
                )}
              </ol>
            ) : (
              <p className="intel-note">
                {state === "confirmed_zero"
                  ? "Zero ocorrências na janela do relatório."
                  : "Nenhum grupo disponível para este recorte."}
              </p>
            )}
            {dimension === "city" && (
              <p className="intel-note">
                Cidades com menos de cinco usuários ativos são omitidas.
              </p>
            )}
            {dimension === "returning" && (
              <p className="intel-note">
                Um usuário pode aparecer como novo e recorrente no mesmo
                período.
              </p>
            )}
            {data?.items.length && !data.coverage.complete ? (
              <p className="intel-note">Exibição parcial dos grupos.</p>
            ) : null}
          </>
        )}
      </details>
    </article>
  );
}
