import { z } from "zod";
import {
  EDITORIAL_ARTICLES,
  EDITORIAL_MEMORY,
  EDITORIAL_REVIEW_QUEUE,
  EDITORIAL_RESERVE_DELIVERY,
  EDITORIAL_VERSION,
  editorialId,
  criticalEditorialRules,
  editorialFindingLabel,
  type EditorialFinding,
  parseEditorialArticle,
  editorialBodyCharacters,
  editorialReferences,
  EDITORIAL_MIN_CHARACTERS,
  editorialUrl,
  type EditorialArticle,
  type EditorialMemory,
  type EditorialReceipt,
  type EditorialReference,
} from "../packages/contracts/editorial-article";
import type {
  EditorialEligibility,
  EditorialOverview,
  EditorialRun,
  EditorialRunStatus,
} from "../packages/contracts/editorial-autopilot";
import { first, id, rows, stmt } from "./db";
import type { Env } from "./env";
import { ApiFault } from "./errors";
import { cachedEditorialSignal } from "./intelligence";
import { remote, RemoteIntegrationFault } from "./integration";
import { editorialDay } from "./schedule";
import { googleTrends, googleTrendsStatus } from "./google-trends";
import {
  editorialCandidates,
  editorialCombination,
  type SourceEvidence,
  type EditorialSourceHistory,
  inspectEditorialCandidates,
  repeatsArticle,
  selectEditorialSources,
  matchesEditorialTrend,
  sourceFingerprint,
  type SelectedSource,
} from "./editorial-sources";
import {
  editorialPayload,
  EDITORIAL_MODEL,
  EDITORIAL_RESERVATION,
  completeEditorialArticle,
  measuredEditorialCost,
  generationSchema,
  inspectGeneratedArticle,
  inspectEditorialReport,
  editorialVerificationFindings,
  generateEditorialArticle,
  editorialContextSchema,
  type EditorialBrief,
  reserveEditorialBudget,
  verifyEditorialArticle,
} from "./editorial-generation";

export const EDITORIAL_CRON = "0,13,17,43,47 * * * *";
const maxAttempts = 4;
const leaseMs = 16 * 60_000; // Scheduled Workers can live up to 15 minutes.
const reasons = {
  sources:
    "O Radar ainda não encontrou referências autorizadas de publicações independentes que sustentem a mesma pauta.",
  sources_exhausted:
    "As combinações viáveis foram usadas ou rejeitadas recentemente. Aguardando novas evidências.",
  editorial_review: "O rascunho requer revisão editorial.",
  reserve_pending: "O envio da pauta da reserva aguarda confirmação do Studio.",
  reserve_delivered: "Pauta da reserva entregue para redação.",
  reserve_empty: "A reserva de pautas inéditas foi esgotada.",
  critical:
    "O conteúdo foi isolado por falta de suporte factual ou por restrição de segurança.",
  memory: "O Studio não conseguiu fornecer a memória editorial.",
  budget: "Orçamento de Workers AI indisponível.",
  repeat: "Título ou argumento muito próximo de um texto recente.",
  generation: "A chamada à IA falhou.",
  interrupted: "A execução foi interrompida após iniciar a inferência.",
  generation_format: "O modelo não devolveu os campos exigidos.",
  verification_format: "O verificador devolveu uma resposta inválida.",
  length:
    "O corpo editorial ficou fora do intervalo de 1.900 a 2.000 caracteres.",
  length_long: "O corpo editorial excedeu 2.000 caracteres.",
  verification:
    "O artigo não passou nas verificações de formato, originalidade ou suporte factual.",
  permission: "Uma referência perdeu autorização ou mudou durante a execução.",
  studio: "Envio ao Studio indisponível. O artigo foi preservado para reenvio.",
  authentication:
    "O Studio recusou a autenticação da integração. Revise a configuração antes de reenviar.",
  conflict:
    "O Studio encontrou um conflito com esse rascunho. Revise a execução antes de tentar novamente.",
  deleted: "O rascunho associado foi excluído no Studio.",
  contract:
    "O Studio recusou o contrato ou o rascunho correspondente foi excluído.",
  technical: "Falha técnica durante a pesquisa.",
  expired: "A data editorial encerrou antes da geração.",
  alternatives:
    "A primeira pauta foi reprovada e nenhuma alternativa elegível foi encontrada.",
};
type Reason = keyof typeof reasons;
type RunRow = {
  kind: "daily" | "homologation";
  verified_payload_sha256: string | null;
  release_at: number;
  relevance: EditorialRun["relevance"] | null;
  category: EditorialArticle["category"] | null;
  draft_json: string | null;
  draft_original: string | null;
  content_version: number;
  generation_usage: string | null;
  completion_usage: string | null;
  verification_usage: string | null;
  budget_day: string | null;
  completion_started: number | null;
  verification_started: number | null;
  verification_json: string | null;
  diagnostics: string | null;
  recovery_requested_at: number | null;
  delivery_started: number | null;
  alternative_requested: 0 | 1;
  id: string;
  editorial_date: string;
  status: EditorialRunStatus;
  started_at: number;
  updated_at: number;
  attempts: number;
  next_at: number | null;
  lease_token: string | null;
  lease_until: number;
  reason: Reason | null;
  theme: string | null;
  sources_json: string | null;
  payload: string | null;
  receipt: string | null;
  body_characters: number | null;
};
const memorySchema = z.strictObject({
  version: z.literal(EDITORIAL_VERSION),
  items: z
    .array(
      z.strictObject({
        title: z.string().min(1).max(160),
        summary: z.string().max(300),
        argument: z.string().max(600),
      }),
    )
    .max(30),
  context: editorialContextSchema.optional(),
});
const receiptSchema = z.strictObject({
  version: z.literal(EDITORIAL_VERSION),
  id: z.string().regex(editorialId),
  revision: z.number().int().positive(),
  adminUrl: z.string(),
});
const reviewQueueSchema = z.strictObject({
  version: z.literal(EDITORIAL_VERSION),
  pending: z.number().int().nonnegative(),
});
const editorialSignalsSchema = z.object({
  queryOpportunities: z
    .array(z.object({ key: z.string(), impressions: z.number() }))
    .max(10),
  opportunities: z
    .array(
      z.object({
        key: z.string(),
        ga4: z.object({ sessions: z.number() }).nullable(),
      }),
    )
    .max(10),
});
const editorialIntegrationAvailable = (env: Env) =>
  env.EDITORIAL_AUTOPILOT_FREE_CONFIRMED === "true" &&
  env.INTEGRATION_ENABLED === "true" &&
  !!env.STUDIO_ORIGIN &&
  (env.STUDIO_INTEGRATION_SECRET?.length ?? 0) >= 32;
const available = (env: Env) => editorialIntegrationAvailable(env) && !!env.AI;
const reserveDeliveryAvailable = (env: Env) =>
  env.EDITORIAL_RESERVE_DELIVERY_ENABLED === "true" && editorialIntegrationAvailable(env);
const iso = (at: number) => new Date(at).toISOString();
const payloadDigest = async (payload: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload)),
    ),
  )
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
const editorialStart = (date: string) => Date.parse(date + "T08:00:00-03:00");
const editorialPreparation = (date: string) => editorialStart(date) - 3600000;
const editorialWeekday = (date: string) => {
  const weekday = new Date(date + "T12:00:00Z").getUTCDay();
  return weekday >= 1 && weekday <= 5;
};

