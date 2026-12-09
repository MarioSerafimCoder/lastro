import { ArrowUpRight, Info } from "lucide-react";

const format = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const stateLabel: Record<string, string> = {
  available: "Atualizado", confirmed_zero: "Zero confirmado", pending: "Aguardando dados",
  unavailable: "Indisponível", delayed: "Atrasado", error: "Erro na fonte",
  privacy: "Privacidade", insufficient: "Amostra insuficiente", quota_blocked: "Pausa por cota",
  conditioned: "Dependência pendente",
};
export function SourceState({ state, detail }: { state: string; detail?: string }) {
  return <span className={`intel-state intel-state-${state}`} title={detail}>{stateLabel[state] ?? "Estado desconhecido"}</span>;
}
export function MetricCard({ title, value, unit, state, note }: { title: string; value: number | null; unit: string; state: string; note: string }) {
  const shown = value === null ? (state === "confirmed_zero" ? "0" : "—") : format.format(value);
  return <article className="intel-metric" data-state={state}>
    <div className="intel-metric-heading"><h3>{title}</h3><SourceState state={state} /></div>
    <p className="intel-value">{shown}<span>{value === null ? "" : unit}</span></p>
    <p className="intel-note">{note}</p>
  </article>;
}
export function SectionIntro({ eyebrow, title, children }: { eyebrow: string; title: string; children: React.ReactNode }) {
  return <header className="intel-section-intro"><span>{eyebrow}</span><h2>{title}</h2><p>{children}</p></header>;
}
export function EvidenceNote({ children }: { children: React.ReactNode }) {
  return <p className="intel-evidence"><Info size={15} aria-hidden="true" /> <span>{children}</span></p>;
}
export function EmptyPanel({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="intel-empty"><span className="intel-empty-mark" aria-hidden="true">—</span><div><h3>{title}</h3><p>{children}</p></div></div>;
}
export function JumpLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <a className="intel-jump" href={href}>{children}<ArrowUpRight size={15} aria-hidden="true" /></a>;
}