export function nextEditorialExecution(at: number) {
  let next = editorialStart(editorialDay(at));
  while (next <= at || !editorialWeekday(editorialDay(next))) next += 86400000;
  return next;
}
function checkAvailable(env: Env) {
  if (!available(env))
    throw new ApiFault(
      503,
      "editorial_unavailable",
      "Configure Workers AI, franquia e integração com o Studio para usar o autopiloto.",
    );
}
const researchRetryReasons: Reason[] = [
  "sources",
  "sources_exhausted",
  "memory",
  "budget",
  "technical",
];
const canRetry = (run: RunRow, today: string) =>
  (run.kind !== "daily" || editorialWeekday(today)) &&
  (run.status === "failed" || run.status === "skipped") &&
  (run.payload
    ? ["studio", "authentication"].includes(run.reason ?? "")
    : run.draft_json
      ? run.reason === "technical"
      : (run.editorial_date === today || !!run.recovery_requested_at) &&
        (run.attempts < maxAttempts ||
          run.reason === "sources" ||
          run.reason === "sources_exhausted") &&
        run.reason !== null &&
        researchRetryReasons.includes(run.reason));

const legacyRecoveryReasons: Reason[] = [
  "length",
  "length_long",
  "verification",
  "verification_format",
  "generation_format",
  "generation",
  "interrupted",
  "repeat",
  "sources",
];
const canRegenerate = (run: RunRow, today: string) =>
  (run.kind !== "daily" || editorialWeekday(today)) &&
  run.editorial_date <= today &&
  run.category === null &&
  (run.editorial_date < today || run.reason !== "sources") &&
  !run.payload &&
  !run.receipt &&
  !run.draft_original &&
  !run.recovery_requested_at &&
  !run.lease_token &&
  run.next_at === null &&
  (run.status === "failed" ||
    run.status === "needs_review" ||
    run.status === "skipped") &&
  run.reason !== null &&
  legacyRecoveryReasons.includes(run.reason);

function runView(run: RunRow, today: string): EditorialRun {
  const sources: SelectedSource[] = run.sources_json
    ? JSON.parse(run.sources_json)
    : [];
  const article: EditorialArticle | null = run.payload
    ? JSON.parse(run.payload)
    : null;
  return {
    kind: run.kind,
    startedAt: iso(run.recovery_requested_at ?? run.started_at),
    contentVersion: run.content_version || (article ? 1 : null),
    findings: run.diagnostics ? JSON.parse(run.diagnostics) : [],
    reviewState: article
      ? (article.review ? "needs_review" : "ready")
      : run.reason === "reserve_delivered" ? "needs_review" : null,
    canRegenerate: canRegenerate(run, today),
    recoveredAt: run.recovery_requested_at
      ? iso(run.recovery_requested_at)
      : null,
    relevance: run.relevance ?? undefined,
    id: run.id,
    bodyCharacters:
      run.body_characters ??
      (article
        ? editorialBodyCharacters(
            article.markdown.slice(
              0,
              -editorialReferences(article.references).length,
            ),
          )
        : null),
    date: run.editorial_date,
    updatedAt: iso(run.updated_at),
    status: run.status,
    title:
      article?.title ??
      (run.reason === "reserve_delivered" ? run.theme :
        run.draft_json ? JSON.parse(run.draft_json).title : null),
    theme: run.theme,
    sources: sources.map(({ reference }) => reference),
    studio: run.receipt ? JSON.parse(run.receipt) : null,
    attempts: run.attempts,
    reason: run.reason ? reasons[run.reason] : null,
    retryAt:
      run.next_at !== null && run.status === "failed" ? iso(run.next_at) : null,
    canRetry: canRetry(run, today),
  };
}

export async function editorialOverview(
  env: Env,
  at = Date.now(),
): Promise<EditorialOverview> {
  const [setting, history, lastDraft, reserve, counts, lastRun, lastBlock] =
    await Promise.all([
      first<{ enabled: number }>(
        env.DB,
        "SELECT enabled FROM editorial_autopilot_settings WHERE id=1",
      ),
      rows<RunRow>(
        env.DB,
        "SELECT * FROM editorial_autopilot_runs ORDER BY editorial_date DESC,updated_at DESC,id DESC LIMIT 30",
      ),
      first<RunRow>(
        env.DB,
        "SELECT * FROM editorial_autopilot_runs WHERE status='draft_created' ORDER BY editorial_date DESC,updated_at DESC,id DESC LIMIT 1",
      ),
      rows<{
        id: string;
        theme: string;
        category: string;
        relevance: string;
        created_at: number;
        expires_at: number;
        sources_json: string;
      }>(
        env.DB,
        "SELECT * FROM editorial_topic_reserve WHERE expires_at>? ORDER BY created_at,id",
        at,
      ),
      first<EditorialOverview["counts"]>(
        env.DB,
        `SELECT count(CASE WHEN draft_json IS NOT NULL OR payload IS NOT NULL
                       OR body_characters IS NOT NULL THEN 1 END) AS generated,
              count(receipt) AS delivered,
              count(CASE WHEN receipt IS NOT NULL AND (json_extract(payload,'$.review.state')='needs_review'
                OR reason='reserve_delivered') THEN 1 END) AS review,
              count(CASE WHEN status='failed' AND reason IN ('studio','authentication','contract','conflict','deleted') THEN 1 END) AS integrationFailures,
              count(CASE WHEN diagnostics IS NOT NULL AND diagnostics<>'[]'
                      OR reason IN ('verification','verification_format','length','length_long','repeat','generation_format','permission') THEN 1 END) AS validationFailures
       FROM editorial_autopilot_runs`,
      ),
      first<RunRow>(
        env.DB,
        "SELECT * FROM editorial_autopilot_runs ORDER BY COALESCE(recovery_requested_at,started_at) DESC,id DESC LIMIT 1",
      ),
      first<RunRow>(
        env.DB,
        "SELECT * FROM editorial_autopilot_runs WHERE reason IS NOT NULL AND reason<>'reserve_delivered' ORDER BY updated_at DESC,id DESC LIMIT 1",
      ),
    ]);
  const enabled = !!setting?.enabled,
    configured = available(env) || reserveDeliveryAvailable(env),
    today = editorialDay(at);
  let pendingReview = counts!.review;
  if (pendingReview && configured) {
    try {
      pendingReview = reviewQueueSchema.parse(
        await remote(env, "studio", EDITORIAL_REVIEW_QUEUE),
      ).pending;
    } catch {
      pendingReview = null;
    }
  }
  const topics = reserve.map((item) => ({
    id: item.id,
    theme: item.theme,
    category: item.category,
    relevance: item.relevance,
    validatedAt: iso(item.created_at),
    expiresAt: iso(item.expires_at),
    sources: JSON.parse(item.sources_json) as EditorialReference[],
  }));
  const reservedIds = topics.flatMap(({ sources }) =>
    sources.map((s) => s.contentId),
  );
  const validIds = new Set(
    reservedIds.length
      ? (await editorialCandidates(env.DB, at, reservedIds)).map(
          (s) => s.reference.contentId,
        )
      : [],
  );
  return {
    reserve: topics.map((topic) => ({
      ...topic,
      blockedReason: topic.sources.every((s) => validIds.has(s.contentId))
        ? undefined
        : "Uma referência da reserva perdeu elegibilidade.",
    })),
    counts: { ...counts!, review: pendingReview },
    lastRunAt: lastRun
      ? iso(lastRun.recovery_requested_at ?? lastRun.started_at)
      : null,
    lastBlock: lastBlock?.reason
      ? ["editorial_review", "critical", "verification"].includes(
          lastBlock.reason,
        )
        ? (runView(lastBlock, today).findings.map(editorialFindingLabel)[0] ??
          reasons[lastBlock.reason])
        : reasons[lastBlock.reason]
      : null,
    available: configured,
    enabled,
    nextExecution:
      enabled && configured ? iso(nextEditorialExecution(at)) : null,
    history: history.map((run) => runView(run, today)),
    latestDraft: lastDraft ? runView(lastDraft, today) : null,
  };
}

export async function setEditorialAutomation(env: Env, enabled: boolean) {
  if (enabled && !reserveDeliveryAvailable(env)) checkAvailable(env);
  await stmt(
    env.DB,
    "UPDATE editorial_autopilot_settings SET enabled=? WHERE id=1",
    Number(enabled),
  ).run();
  return { enabled };
}

async function enqueue(env: Env, at: number, automatic: boolean) {
  const date = editorialDay(at);
  const queued = await first<RunRow>(
    env.DB,
    `INSERT INTO editorial_autopilot_runs
    (id,editorial_date,status,started_at,updated_at,next_at,release_at)
    SELECT ?,?,'scheduled',?,?,?,? WHERE ?=0 OR (SELECT enabled FROM editorial_autopilot_settings WHERE id=1)=1
    ON CONFLICT(editorial_date) WHERE kind='daily' DO NOTHING RETURNING *`,
    id(),
    date,
    at,
    at,
    at,
    automatic ? editorialStart(date) : 0,
    Number(automatic),
  );
  return (
    queued ??
    first<RunRow>(
      env.DB,
      "SELECT * FROM editorial_autopilot_runs WHERE editorial_date=? AND kind='daily'",
      date,
    )
  );
}

export async function queueEditorialRun(env: Env, at = Date.now()) {
  checkAvailable(env);
  if (!editorialWeekday(editorialDay(at)))
    throw new ApiFault(
      409,
      "editorial_weekend",
      "A edição diária roda de segunda a sexta-feira.",
    );
  const run = await enqueue(env, at, false);
  return runView(run!, editorialDay(at));
}

export async function queueEditorialHomologation(
  env: Env,
  runId: string,
  at = Date.now(),
) {
  checkAvailable(env);
  const date = editorialDay(at);
  const run =
    (await first<RunRow>(
      env.DB,
      `INSERT INTO editorial_autopilot_runs
      (id,editorial_date,kind,status,started_at,updated_at,next_at)
      VALUES (?,?,'homologation','scheduled',?,?,?)
      ON CONFLICT(id) DO NOTHING RETURNING *`,
      runId,
      date,
      at,
      at,
      at,
    )) ??
    (await first<RunRow>(
      env.DB,
      "SELECT * FROM editorial_autopilot_runs WHERE id=? AND kind='homologation'",
      runId,
    ));
  if (!run)
    throw new ApiFault(
      409,
      "editorial_run_conflict",
      "Identificador de execução indisponível.",
    );
  return runView(run, date);
}

export async function dispatchEditorialHomologation(
  env: Env,
  runId: string,
  authorization: string | undefined,
) {
  const token = authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!editorialId.test(runId) || !token)
    throw new ApiFault(
      401,
      "editorial_dispatch_denied",
      "Autorização de despacho inválida.",
    );
  checkAvailable(env);
  const at = Date.now();
  const row = await first<RunRow>(
    env.DB,
    `UPDATE editorial_autopilot_runs SET dispatch_hash=NULL,dispatch_expires_at=NULL
     WHERE id=? AND kind='homologation' AND status='scheduled' AND attempts=0
       AND editorial_date=? AND dispatch_hash=? AND dispatch_expires_at>? RETURNING *`,
    runId,
    editorialDay(at),
    await payloadDigest(token),
    at,
  );
  if (!row)
    throw new ApiFault(
      401,
      "editorial_dispatch_denied",
      "Autorização de despacho inválida.",
    );
  return processRequestedEditorial(env, runView(row, editorialDay(at)));
}

export async function retryEditorialRun(
  env: Env,
  runId: string,
  at = Date.now(),
) {
  checkAvailable(env);
  const current = await first<RunRow>(
    env.DB,
    "SELECT * FROM editorial_autopilot_runs WHERE id=?",
    runId,
  );
  const result =
    current &&
    canRetry(current, editorialDay(at)) &&
    (await first<RunRow>(
      env.DB,
      `UPDATE editorial_autopilot_runs SET status='scheduled',updated_at=?,next_at=?
      WHERE id=? AND status=? AND attempts=? AND lease_token IS NULL RETURNING *`,
      at,
      at,
      runId,
      current.status,
      current.attempts,
    ));
  if (!result)
    throw new ApiFault(
      409,
      "editorial_not_retryable",
      "Execução indisponível para reprocessamento.",
    );
  return runView(result, editorialDay(at));
}

export async function regenerateEditorialRun(
  env: Env,
  runId: string,
  at = Date.now(),
) {
  checkAvailable(env);
  const run = await first<RunRow>(
    env.DB,
    "SELECT * FROM editorial_autopilot_runs WHERE id=?",
    runId,
  );
  if (run && canRegenerate(run, editorialDay(at))) {
    const result = await env.DB.batch<RunRow>([
      stmt(
        env.DB,
        `INSERT INTO editorial_autopilot_recoveries
        SELECT id,?,status,reason,attempts,updated_at,model,theme,relevance,sources_json,body_characters,
          generation_usage,completion_usage,verification_usage,verification_findings,
          budget_day,reserved_neurons,settlement_neurons
        FROM editorial_autopilot_runs WHERE id=? AND status=? AND updated_at=? AND recovery_requested_at IS NULL
        ON CONFLICT DO NOTHING`,
        at,
        runId,
        run.status,
        run.updated_at,
      ),
      stmt(
        env.DB,
        `UPDATE editorial_autopilot_runs
        SET status='scheduled',reason=NULL,recovery_requested_at=?,updated_at=?,next_at=?,
          attempts=0,body_characters=NULL,theme=NULL,sources_json=NULL,relevance=NULL,
          generation_usage=NULL,completion_usage=NULL,verification_usage=NULL,verification_findings=NULL,
          budget_day=NULL,reserved_neurons=NULL,settlement_neurons=NULL
        WHERE id=? AND status=? AND updated_at=? AND recovery_requested_at IS NULL
          AND EXISTS(SELECT 1 FROM editorial_autopilot_recoveries WHERE run_id=? AND requested_at=?)
        RETURNING *`,
        at,
        at,
        at,
        runId,
        run.status,
        run.updated_at,
        runId,
        at,
      ),
    ]);
    if (result[1].results[0])
      return runView(result[1].results[0], editorialDay(at));
  }
  throw new ApiFault(
    409,
    "editorial_not_regenerable",
    "Execução indisponível para regeneração.",
  );
}

export async function processRequestedEditorial(env: Env, run: EditorialRun) {
  if (run.status !== "scheduled") return run;
  await runEditorialQueue(env, Date.now(), run.id);
  const current = await first<RunRow>(
    env.DB,
    "SELECT * FROM editorial_autopilot_runs WHERE id=?",
    run.id,
  );
  return current ? runView(current, editorialDay()) : run;
}

async function savedEditorialMemory(env: Env, at: number, exclude?: string) {
  const past = await rows<{
    sources_json: string | null;
    memory: string | null;
    theme: string | null;
    seen: number;
    rejected: number;
    delivered: number;
  }>(
    env.DB,
    `
    SELECT sources_json, CASE WHEN status<>'draft_created' AND COALESCE(payload,draft_json) IS NOT NULL
      THEN json_object('title',json_extract(COALESCE(payload,draft_json),'$.title'),
        'summary',json_extract(COALESCE(payload,draft_json),'$.summary'),
        'argument',json_extract(COALESCE(payload,draft_json),'$.argument')) END memory,
      theme, COALESCE(recovery_requested_at,started_at) AS seen,
      (status='needs_review' OR json_extract(payload,'$.review.state')='needs_review') AS rejected,
      (payload IS NOT NULL) AS delivered
    FROM editorial_autopilot_runs WHERE (sources_json IS NOT NULL OR payload IS NOT NULL) AND id<>?
    UNION ALL SELECT previous_sources,NULL,previous_theme,requested_at,1,0
      FROM editorial_autopilot_recoveries WHERE previous_sources IS NOT NULL
    UNION ALL SELECT sources_json,
      CASE WHEN draft_json IS NOT NULL THEN json_object(
        'title',json_extract(draft_json,'$.title'),
        'summary',json_extract(draft_json,'$.summary'),
        'argument',json_extract(draft_json,'$.argument')) END,
      theme,rejected_at,1,0 FROM editorial_autopilot_rejections
    ORDER BY seen DESC LIMIT 60`,
    exclude ?? "",
  );
  const history: EditorialMemory[] = [];
  const sources: EditorialReference[] = [];
  const rejected = new Set<string>();
  const recentThemes = new Map<string, number>();
  for (const row of past) {
    const refs = row.sources_json
      ? (JSON.parse(row.sources_json) as SelectedSource[]).map(
          ({ reference }) => reference,
        )
      : [];
    if (row.memory) history.push(JSON.parse(row.memory));
    if (row.delivered) sources.push(...refs);
    if (at - row.seen < 7 * 86400000) {
      if (row.rejected && refs.length) rejected.add(editorialCombination(refs));
      if (row.theme)
        recentThemes.set(row.theme, (recentThemes.get(row.theme) ?? 0) + 1);
    }
  }
  const sourceHistory: EditorialSourceHistory = { rejected, recentThemes };
  return { history, sources, sourceHistory };
}

async function editorialMemory(
  env: Env,
  at: number,
  exclude?: string,
  contextual = false,
) {
  const [external, local] = await Promise.all([
    remote(env, "studio", EDITORIAL_MEMORY + (contextual ? "?context=4" : "")),
    savedEditorialMemory(env, at, exclude),
  ]);
  const { items, context } = memorySchema.parse(external);
  return {
    ...local,
    history: [...items, ...local.history],
    context: context && {
      ...context,
      recentAngles: [
        ...local.history.slice(0, 2).map(({ title, argument }) => ({
          title: title.slice(0, 100),
          angle: argument.slice(0, 160),
        })),
        ...context.recentAngles,
      ].slice(0, 5),
    },
  };
}

async function editorialSignal(
  env: Env,
  context: NonNullable<Awaited<ReturnType<typeof editorialMemory>>["context"]>,
  at: number,
) {
  return cachedEditorialSignal(env, context, at);
}

export async function editorialEligibility(
  env: Env,
  at = Date.now(),
): Promise<EditorialEligibility> {
  const [inspected, memory, trendResult, collection] = await Promise.all([
    inspectEditorialCandidates(env.DB, at),
    savedEditorialMemory(env, at),
    googleTrendsStatus(at),
    rows<{ name: string; last_success: string | null; error: string | null }>(
      env.DB,
      `SELECT s.name,s.last_success_at last_success,r.error
       FROM sources s LEFT JOIN ingestion_runs r ON r.id=(
         SELECT id FROM ingestion_runs WHERE source_id=s.id
         ORDER BY started_at DESC,id DESC LIMIT 1)
       WHERE s.status='approved' AND json_extract(s.config_json,'$.metadataAllowed')=1
       ORDER BY s.name`,
    ),
  ]);
  const trends = trendResult.items;
  const candidates = inspected.flatMap(({ candidate }) =>
    candidate ? [candidate] : [],
  );
  const recent = inspected.filter((item) => item.recent);
  const exclusions = new Map<
    string,
    EditorialEligibility["exclusions"][number]
  >();
  for (const { reason, title, publication, url } of recent) {
    if (!reason) continue;
    const group = exclusions.get(reason) ?? { reason, count: 0, examples: [] };
    group.count++;
    if (group.examples.length < 2)
      group.examples.push({
        title,
        publication,
        url: editorialUrl(url) ? url : null,
      });
    exclusions.set(reason, group);
  }
  const group = selectEditorialSources(
    candidates,
    memory.history,
    memory.sources,
    at,
    trends.map((trend) => trend.title),
    true,
    memory.sourceHistory,
  );
  return {
    trendsAvailable: trendResult.regions.some((region) => region.available),
    trendsError: trendResult.regions.every((region) => region.available)
      ? null
      : "Consulta indisponível em um ou mais países.",
    trendRegions: trendResult.regions,
    collection: {
      active: collection.length,
      functional: collection.filter(
        (source) => source.last_success && !source.error,
      ).length,
      issues: collection
        .filter((source) => source.error || !source.last_success)
        .map((source) => ({
          name: source.name,
          reason:
            source.error === "upstream_403"
              ? "O provedor recusou a coleta (HTTP 403)."
              : source.error
                ? "A última tentativa de coleta falhou."
                : "Aguardando a primeira coleta bem-sucedida.",
        })),
    },
    trends,
    recent: {
      references: recent.length,
      rssDescriptions: recent.filter(({ hasDescription }) => hasDescription)
        .length,
      eligible: recent.filter(({ candidate }) => candidate).length,
    },
    eligible: candidates.length,
    publications: new Set(candidates.map(({ reference }) => reference.sourceId))
      .size,
    exclusions: [...exclusions.values()].sort((a, b) => b.count - a.count),
    selection: group
      ? {
          theme: group.theme,
          sources: group.sources.map(({ reference }) => reference),
        }
      : null,
  };
}

export async function runEditorialQueue(
  env: Env,
  at = Date.now(),
  targetRun?: string,
) {
  if (!available(env)) return;
  const today = editorialDay(at),
    token = id();
  // An ambiguous initial inference is never replayed. A saved draft can
  // continue even after midnight, using only work the reservation still covers.
  await stmt(
    env.DB,
    `UPDATE editorial_autopilot_runs
      SET status=CASE WHEN status IN ('generating','validating') THEN 'needs_review'
        WHEN payload IS NULL AND editorial_date<? THEN 'skipped' ELSE 'failed' END,
      reason=CASE WHEN status IN ('generating','validating') THEN 'interrupted'
        WHEN payload IS NOT NULL THEN 'studio' WHEN editorial_date<? THEN 'expired' ELSE 'technical' END,
      next_at=NULL,lease_token=NULL,lease_until=0,updated_at=?
      WHERE (lease_token IS NOT NULL AND lease_until<=? AND
        ((status IN ('generating','validating') AND draft_json IS NULL) OR
          (attempts>=? AND (payload IS NOT NULL OR draft_json IS NULL))))
        OR (payload IS NULL AND draft_json IS NULL AND editorial_date<?
          AND recovery_requested_at IS NULL AND next_at IS NOT NULL AND lease_until<=?)`,
    today,
    today,
    at,
    at,
    maxAttempts,
    today,
    at,
  ).run();
  const run = await first<RunRow>(
    env.DB,
    `UPDATE editorial_autopilot_runs
    SET status=CASE WHEN payload IS NOT NULL THEN 'sending'
      WHEN draft_json IS NOT NULL THEN 'validating' ELSE 'researching' END,
      lease_token=?,lease_until=?,updated_at=?,attempts=attempts+1,reason=NULL,
      dispatch_hash=NULL,dispatch_expires_at=NULL
    WHERE id=(SELECT id FROM editorial_autopilot_runs r WHERE r.lease_until<=?
      AND ((r.next_at<=? AND (r.attempts<? OR (r.status='scheduled' AND
            (r.payload IS NOT NULL OR r.draft_json IS NOT NULL OR r.reason IN ('sources','sources_exhausted')))
             OR (r.status='validating' AND r.draft_json IS NOT NULL)
             OR (r.status='sending' AND r.payload IS NOT NULL AND r.delivery_started IS NULL)))
        OR (r.status='failed' AND r.reason IN ('sources','sources_exhausted') AND r.next_at IS NULL AND EXISTS (
          SELECT 1 FROM synopsis_evidence_cache e
          JOIN sources s ON s.id=e.source_id
          JOIN contents c ON c.source_id=e.source_id AND c.canonical_url=e.canonical_url
          WHERE e.evidence_json IS NOT NULL AND e.block_code IS NULL
            AND e.permission_version=s.synopsis_permission_version AND s.status='approved'
            AND c.editorial_status='approved' AND c.purged_at IS NULL
            AND e.observed_at>strftime('%Y-%m-%dT%H:%M:%fZ',r.updated_at/1000.0,'unixepoch')
        )))
      AND (r.editorial_date=? OR r.recovery_requested_at IS NOT NULL OR r.payload IS NOT NULL OR r.draft_json IS NOT NULL)
      AND r.reason IS NOT 'reserve_pending'
      AND (?=1 OR r.kind='homologation')
      AND (? IS NULL OR r.id=?)
      AND r.status IN ('scheduled','researching','validating','sending','failed')
      AND NOT EXISTS(SELECT 1 FROM editorial_autopilot_runs active WHERE active.lease_until>?)
      ORDER BY (r.payload IS NOT NULL) DESC,(r.draft_json IS NOT NULL) DESC,
        r.editorial_date DESC,r.release_at DESC,r.started_at,r.id LIMIT 1) RETURNING *`,
    token,
    at + leaseMs,
    at,
    at,
    at,
    maxAttempts,
    today,
    Number(editorialWeekday(today)),
    targetRun ?? null,
    targetRun ?? null,
    at,
  );
  if (!run) return;
  const update = (sql: string, ...params: unknown[]) =>
    stmt(
      env.DB,
      `UPDATE editorial_autopilot_runs SET ${sql},updated_at=? WHERE id=? AND lease_token=?`,
      ...params,
      Date.now(),
      run.id,
      token,
    ).run();
  let measuredSpend: number | null = null;
  const finish = (
    status: EditorialRunStatus,
    reason: Reason | null = null,
    retry = false,
  ) =>
    update(
      "status=?,reason=?,next_at=?,settlement_neurons=COALESCE(settlement_neurons,?),lease_token=NULL,lease_until=0",
      status,
      reason,
      retry && run.attempts < maxAttempts ? Date.now() + 15 * 60_000 : null,
      measuredSpend !== null && measuredSpend <= EDITORIAL_RESERVATION
        ? measuredSpend
        : null,
    );

  let payload: EditorialArticle | null = null;
  let sending = !!run.payload;
  let inference = false;
  let savedDraft = !!run.draft_json;
  let verifiedHash = run.verified_payload_sha256;
  const costs = [
    run.generation_usage,
    run.completion_usage,
    run.verification_usage,
  ];
  const settlement = () =>
    measuredSpend !== null && measuredSpend <= EDITORIAL_RESERVATION
      ? measuredSpend
      : null;
  const diagnostics = (findings: EditorialFinding[]) =>
    JSON.stringify([
      ...new Map(findings.map((f) => [JSON.stringify(f), f])).values(),
    ]);
  const scheduledDaily = run.kind === "daily" && run.release_at > 0;
  const reject = async (reason: Reason, findings: EditorialFinding[] = []) => {
    const now = Date.now();
    if (
      !scheduledDaily ||
      run.alternative_requested ||
      run.attempts >= maxAttempts ||
      run.editorial_date !== editorialDay(now) ||
      !editorialWeekday(run.editorial_date) ||
      settlement() === null ||
      findings.some(({ rule }) => rule === "unsafe_content")
    )
      return finish("needs_review", reason);

    // File the rejected revision and settle its reservation before opening the
    // same edition for a new topic. D1 commits all three statements together.
    await env.DB.batch([
      stmt(
        env.DB,
        `INSERT INTO editorial_autopilot_rejections
        SELECT id,?,?,?,COALESCE(json_extract(draft_json,'$.editorial.briefId'),
          json_extract(draft_original,'$.choice.briefId')),theme,sources_json,draft_json,
          json_object('attempt',attempts,'original',json(draft_original),'characters',body_characters,
            'generation',json(generation_usage),'completion',json(completion_usage),
            'verificationUsage',json(verification_usage),'verification',json(verification_json),
            'budgetDay',budget_day,'reserved',reserved_neurons,'settlement',?)
        FROM editorial_autopilot_runs WHERE id=? AND lease_token=? AND payload IS NULL AND receipt IS NULL`,
        now,
        reason,
        diagnostics(findings),
        settlement(),
        run.id,
        token,
      ),
      stmt(
        env.DB,
        "UPDATE editorial_autopilot_runs SET settlement_neurons=? WHERE id=? AND lease_token=? AND payload IS NULL AND receipt IS NULL",
        settlement(),
        run.id,
        token,
      ),
      stmt(
        env.DB,
        `UPDATE editorial_autopilot_runs SET alternative_requested=1,status='failed',reason=?,
          next_at=?,updated_at=?,lease_token=NULL,lease_until=0,
          draft_original=NULL,draft_json=NULL,completion_started=NULL,verification_started=NULL,
          verification_json=NULL,verification_findings=NULL,generation_usage=NULL,completion_usage=NULL,
          verification_usage=NULL,budget_day=NULL,reserved_neurons=NULL,settlement_neurons=NULL
        WHERE id=? AND lease_token=? AND payload IS NULL AND receipt IS NULL`,
        reason,
        now,
        now,
        run.id,
        token,
      ),
    ]);
  };
  try {
    payload = run.payload
      ? parseEditorialArticle(JSON.parse(run.payload))
      : null;
    let selected: SelectedSource[] = run.sources_json
      ? JSON.parse(run.sources_json)
      : [];
    const loadSources = async (contextual: boolean) => {
      if (!contextual && selected.length < 2) return null;
      if (!selected.length) return [];
      const sources = await editorialCandidates(
        env.DB,
        Date.now(),
        selected.map((s) => s.reference.contentId),
      );
      const indexed = new Map(
        await Promise.all(
          sources.map(async (s) => [await sourceFingerprint(s), s] as const),
        ),
      );
      const ordered = selected.map(({ fingerprint }) =>
        indexed.get(fingerprint),
      );
      return ordered.every((s) => s !== undefined) ? ordered : null;
    };
    if (!payload) {
      let generated = run.draft_json
        ? generationSchema.parse(JSON.parse(run.draft_json))
        : null;
      let category = run.category;
      let utcDay = run.budget_day;
      let evidence: SourceEvidence[] | null;
      let memory: Awaited<ReturnType<typeof editorialMemory>> | undefined;
      if (generated) {
        evidence = await loadSources(!!generated.editorial);
        if (!evidence) return await finish("needs_review", "permission");
      } else {
        const alternative = run.alternative_requested
          ? await first<{
              brief_id: string | null;
              sources_json: string | null;
            }>(
              env.DB,
              "SELECT brief_id,sources_json FROM editorial_autopilot_rejections WHERE run_id=?",
              run.id,
            )
          : null;
        if (run.alternative_requested && !alternative)
          return await finish("failed", "technical");
        const priorSources = new Set(
          (
            (alternative?.sources_json
              ? JSON.parse(alternative.sources_json)
              : []) as SelectedSource[]
          ).map(({ reference }) => reference.url),
        );
        const candidates = (await editorialCandidates(env.DB, at)).filter(
          ({ reference }) => !priorSources.has(reference.url),
        );
        const trends =
          !alternative && candidates.length >= 2 ? await googleTrends(at) : [];
        try {
          memory = await editorialMemory(env, at, run.id, true);
        } catch {
          return await finish("failed", "memory", true);
        }
        const selectionMemory = memory;
        const select = (
          pool: SourceEvidence[],
          retroactive: boolean,
          trendTitles: string[] = [],
        ) =>
          selectEditorialSources(
            pool,
            selectionMemory.history,
            selectionMemory.sources,
            at,
            trendTitles,
            retroactive,
            selectionMemory.sourceHistory,
          );
        let group =
          !alternative && candidates.length >= 2
            ? select(
                candidates,
                false,
                trends.map((trend) => trend.title),
              )
            : null;
        if (!group && candidates.length >= 2) {
          const reserve = await rows<{ sources_json: string }>(
            env.DB,
            "SELECT sources_json FROM editorial_topic_reserve WHERE expires_at>? ORDER BY created_at,id",
            at,
          );
          for (const topic of reserve) {
            const ids = new Set(
              (JSON.parse(topic.sources_json) as EditorialReference[]).map(
                (s) => s.contentId,
              ),
            );
            group = select(
              candidates.filter((s) => ids.has(s.reference.contentId)),
              true,
            );
            if (group) break;
          }
        }
        if (candidates.length >= 2)
          group ??= select(candidates, !alternative);
        const fresh = ({ reference }: SourceEvidence) => {
          const age = at - Date.parse(reference.publishedAt);
          return age >= 0 && age <= 7 * 86400000;
        };
        const context = memory.context && (() => {
          const { reserveBriefs = [], ...current } = memory.context;
          const available = (brief: EditorialBrief) => brief.id !== alternative?.brief_id;
          const reserve = reserveBriefs.filter(available);
          const eligible = reserve.length && !group?.sources.some(fresh)
            ? reserve
            : current.briefs.filter(available);
          return {
            ...current,
            briefs: eligible.slice(0, 4),
          };
        })();
        if (alternative && !group && !context?.briefs.length)
          return await finish("failed", "alternatives");
        if (!group && !context) {
          const exhausted =
            (memory.sourceHistory.rejected.size || memory.sources.length) &&
            selectEditorialSources(candidates, [], [], at, [], true);
          return await finish(
            "failed",
            exhausted ? "sources_exhausted" : "sources",
            true,
          );
        }
        evidence = group?.sources ?? [];
        category = group?.category ?? null;
        if (context && evidence.some(fresh))
          evidence = [
            ...evidence.filter(fresh),
            ...evidence.filter((source) => !fresh(source)),
          ];
        const freshSources = evidence.flatMap((source, index) =>
          fresh(source) ? [index + 1] : [],
        );
        const theme = group?.theme ?? "Pauta editorial sem gancho noticioso";
        const contemporary: EditorialBrief[] =
          group && freshSources.length
            ? [
                {
                  id: "RADAR",
                  mode: "contemporanea",
                  cluster: (
                    {
                      "identidade-visual": "C1",
                      branding: "C1",
                      "direcao-de-arte": "C3",
                      processo: "C3",
                      tecnologia: "C4",
                      referencias: "C4",
                    } as const
                  )[group.category],
                  category: group.category,
                  theme: theme.slice(0, 140),
                  angle:
                    "Interprete o acontecimento com uma decisão concreta do ofício e delimite o que os trechos demonstram.",
                  links: [],
                },
              ]
            : [];
        if (
          alternative &&
          context &&
          !context.briefs.length &&
          !contemporary.length
        )
          return await finish("failed", "alternatives");
        const designNewsFirst = !!group?.priorityDesignNews && contemporary.length > 0;
        const generationContext = context && {
          ...context,
          briefs: designNewsFirst
            ? contemporary
            : [...context.briefs, ...contemporary],
          freshSources,
          corroboratedBrief: designNewsFirst
            ? undefined
            : await editorialSignal(env, context, at),
        };
        selected = await Promise.all(
          evidence.map(async (s) => ({
            reference: s.reference,
            fingerprint: await sourceFingerprint(s),
          })),
        );
        await update(
          "theme=?,category=?,sources_json=?,relevance=?",
          theme,
          category,
          JSON.stringify(selected),
          group
            ? topicRelevance(
                evidence.map((s) => s.reference),
                trends.map((t) => t.title),
                at,
              )
            : "Reflexão",
        );
        utcDay = iso(Date.now()).slice(0, 10);
        if (!(await reserveEditorialBudget(env.DB, utcDay, run.kind)))
          return await finish("failed", "budget");
        const claimed = await update(
          "status='generating',model=?,reserved_neurons=?,budget_day=?,diagnostics=NULL,body_characters=NULL",
          EDITORIAL_MODEL,
          EDITORIAL_RESERVATION,
          utcDay,
        );
        if (!claimed.meta.changes) return;
        inference = true;
        const generation = await generateEditorialArticle(
          env,
          theme,
          evidence,
          utcDay,
          async ({ original, raw, usage, usedSources }) => {
            const preserved = original ?? raw;
            costs[0] = JSON.stringify(usage);
            measuredSpend = measuredEditorialCost(usage);
            const decision = original?.editorial;
            if (decision) {
              selected = usedSources.map((index) => selected[index]);
              category = generationContext!.briefs.find(
                ({ id }) => id === decision.briefId,
              )!.category;
            }
            const saved = await update(
              "status='validating',draft_original=?,draft_json=?,content_version=?,generation_usage=?,body_characters=?,category=?,theme=?,sources_json=?,relevance=?",
              preserved ? JSON.stringify(preserved) : null,
              original ? JSON.stringify(original) : null,
              original ? 1 : 0,
              costs[0],
              original ? editorialBodyCharacters(original.markdown) : null,
              category,
              decision?.theme ?? theme,
              JSON.stringify(selected),
              group && (!decision || decision.mode === "contemporanea")
                ? topicRelevance(
                    selected.map(({ reference }) => reference),
                    trends.map(({ title }) => title),
                    at,
                  )
                : "Reflexão",
            );
            if (!saved.meta.changes) throw Error("editorial_lease_lost");
            savedDraft = !!original;
          },
          generationContext,
        );
        generated = generation.value;
        if (!generated) return await reject("generation_format");
        evidence = generation.usedSources.map((index) => evidence![index]);
        if (generated.markdown !== generation.original?.markdown) {
          const saved = await update(
            "draft_json=?,content_version=content_version+1,body_characters=?",
            JSON.stringify(generated),
            editorialBodyCharacters(generated.markdown),
          );
          if (!saved.meta.changes) return;
        }
      }
      if (!category) return await finish("needs_review", "contract");
      if (!memory) {
        try {
          memory = await editorialMemory(
            env,
            at,
            run.id,
            !!generated.editorial,
          );
        } catch {
          return await finish("failed", "technical", true);
        }
      }
      const checkGenerated = async () => {
        const findings = inspectGeneratedArticle(generated!, evidence);
        await update("diagnostics=?", diagnostics(findings));
        return findings;
      };
      let findings = await checkGenerated();

      const currentBudget = () =>
        !!utcDay && iso(Date.now()).slice(0, 10) === utcDay;
      const combineCosts = () => {
        if (
          !costs[0] ||
          (run.completion_started && !costs[1]) ||
          (run.verification_started && !costs[2])
        )
          return null;
        const measured = costs
          .filter((usage) => usage !== null)
          .map((usage) => measuredEditorialCost(JSON.parse(usage!)));
        return measured.every((cost) => cost !== null)
          ? measured.reduce((total, cost) => total + cost, 0)
          : null;
      };
      measuredSpend = combineCosts();
      if (repeatsArticle(generated, memory.history))
        return await reject("repeat", findings);
      if (findings.some(({ rule }) => criticalEditorialRules.has(rule)))
        return await reject("critical", findings);
      const length = editorialBodyCharacters(generated.markdown);
      if (
        !run.completion_started &&
        !run.verification_started &&
        !run.verification_json &&
        length >= 1500 &&
        length < EDITORIAL_MIN_CHARACTERS &&
        measuredSpend !== null &&
        utcDay &&
        currentBudget()
      ) {
        const claimed = await update("completion_started=?", Date.now());
        if (!claimed.meta.changes) return;
        let completion;
        try {
          completion = await completeEditorialArticle(
            env,
            generated,
            evidence,
            utcDay,
          );
        } catch {
          // The original result is already durable. Keep the reservation for
          // a call with unknown usage and continue with the shorter version.
        }
        costs[1] = JSON.stringify(completion?.usage ?? null);
        const adjusted = completion?.value ?? generated;
        const saved = await update(
          "completion_usage=?,draft_json=?,content_version=content_version+?,body_characters=?",
          costs[1],
          JSON.stringify(adjusted),
          Number(adjusted.markdown !== generated.markdown),
          editorialBodyCharacters(adjusted.markdown),
        );
        if (!saved.meta.changes) return;
        generated = adjusted;
        findings = await checkGenerated();
        if (findings.some(({ rule }) => criticalEditorialRules.has(rule))) {
          measuredSpend = combineCosts();
          return await reject("critical", findings);
        }
      }

      let verification = run.verification_json
        ? JSON.parse(run.verification_json)
        : null;
      let unavailable =
        !run.verification_json &&
        (!!run.verification_started || !currentBudget());
      if (!run.verification_json && !unavailable && utcDay) {
        const claimed = await update("verification_started=?", Date.now());
        if (!claimed.meta.changes) return;
        try {
          verification = await verifyEditorialArticle(
            env,
            generated,
            evidence,
            utcDay,
          );
        } catch {
          unavailable = true;
        }
        costs[2] = JSON.stringify(verification?.usage ?? null);
        const saved = await update(
          "verification_json=?,verification_usage=?,verification_findings=?",
          JSON.stringify({ value: verification?.value ?? null, unavailable }),
          costs[2],
          JSON.stringify(editorialVerificationFindings(verification?.value)),
        );
        if (!saved.meta.changes) return;
      }
      measuredSpend = combineCosts();
      findings.push(
        ...(unavailable || verification?.unavailable
          ? [{ rule: "verification_unavailable" as const }]
          : inspectEditorialReport(verification?.value, generated, evidence)),
      );
      const findingsJson = diagnostics(findings);
      await update("diagnostics=?", findingsJson);
      // A daily draft can reach the reviewer with unsupported claims flagged.
      // Local security, provenance and contract checks still block the transfer.
      if (
        findings.some(({ rule }) =>
          criticalEditorialRules.has(rule) &&
          !(scheduledDaily && rule === "unsupported_claim"),
        )
      )
        return await reject("critical", findings);

      let approvedPayload: EditorialArticle;
      try {
        approvedPayload = editorialPayload(
          run.id,
          run.editorial_date,
          category,
          generated,
          evidence,
          JSON.parse(findingsJson),
        );
      } catch {
        return await finish("needs_review", "contract");
      }
      const serialized = JSON.stringify(approvedPayload);
      verifiedHash = await payloadDigest(serialized);
      const saved = await update(
        "status='sending',payload=?,verified_payload_sha256=?,settlement_neurons=?",
        serialized,
        verifiedHash,
        settlement(),
      );
      if (!saved.meta.changes) return;
      payload = approvedPayload;
      sending = true;
    }

    if (
      verifiedHash &&
      verifiedHash !== (await payloadDigest(JSON.stringify(payload)))
    )
      return await finish("needs_review", "contract");
    if (run.release_at > Date.now()) {
      await update(
        "status='sending',next_at=?,lease_token=NULL,lease_until=0",
        run.release_at,
      );
      return;
    }
    const sources = await loadSources(!!payload.editorial);
    let response: unknown;
    if (
      !sources ||
      sources.length !== payload.references.length ||
      sources.some(
        (s, index) =>
          JSON.stringify(s.reference) !==
          JSON.stringify(payload!.references[index]),
      )
    ) {
      if (!run.delivery_started && run.attempts < 2)
        return await finish("needs_review", "permission");
      // Reconcile a response lost after Studio committed without resending
      // content whose provenance or current permission has since changed.
      try {
        response = await remote(
          env,
          "studio",
          EDITORIAL_ARTICLES + "/" + run.id,
        );
      } catch (error) {
        if (
          error instanceof RemoteIntegrationFault &&
          error.remoteStatus === 404
        )
          return await finish("needs_review", "permission");
        throw error;
      }
    } else {
      const claimed = await update(
        "delivery_started=COALESCE(delivery_started,?)",
        Date.now(),
      );
      if (!claimed.meta.changes) return;
      response = await remote(env, "studio", EDITORIAL_ARTICLES, payload);
    }
    const receipt: EditorialReceipt = receiptSchema.parse(response);
    if (receipt.adminUrl !== `${env.STUDIO_ORIGIN}/editor/${receipt.id}`)
      throw Error("invalid_studio_receipt");
    await update(
      "status='draft_created',reason=?,receipt=?,next_at=NULL,lease_token=NULL,lease_until=0",
      payload.review ? "editorial_review" : null,
      JSON.stringify(receipt),
    );
    await stmt(
      env.DB,
      `DELETE FROM editorial_topic_reserve WHERE EXISTS
      (SELECT 1 FROM json_each(sources_json) WHERE json_extract(value,'$.contentId') IN
        (SELECT value FROM json_each(?)))`,
      JSON.stringify(selected.map((s) => s.reference.contentId)),
    ).run();
  } catch (error) {
    if (sending) {
      if (!payload) return await finish("needs_review", "contract");
      const status =
        error instanceof RemoteIntegrationFault ? error.remoteStatus : null;
      if (status === 401 || status === 403)
        return await finish("failed", "authentication");
      if (status === 409) return await finish("failed", "conflict");
      if (status === 410) return await finish("failed", "deleted");
      if (status === 400 || status === 422)
        return await finish("failed", "contract");
      return await finish("failed", "studio", true);
    }
    if (savedDraft) return await finish("failed", "technical", true);
    if (inference) {
      // The D1 write may have committed just before the connection failed.
      // The next claim can continue only when it finds that durable revision.
      await update(
        `status=CASE WHEN draft_json IS NULL THEN 'needs_review' ELSE 'validating' END,
        reason=CASE WHEN draft_json IS NULL THEN 'generation' ELSE 'technical' END,
        next_at=CASE WHEN draft_json IS NULL THEN NULL ELSE ? END,lease_token=NULL,lease_until=0`,
        Date.now(),
      );
      return;
    }
    return await finish("failed", "technical", true);
  }
}

async function sendReserveBrief(env: Env, date: string, at: number) {
  const token = id();
  const claim = await first<{ id: string }>(
    env.DB,
    `UPDATE editorial_autopilot_runs
     SET status='sending', reason='reserve_pending', lease_token=?, lease_until=?, next_at=?, updated_at=?
     WHERE kind='daily' AND editorial_date=? AND release_at>0 AND release_at<=?
       AND payload IS NULL AND receipt IS NULL AND lease_until<=?
       AND (status IN ('failed','needs_review','skipped','scheduled','researching','generating','validating')
         OR reason='reserve_pending')
       AND reason IS NOT 'reserve_empty'
       AND (reason IS NOT 'reserve_pending' OR next_at<=?)
       AND EXISTS(SELECT 1 FROM editorial_autopilot_settings WHERE id=1 AND enabled=1)
     RETURNING id`,
    token, at + leaseMs, at + leaseMs, at, date, at, at, at,
  );
  if (!claim) return;
  try {
    const { title, ...receipt } = receiptSchema.extend({ title: z.string().min(1).max(160) }).parse(
      await remote(env, "studio", EDITORIAL_RESERVE_DELIVERY, { runId: claim.id, editorialDate: date }),
    );
    if (receipt.adminUrl !== `${env.STUDIO_ORIGIN}/editor/${receipt.id}`)
      throw Error("invalid_studio_receipt");
    await stmt(env.DB,
      "UPDATE editorial_autopilot_runs SET status='draft_created',reason='reserve_delivered',theme=?,receipt=?,next_at=NULL,lease_token=NULL,lease_until=0,updated_at=? WHERE id=? AND lease_token=?",
      title, JSON.stringify(receipt), Date.now(), claim.id, token,
    ).run();
  } catch (error) {
    const exhausted = error instanceof RemoteIntegrationFault && error.remoteStatus === 409;
    await stmt(env.DB,
      "UPDATE editorial_autopilot_runs SET status='failed',reason=?,next_at=?,lease_token=NULL,lease_until=0,updated_at=? WHERE id=? AND lease_token=?",
      exhausted ? "reserve_empty" : "reserve_pending", exhausted ? null : at + 15 * 60000,
      Date.now(), claim.id, token,
    ).run();
  }
}

export async function scheduledEditorial(
  env: Env,
  scheduledTime: number,
  at = Date.now(),
) {
  const reserveEnabled = reserveDeliveryAvailable(env);
  if (!available(env) && !reserveEnabled) return;
  const date = editorialDay(scheduledTime);
  if (date !== editorialDay(at) || !editorialWeekday(date)) return;
  const minute = Math.floor(scheduledTime / 60000);
  if (
    minute === editorialPreparation(date) / 60000 ||
    minute === editorialStart(date) / 60000
  )
    await enqueue(env, scheduledTime, true);
  await runEditorialQueue(env, at);
  if (reserveEnabled && at >= editorialStart(date))
    await sendReserveBrief(env, date, at);
}

function topicRelevance(
  sources: EditorialReference[],
  trends: string[],
  at: number,
): NonNullable<EditorialRun["relevance"]> {
  const recent = sources.filter((source) => {
    const age = at - Date.parse(source.publishedAt);
    return age >= 0 && age <= 7 * 86400000;
  });
  if (recent.some(({ title }) => matchesEditorialTrend(title, trends)))
    return "Em alta";
  return recent.length ? "Reflexão" : "Retroativo";
}

export async function refreshEditorialReserve(env: Env, at = Date.now()) {
  if (!available(env)) return;
  const [candidates, memory, trends] = await Promise.all([
    editorialCandidates(env.DB, at),
    editorialMemory(env, at),
    googleTrends(at),
  ]);
  const used = [...memory.sources];
  const updates = [stmt(env.DB, "DELETE FROM editorial_topic_reserve")];
  for (let index = 0; index < 7; index++) {
    const group =
      selectEditorialSources(
        candidates,
        memory.history,
        used,
        at,
        trends.map((t) => t.title),
        false,
        memory.sourceHistory,
      ) ??
      selectEditorialSources(
        candidates,
        memory.history,
        used,
        at,
        [],
        true,
        memory.sourceHistory,
      );
    if (!group) break;
    const sources = group.sources.map((s) => s.reference);
    used.push(...sources);
    updates.push(
      stmt(
        env.DB,
        "INSERT INTO editorial_topic_reserve VALUES (?,?,?,?,?,?,?)",
        sources
          .map((s) => s.contentId)
          .sort()
          .join("/"),
        group.theme,
        group.category,
        topicRelevance(
          sources,
          trends.map((t) => t.title),
          at,
        ),
        JSON.stringify(sources),
        at,
        at + 86400000,
      ),
    );
  }
  await env.DB.batch(updates);
}
