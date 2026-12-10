import { synopsisGate } from "./synopsis-evidence";
import {
  EDITORIAL_CRON,
  editorialEligibility,
  editorialOverview,
  processRequestedEditorial,
  queueEditorialRun,
  queueEditorialHomologation,
  dispatchEditorialHomologation,
  retryEditorialRun,
  regenerateEditorialRun,
  runEditorialQueue,
  scheduledEditorial,
  refreshEditorialReserve,
  setEditorialAutomation,
} from "./editorial-autopilot";
import { editorialId } from "../packages/contracts/editorial-article";
import { summaryReadySql } from "./summary-ready";
import { radarFeed, dailyWindowSql, dailyWindowArgs } from "./radar-feed";
import { ecosystemHealth } from "./health";
import {
  beginSearchOAuth,
  finishSearchOAuth,
  scheduledSearchConsole,
  searchOverview,
  SEARCH_CONSOLE_CALLBACK,
} from "./search-console";
import type { SearchDays } from "../packages/contracts/search-console";
import {
  DRIVE_CALLBACK,
  beginDriveOAuth,
  finishDriveOAuth,
  driveStatus,
  syncMemory,
  readMemoryDocument,
  deleteMemoryDocument,
  disconnectDrive,
} from "./jarvis-drive";
import {
  memoryCreateSchema,
  memoryChangeSchema,
  memorySearchSchema,
} from "../packages/contracts/jarvis-brain";
import {
  brainBudget,
  listMemories,
  brainBackupSchema,
  exportBrainBackup,
  importBrainBackup,
  prepareMemoryCreate,
  prepareMemoryChange,
  applyMemory,
} from "./jarvis-brain";
import {
  dialogueInputSchema,
  dialogueResetSchema,
} from "../packages/contracts/jarvis-dialogue";
import {
  dialogueScope,
  loadDialogue,
  advanceDialogue,
  resetDialogue,
  eraseDialogue,
  clearDialogueCookie,
} from "./jarvis-dialogue";
import {
  querySchema as jarvisQuerySchema,
  noticeSchema as jarvisNoticeSchema,
  actionSchema as jarvisActionSchema,
  preferencesSchema as jarvisPreferencesSchema,
} from "../packages/contracts/jarvis";
import {
  answerJarvis,
  jarvisState,
  saveJarvisPreferences,
  markNotice,
  resolveAction,
  invalidateJarvis,
} from "./jarvis";
import { newsletterSummary, commercialRecommendations } from "./newsletters";
import {
  receiveOpportunity,
  listOpportunities,
  opportunityUpdate,
} from "./opportunities";
import {
  requestStudio,
  reconcile,
  retryTask,
  integrationOverview,
  weeklySummary,
  INTEGRATION_CRON,
  INTEGRATION_AND_SEARCH_CRON,
} from "./integration";
import { integrationRequestSchema } from "../packages/contracts/integration";
import { Hono } from "hono";
import {
  analyticsInfo,
  analyticsPrivacy,
  searchConsoleInfo,
  searchConsolePrivacy,
  searchConsoleTerms,
} from "./analytics-public";
import {
  jarvisDriveInfo,
  jarvisDrivePrivacy,
  jarvisDriveTerms,
} from "./jarvis-drive-public";
import {
  analyticsOverview,
  beginAnalyticsOAuth,
  finishAnalyticsOAuth,
  ANALYTICS_CALLBACK,
} from "./analytics";
import { bodyLimit } from "hono/body-limit";
import { z, ZodError } from "zod";
import {
  sourceInputSchema,
  sourceDecisionSchema,
  preferencesSchema,
  interactionSchema,
  selectionSchema,
  researchInputSchema,
  reviewSchema,
  candidateSchema,
  policySchema,
  annotationSchema,
  kindSchema,
  knowledgeSchema,
  type Preferences,
  type Source,
  type ResearchPackage,
} from "../packages/contracts/index";
import type { Env } from "./env";
import { ApiFault, must } from "./errors";
import {
  authenticate,
  passwordMode,
  verifyPassword,
  issueSession,
  clearSession,
} from "./auth";
import {
  first,
  rows,
  stmt,
  id,
  now,
  policy,
  OWNER,
  sourceView,
  type SourceRow,
} from "./db";
import { content, contents, eligible } from "./content";
import {
  processSynopsis,
  scheduledSynopses,
  enqueueSynopses,
  synopsisOverview,
  evidenceSchema,
  synopsisReviewSchema,
  validateSynopsis,
  setSynopsisEvidence,
} from "./synopses";
import { validateFetchUrl } from "./connectors";
import {
  ingestSource,
  scheduledIngest,
  duplicate,
  saveContent,
} from "./ingestion";
import { rank, rankRadar } from "./ranking";
import { radarStatus } from "./radar";
import { createPackage, generatePrompt } from "./research";
import { normalizeCandidate, folded } from "./normalize";
import { evaluate, prefilter, matchedTopics } from "./quality";
import { audienceDimensionSchema, intelligenceFiltersSchema, classificationInputSchema, insightDecisionSchema } from "../packages/contracts/intelligence";
import { intelligenceAudience, intelligenceConversions, intelligenceOverview, intelligenceSearch, readIntelligenceSource, refreshIntelligence } from "./intelligence";
import { loadIntelligenceCatalogue } from "./intelligence-catalogue";
import { runIntelligenceRealtime } from "./intelligence-sources";
import { scheduleIntelligence } from "./intelligence";
import { first as intelligenceFirst, rows as intelligenceRows, stmt as intelligenceStmt } from "./db";

export const app = new Hono<{
  Bindings: Env;
  Variables: { requestId: string };
}>();
app.use("*", async (c, next) => {
  c.set("requestId", id());
  await next();
  c.header("X-Request-Id", c.get("requestId"));
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Cache-Control", "no-store");
});
app.get("/health", (c) =>
  c.json({ status: "ok", service: "lastro-api", version: "0.1.0" }),
);
app.get("/api/auth/session", async (c) => {
  try {
    await authenticate(c.req.raw, c.env);
    return c.json({ authenticated: true });
  } catch {
    return c.json({ authenticated: false });
  }
});
app.post("/api/auth/login", async (c) => {
  if (!passwordMode(c.env))
    throw new ApiFault(
      503,
      "auth_not_configured",
      "Login por senha não configurado.",
    );
  if (c.req.header("Origin") !== new URL(c.req.url).origin)
    throw new ApiFault(403, "origin_forbidden", "Origem não autorizada.");
  const ip = c.req.header("CF-Connecting-IP") ?? "unknown";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(ip),
  );
  const key = `login:${Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")}:${Math.floor(Date.now() / 900000)}`;
  const quota = await first<{ count: number }>(
    c.env.DB,
    "INSERT INTO request_budgets VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count",
    key,
    Math.floor(Date.now() / 900000 + 2) * 900,
  );
  if (quota!.count > 5) {
    c.header("Retry-After", "900");
    throw new ApiFault(
      429,
      "rate_limited",
      "Aguarde 15 minutos para tentar novamente.",
    );
  }
  const input = await json(
    c,
    z.object({ password: z.string().min(1).max(256) }),
  );
  if (!(await verifyPassword(input.password, c.env)))
    throw new ApiFault(401, "unauthorized", "Senha incorreta.");
  c.header("Set-Cookie", await issueSession(c.env));
  return c.json({ authenticated: true });
});
app.post("/api/auth/logout", async (c) => {
  if (c.req.header("Origin") !== new URL(c.req.url).origin)
    throw new ApiFault(403, "origin_forbidden", "Origem não autorizada.");
  await eraseDialogue(c.env, c.req.raw);
  c.header("Set-Cookie", clearDialogueCookie, { append: true });
  c.header("Set-Cookie", clearSession(), { append: true });
  return c.json({ authenticated: false });
});
// Callback is authorized by the single-use state and HttpOnly nonce established
// by the authenticated owner. Strict Lastro session cookies do not cross sites.
app.get(DRIVE_CALLBACK, async (c) => finishDriveOAuth(c.env, c.req.raw));
app.get(ANALYTICS_CALLBACK, async (c) =>
  finishAnalyticsOAuth(c.env, c.req.raw),
);
app.get(SEARCH_CONSOLE_CALLBACK, async (c) =>
  finishSearchOAuth(c.env, c.req.raw),
);
app.post(
  "/integration/v1/opportunities",
  bodyLimit({ maxSize: 8192 }),
  async (c) => c.json(await receiveOpportunity(c.req.raw, c.env)),
);
app.get("/api/analytics/info", () => analyticsInfo());
app.get("/api/analytics/privacy", () => analyticsPrivacy());
app.get("/api/analytics/search-console/info", () => searchConsoleInfo());
app.get("/api/analytics/search-console/privacy", () => searchConsolePrivacy());
app.get("/api/analytics/search-console/terms", () => searchConsoleTerms());
app.get("/api/jarvis/drive/info", () => jarvisDriveInfo());
app.get("/api/jarvis/drive/privacy", () => jarvisDrivePrivacy());
app.get("/api/jarvis/drive/terms", () => jarvisDriveTerms());
app.use("/api/*", async (c, next) => {
  if (c.req.path.startsWith("/api/auth/")) return next();
  const origin = c.req.header("Origin"),
    sameOrigin = new URL(c.req.url).origin;
  if (origin && origin !== c.env.ALLOWED_ORIGIN && origin !== sameOrigin)
    throw new ApiFault(403, "origin_forbidden", "Origem não autorizada.");
  if (origin) {
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Access-Control-Allow-Credentials", "true");
    c.header("Vary", "Origin");
  }
  if (c.req.method === "OPTIONS") {
    c.header(
      "Access-Control-Allow-Methods",
      "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    );
    c.header("Access-Control-Allow-Headers", "Authorization,Content-Type");
    return c.body(null, 204);
  }
  await authenticate(c.req.raw, c.env);
  const bucket = Math.floor(Date.now() / 60000),
    key = `owner:${bucket}`;
  const quota = await first<{ count: number }>(
    c.env.DB,
    "INSERT INTO request_budgets VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count",
    key,
    (bucket + 2) * 60,
  );
  if (quota!.count > 120) {
    c.header("Retry-After", "60");
    throw new ApiFault(
      429,
      "rate_limited",
      "Limite de 120 requisições por minuto atingido.",
    );
  }
  await next();
});
const jarvisBodyLimit = bodyLimit({
  maxSize: 4096,
  onError: () => {
    throw new ApiFault(413, "payload_too_large", "Corpo limitado a 4 KiB.");
  },
});
const brainBackupBodyLimit = bodyLimit({
  maxSize: 2 * 1024 * 1024,
  onError: () => {
    throw new ApiFault(413, "payload_too_large", "O backup do Jarvis excede 2 MiB.");
  },
});
app.use("/api/jarvis/*", async (c, next) => {
  if (c.req.path === "/api/jarvis/brain/backup" && c.req.method === "POST")
    return brainBackupBodyLimit(c, next);
  return jarvisBodyLimit(c, next);
});
app.get("/api/jarvis/conversation", async (c) => {
  const scope = await dialogueScope(c.req.raw);
  if (!scope) throw new ApiFault(401, "unauthorized", "Sessão expirada.");
  if (scope.cookie) c.header("Set-Cookie", scope.cookie);
  return c.json((await loadDialogue(c.env, scope)).conversation);
});
app.get("/api/ecosystem/health", async (c) =>
  c.json(await ecosystemHealth(c.env)),
);
app.post("/api/ecosystem/health/refresh", async (c) => {
  if (c.req.header("Origin") !== new URL(c.req.url).origin)
    throw new ApiFault(403, "origin_forbidden", "Origem não autorizada.");
  return c.json(await ecosystemHealth(c.env, true));
});
app.post("/api/jarvis/conversation", async (c) => {
  const scope = await dialogueScope(c.req.raw, Date.now(), false);
  if (!scope)
    throw new ApiFault(
      409,
      "dialogue_missing",
      "Abra uma conversa antes de enviar.",
    );
  return c.json(
    await advanceDialogue(c.env, scope, await json(c, dialogueInputSchema)),
  );
});
app.delete("/api/jarvis/conversation", async (c) => {
  const scope = await dialogueScope(c.req.raw, Date.now(), false);
  if (!scope) throw new ApiFault(409, "dialogue_missing", "Conversa expirada.");
  const input = await json(c, dialogueResetSchema);
  return c.json(
    await resetDialogue(c.env, scope, input.conversationId, input.revision),
  );
});
app.get("/api/jarvis/drive", async (c) => c.json(await driveStatus(c.env)));
app.post("/api/jarvis/drive/oauth", async (c) => {
  const result = await beginDriveOAuth(c.env, c.req.raw);
  c.header("Set-Cookie", result.cookie);
  return c.json({ url: result.url });
});
app.post("/api/jarvis/drive/disconnect", async (c) => {
  const input = await json(
    c,
    z.object({ confirmation: z.literal("REVOGAR DRIVE") }).strict(),
  );
  return c.json(await disconnectDrive(c.env, input.confirmation));
});
app.post("/api/jarvis/brain/:id/sync", async (c) => {
  const input = await json(
    c,
    z.object({ version: z.number().int().positive() }).strict(),
  );
  return c.json(
    await syncMemory(c.env, z.uuid().parse(c.req.param("id")), input.version),
  );
});
app.get("/api/jarvis/brain/:id/document", async (c) =>
  c.json(await readMemoryDocument(c.env, z.uuid().parse(c.req.param("id")))),
);
app.delete("/api/jarvis/brain/:id/document", async (c) => {
  const input = await json(
    c,
    z
      .object({
        version: z.number().int().positive(),
        confirmation: z.string().max(100),
      })
      .strict(),
  );
  return c.json(
    await deleteMemoryDocument(
      c.env,
      z.uuid().parse(c.req.param("id")),
      input.version,
      input.confirmation,
    ),
  );
});
app.get("/api/jarvis/brain", async (c) => {
  await brainBudget(c.env);
  return c.json({
    memories: await listMemories(
      c.env,
      memorySearchSchema.parse(c.req.query()),
    ),
  });
});
app.get("/api/jarvis/brain/backup", async (c) => {
  const backup = await exportBrainBackup(c.env);
  return new Response(JSON.stringify(backup), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": 'attachment; filename="jarvis-brain-backup.json"',
      "cache-control": "private, no-store",
    },
  });
});
app.post("/api/jarvis/brain/backup", async (c) => {
  const input = await json(c, brainBackupSchema);
  await brainBudget(c.env, new TextEncoder().encode(JSON.stringify(input)).byteLength);
  return c.json(await importBrainBackup(c.env, input));
});
app.post("/api/jarvis/brain", async (c) => {
  await brainBudget(c.env);
  return c.json(
    await applyMemory(
      c.env,
      await prepareMemoryCreate(c.env, await json(c, memoryCreateSchema)),
    ),
  );
});
app.patch("/api/jarvis/brain/:id", async (c) => {
  await brainBudget(c.env);
  return c.json(
    await applyMemory(
      c.env,
      await prepareMemoryChange(
        c.env,
        z.uuid().parse(c.req.param("id")),
        await json(c, memoryChangeSchema),
      ),
    ),
  );
});
app.get("/api/jarvis/state", async (c) => c.json(await jarvisState(c.env)));
app.post("/api/jarvis/query", async (c) =>
  c.json(await answerJarvis(c.env, await json(c, jarvisQuerySchema))),
);
app.patch("/api/jarvis/preferences", async (c) =>
  c.json(
    await saveJarvisPreferences(c.env, await json(c, jarvisPreferencesSchema)),
  ),
);
app.post("/api/jarvis/notices", async (c) => {
  const input = await json(c, jarvisNoticeSchema);
  return c.json(await markNotice(c.env, input.id, input.operation));
});
app.post("/api/jarvis/actions", async (c) =>
  c.json(await resolveAction(c.env, await json(c, jarvisActionSchema))),
);
app.get("/api/commercial/recommendations", async (c) =>
  c.json(await commercialRecommendations(c.env)),
);
const intelligenceFilters = (query: Record<string, string | undefined>) =>
  intelligenceFiltersSchema.parse({
    ...(query.start ? { start: query.start } : {}),
    ...(query.end ? { end: query.end } : {}),
    ...(query.days ? { days: Number(query.days) } : {}),
    ...(query.scope ? { scope: query.scope } : {}),
  });
app.get("/api/intelligence/overview", async (c) =>
  c.json(await intelligenceOverview(c.env, intelligenceFilters(c.req.query()))),
);
app.get("/api/intelligence/audience", async (c) =>
  c.json(await intelligenceAudience(c.env,
    audienceDimensionSchema.parse(c.req.query("dimension")), intelligenceFilters(c.req.query()))),
);
app.get("/api/intelligence/insights", async (c) => {
  const overview = await intelligenceOverview(c.env, intelligenceFilters(c.req.query()));
  const state = overview.insights.length ? "available" : [overview.sources.ga4.state, overview.sources.gsc.state].includes("quota_blocked") ? "quota_blocked" : "insufficient";
  const decisions = await Promise.all(overview.insights.map(async (item: any) => {
    const row = await intelligenceFirst<{ revision: number; action: string; reason: string; decided_at: number }>(c.env.DB,
      "SELECT revision,action,reason,decided_at FROM intelligence_insight_decisions WHERE insight_id=? ORDER BY revision DESC LIMIT 1", item.id);
    return row ? [item.id, row] as const : null;
  }));
  return c.json({ version: "intelligence-1.0", state, items: overview.insights, decisions: Object.fromEntries(decisions.filter((item): item is readonly [string, { revision: number; action: string; reason: string; decided_at: number }] => !!item)), explanation: "São exibidos somente insights calculados a partir de snapshots compatíveis." });
});
app.get("/api/intelligence/content", async (c) => {
  const filters = intelligenceFilters(c.req.query());
  const data = await loadIntelligenceCatalogue(c.env);
  const articles = data.articles;
  const pageSnapshot = await readIntelligenceSource(c.env, "ga4", "ga_pages", filters);
  const dataRows = Array.isArray((pageSnapshot.data as any)?.rows) ? (pageSnapshot.data as any).rows : [];
  const dimensions = (pageSnapshot.data as any)?.dimensionHeaders ?? [], metricsHeaders = (pageSnapshot.data as any)?.metricHeaders ?? [];
  const dimensionIndex = (name: string) => dimensions.findIndex((item: any) => item?.name === name);
  const metricIndex = (name: string) => metricsHeaders.findIndex((item: any) => item?.name === name);
  const viewsIndex = metricIndex("screenPageViews"), usersIndex = metricIndex("activeUsers");
  const pageMetricMap = new Map<string, { views: number; activeUsers: number; rowKey: string }>();
  for (const [index, row] of dataRows.entries()) {
    const host = row.dimensionValues?.[dimensionIndex("hostName")]?.value, path = row.dimensionValues?.[dimensionIndex("pagePath")]?.value;
    if (host !== "marioserafim.com.br" || typeof path !== "string" || !path.startsWith("/") || path.includes("?") || path.includes("#")) continue;
    try {
      const url = new URL(path, "https://marioserafim.com.br");
      if (url.origin !== "https://marioserafim.com.br" || url.pathname !== path) continue;
      pageMetricMap.set(`${url.origin}${url.pathname}`, { views: Number(row.metricValues?.[viewsIndex]?.value) || 0, activeUsers: usersIndex < 0 ? 0 : Number(row.metricValues?.[usersIndex]?.value) || 0, rowKey: `${pageSnapshot.snapshotId}:row:${index}` });
    } catch { /* malformed paths do not match published catalogue pages */ }
  }
  const items = articles.filter((article: any) => article.status === "published").map((article: any) => {
    const verified = article.canonicalVerified === true && typeof article.canonicalUrl === "string" && article.canonicalUrl === article.pageKey;
    return { ...article, metrics: verified ? pageMetricMap.get(article.pageKey) ?? null : null,
      metricsState: verified ? pageSnapshot.state : "conditioned" };
  });
  const ranking = [...items].filter((item: any) => item.metrics).sort((a: any, b: any) => b.metrics.views - a.metrics.views).slice(0, 10);
  const classifications = await intelligenceRows<{ page_id: string; revision: number; cluster: string | null; topic_id: string | null }>(c.env.DB,
    `SELECT c.page_id,c.revision,c.cluster,c.topic_id FROM intelligence_classifications c
     JOIN (SELECT page_id,MAX(revision) revision FROM intelligence_classifications GROUP BY page_id) latest
       ON latest.page_id=c.page_id AND latest.revision=c.revision`);
  const byPage = new Map(classifications.map((item) => [item.page_id, { revision: item.revision, cluster: item.cluster, topicId: item.topic_id }]));
  const projected = items.slice(0, 50).map((article: any) => ({ ...article, classification: byPage.get(article.id) ?? { revision: 0, cluster: article.cluster ?? null, topicId: null } }));
  return c.json({ state: filters.scope !== "all" ? "conditioned" : data.coverage.complete ? "available" : items.length ? "insufficient" : "pending", items: projected,
    ranking, metricSource: { state: pageSnapshot.state, snapshotId: pageSnapshot.snapshotId, effective: pageSnapshot.effective, fetchedAt: pageSnapshot.fetchedAt, coverage: pageSnapshot.coverage },
    strategy: data.strategy, nextCursor: data.nextCursor, coverage: data.coverage, fetchedAt: data.fetchedAt,
    limitation: "Apenas URLs canônicas publicadas e verificadas são associadas aos relatórios GA4. O catálogo atual ainda não fornece essas URLs." });
});
app.get("/api/intelligence/search", async (c) =>
  c.json(await intelligenceSearch(c.env, intelligenceFilters(c.req.query()))),
);
app.get("/api/intelligence/conversions", async (c) =>
  c.json(await intelligenceConversions(c.env, intelligenceFilters(c.req.query()))),
);
app.get("/api/intelligence/articles/:id", async (c) => {
  const row = await intelligenceFirst<{ id: string; page_key: string; metadata_json: string }>(c.env.DB, "SELECT id,page_key,metadata_json FROM intelligence_pages WHERE id=?", c.req.param("id"));
  if (row) return c.json({ id: row.id, pageKey: row.page_key, metadata: JSON.parse(row.metadata_json), classification: await intelligenceFirst(c.env.DB, "SELECT * FROM intelligence_classifications WHERE page_id=? ORDER BY revision DESC LIMIT 1", row.id), state: "insufficient" });
  const catalogue = await loadIntelligenceCatalogue(c.env);
  const article = catalogue.articles.find((item: any) => item.id === c.req.param("id"));
  if (article) return c.json({ ...article, classification: null, state: article.canonicalVerified ? "pending" : "conditioned" });
  throw new ApiFault(404, "not_found", "Artigo não encontrado no catálogo de inteligência.");
});
app.put("/api/intelligence/articles/:id/classification", async (c) => {
  if (c.req.header("Origin") !== new URL(c.req.url).origin) throw new ApiFault(403, "origin_forbidden", "Origem não autorizada.");
  const input = await json(c, classificationInputSchema);
  const pageId = c.req.param("id");
  let page = await intelligenceFirst<{ id: string; metadata_json: string }>(c.env.DB, "SELECT id,metadata_json FROM intelligence_pages WHERE id=?", pageId);
  if (!page) {
    const article = (await loadIntelligenceCatalogue(c.env)).articles.find((item: any) => item.id === pageId);
    if (!article) throw new ApiFault(404, "not_found", "Página não encontrada no catálogo.");
    if (article.sourceRevision !== input.originVersion) throw new ApiFault(409, "revision_conflict", "O artigo mudou; atualize o catálogo antes de classificar.");
    await intelligenceStmt(c.env.DB, "INSERT OR IGNORE INTO intelligence_pages(id,page_key,content_id,scope,locale,status,source_revision,metadata_json,synced_at) VALUES(?,?,?,?,?,?,?,?,?)",
      article.id, `unresolved:${article.id}`, article.contentId, "unresolved", article.locale, article.status, article.sourceRevision, JSON.stringify(article), Date.now()).run();
    page = await intelligenceFirst<{ id: string; metadata_json: string }>(c.env.DB, "SELECT id,metadata_json FROM intelligence_pages WHERE id=?", pageId);
  }
  try {
    const metadata = JSON.parse(page?.metadata_json ?? "{}");
    if (metadata.sourceRevision && metadata.sourceRevision !== input.originVersion) throw new ApiFault(409, "revision_conflict", "O artigo mudou; atualize o catálogo antes de classificar.");
  } catch (error) { if (error instanceof ApiFault) throw error; }
  if (!page) throw new ApiFault(404, "not_found", "Página não encontrada no catálogo.");
  const row = await intelligenceStmt(c.env.DB,
    `INSERT INTO intelligence_classifications(page_id,revision,cluster,topic_id,method,origin_version,reason,evidence_json,updated_at)
     SELECT ?,COALESCE((SELECT MAX(revision)+1 FROM intelligence_classifications WHERE page_id=?),1),?,?,'human_override',?,?,?,?
     WHERE COALESCE((SELECT MAX(revision) FROM intelligence_classifications WHERE page_id=?),0)=?
     RETURNING page_id,revision,cluster,topic_id,method,origin_version,reason,evidence_json,updated_at`,
    c.req.param("id"), c.req.param("id"), input.cluster, input.topicId, input.originVersion, input.reason, JSON.stringify(input.evidenceIds), Date.now(), c.req.param("id"), input.expectedRevision,
  ).first();
  if (!row) throw new ApiFault(409, "revision_conflict", "A classificação mudou; atualize antes de salvar.");
  return c.json(row);
});
app.post("/api/intelligence/insights/:id/decision", async (c) => {
  if (c.req.header("Origin") !== new URL(c.req.url).origin) throw new ApiFault(403, "origin_forbidden", "Origem não autorizada.");
  const input = await json(c, insightDecisionSchema);
  const revision = input.expectedRevision + 1;
  const row = await intelligenceStmt(c.env.DB,
    `INSERT INTO intelligence_insight_decisions(insight_id,revision,action,reason,decided_at)
     SELECT ?,?, ?,?,? WHERE COALESCE((SELECT MAX(revision) FROM intelligence_insight_decisions WHERE insight_id=?),0)=?
     RETURNING insight_id,revision,action,reason,decided_at`,
    c.req.param("id"), revision, input.action, input.reason, Date.now(), c.req.param("id"), input.expectedRevision,
  ).first();
  if (!row) throw new ApiFault(409, "revision_conflict", "A recomendação já foi atualizada.");
  return c.json({ id: c.req.param("id"), ...row });
});
app.post("/api/intelligence/refresh", bodyLimit({ maxSize: 4096 }), async (c) => {
  if (c.req.header("Origin") !== new URL(c.req.url).origin) throw new ApiFault(403, "origin_forbidden", "Origem não autorizada.");
  const input = await json(c, z.object({ filters: intelligenceFiltersSchema, section: z.enum(["overview", "content", "search", "conversions", "article", "audience"]), articleId: z.string().max(180).optional(), audience: audienceDimensionSchema.optional() }).strict()
    .refine((value) => (value.section === "audience") === !!value.audience));
  return c.json(await refreshIntelligence(c.env, input.filters, input.section, Date.now(), input.audience), 202);
});
app.post("/api/intelligence/realtime", bodyLimit({ maxSize: 2048 }), async (c) => {
  if (c.req.header("Origin") !== new URL(c.req.url).origin) throw new ApiFault(403, "origin_forbidden", "Origem não autorizada.");
  const input = await json(c, z.object({ device: z.enum(["desktop", "mobile", "tablet"]).optional(), country: z.string().regex(/^[A-Z]{2}$/).optional(), cityId: z.string().max(80).optional() }).strict());
  return c.json(await runIntelligenceRealtime(input));
});
app.get("/api/newsletters", async (c) => {
  const days = c.req.query("days") === "30" ? 30 : 7;
  const analytics = await analyticsOverview(c.env, days, false, true);
  const crm = await newsletterSummary(c.env);
  return c.json({ analytics, crm });
});
app.use("/api/opportunities/*", bodyLimit({ maxSize: 16384 }));
app.get("/api/opportunities", async (c) =>
  c.json({ items: await listOpportunities(c.env) }),
);
app.patch("/api/opportunities/:id", async (c) => {
  const input = await json(c, opportunityUpdate);
  const result = await stmt(
    c.env.DB,
    "UPDATE opportunities SET status=?, notes=?, next_contact=?, updated_at=? WHERE id=?",
    input.status,
    input.notes,
    input.next_contact,
    now(),
    c.req.param("id"),
  ).run();
  if (!result.meta.changes)
    throw new ApiFault(404, "not_found", "Oportunidade não encontrada.");
  invalidateJarvis(c.env);
  return c.json({ updated: true });
});
app.delete("/api/opportunities/:id", async (c) => {
  await stmt(
    c.env.DB,
    "DELETE FROM opportunities WHERE id=?",
    c.req.param("id"),
  ).run();
  invalidateJarvis(c.env);
  return c.json({ deleted: true });
});
app.get("/api/analytics/overview", async (c) =>
  c.json(
    await analyticsOverview(
      c.env,
      z.enum(["7", "30"]).default("7").parse(c.req.query("days")) === "30"
        ? 30
        : 7,
    ),
  ),
);
app.post("/api/analytics/refresh", async (c) => {
  if (c.req.header("Origin") !== c.env.ALLOWED_ORIGIN)
    throw new ApiFault(403, "origin_forbidden", "Origem não autorizada.");
  const days = z.enum(["7", "30"]).default("7").parse(c.req.query("days"));
  return c.json(await analyticsOverview(c.env, days === "30" ? 30 : 7, true));
});
app.get("/api/analytics/oauth/connect", (c) =>
  c.html(
    '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="referrer" content="same-origin"><title>Lastro Analytics</title><h1>Conectar Analytics</h1><p>Autorize somente a leitura do Google Analytics. O consentimento será solicitado pelo Google.</p><form method="post"><button type="submit">Autorizar leitura do Analytics</button></form></html>',
  ),
);
app.post("/api/analytics/oauth/connect", async (c) => {
  const started = await beginAnalyticsOAuth(c.env, c.req.raw);
  c.header("Set-Cookie", started.cookie);
  c.header("Referrer-Policy", "no-referrer");
  return c.redirect(started.url, 303);
});
app.post("/api/analytics/oauth/start", async (c) => {
  const started = await beginAnalyticsOAuth(c.env, c.req.raw);
  c.header("Set-Cookie", started.cookie);
  return c.json({ authorizationUrl: started.url });
});
const searchDays = (value: string | undefined) =>
  Number(z.enum(["7", "28", "90"]).default("28").parse(value)) as SearchDays;
app.get("/api/analytics/search-console", async (c) =>
  c.json(await searchOverview(c.env, searchDays(c.req.query("days")))),
);
app.post("/api/analytics/search-console/refresh", async (c) => {
  if (c.req.header("Origin") !== new URL(c.req.url).origin)
    throw new ApiFault(403, "origin_forbidden", "Origem não autorizada.");
  return c.json(
    await searchOverview(c.env, searchDays(c.req.query("days")), true),
  );
});
app.post("/api/analytics/search-console/oauth/start", async (c) => {
  const started = await beginSearchOAuth(c.env, c.req.raw);
  c.header("Set-Cookie", started.cookie);
  return c.json({ authorizationUrl: started.authorizationUrl });
});
app.use(
  "/api/*",
  bodyLimit({
    maxSize: 65536,
    onError: () => {
      throw new ApiFault(413, "payload_too_large", "Corpo limitado a 64 KiB.");
    },
  }),
);
async function json<T>(c: any, schema: z.ZodType<T>): Promise<T> {
  if (
    !c.req.header("Content-Type")?.toLowerCase().startsWith("application/json")
  )
    throw new ApiFault(415, "unsupported_media_type", "Use application/json.");
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new ApiFault(400, "invalid_json", "JSON inválido.");
  }
  return schema.parse(body);
}
const uuid = (value: string) => z.string().uuid().parse(value);
const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
});
async function prefs(db: D1Database): Promise<Preferences> {
  return JSON.parse(
    must(
      await first<{ preferences_json: string }>(
        db,
        "SELECT preferences_json FROM users WHERE id=?",
        OWNER,
      ),
    ).preferences_json,
  );
}

app.get("/api/preferences", async (c) => c.json(await prefs(c.env.DB)));
app.get("/api/radar/status", async (c) => {
  const { since } = z
    .object({ since: z.string().datetime().optional() })
    .parse(c.req.query());
  return c.json(await radarStatus(c.env, since ?? null));
});
app.put("/api/preferences", async (c) => {
  const input = await json(c, preferencesSchema);
  await stmt(
    c.env.DB,
    "UPDATE users SET preferences_json=? WHERE id=?",
    JSON.stringify(input),
    OWNER,
  ).run();
  return c.json(input);
});
app.get("/api/feed", async (c) => {
  const affinity = await rows<{ name: string }>(
    c.env.DB,
    "SELECT DISTINCT t.name FROM taxonomies t JOIN content_taxonomies ct ON ct.taxonomy_id=t.id WHERE ct.content_id IN(SELECT content_id FROM favorites WHERE user_id=?) OR ct.content_id IN(SELECT content_id FROM output_sources)",
    OWNER,
  );
  return c.json(
    await radarFeed(
      c.env.DB,
      c.req.query(),
      await prefs(c.env.DB),
      await policy(c.env.DB),
      Date.now(),
      affinity.map((t) => t.name),
    ),
  );
});
const searchSchema = pageQuery.extend({
  q: z.string().max(200).optional(),
  topic: z.string().max(100).optional(),
  sourceId: z.string().uuid().optional(),
  kind: kindSchema.optional(),
  language: z
    .string()
    .regex(/^[a-z]{2}$/)
    .optional(),
  after: z.iso.date().optional(),
  before: z.iso.date().optional(),
  classification: knowledgeSchema.optional(),
});
async function search(
  db: D1Database,
  raw: Record<string, string>,
  favorites = false,
) {
  const q = searchSchema.parse(raw),
    where: string[] = [],
    args: unknown[] = [];
  if (favorites) {
    where.push("c.id IN (SELECT content_id FROM favorites WHERE user_id=?)");
    args.push(OWNER);
  } else where.push("c.editorial_status='approved'", "s.status='approved'");
  if (!favorites) {
    where.push(
      `(c.kind='paper' OR ${summaryReadySql})`,
      "json_extract(s.config_json,'$.metadataAllowed')=1",
      dailyWindowSql,
      "(c.kind='paper' OR (json_extract(s.config_json,'$.country') IN ('BR','US') AND c.language IN ('pt','en')))",
      "(EXISTS(SELECT 1 FROM favorites f WHERE f.content_id=c.id AND f.user_id='owner') OR NOT EXISTS(SELECT 1 FROM interactions i WHERE i.content_id=c.id AND i.user_id='owner' AND i.type='dismissed' AND i.active=1))",
    );
    args.push(...dailyWindowArgs());
  }
  if (q.q) {
    where.push(`(
      instr(lower(c.title),lower(?))>0
      OR instr(lower(s.name),lower(?))>0
      OR instr(lower(COALESCE(json_extract(c.metadata_json,'$.publication'),'')),lower(?))>0
      OR EXISTS(SELECT 1 FROM json_each(c.metadata_json,'$.authors') a
        WHERE instr(lower(json_extract(a.value,'$.name')),lower(?))>0)
      OR EXISTS(SELECT 1 FROM json_each(c.metadata_json,'$.topics') t
        WHERE instr(lower(t.value),lower(?))>0)
      OR EXISTS(SELECT 1 FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id
        WHERE ct.content_id=c.id AND (? <> '' AND instr(t.name,?)>0))
      OR (json_extract(s.config_json,'$.summaryAllowed')=1
        AND instr(lower(COALESCE(json_extract(c.metadata_json,'$.description'),'')),lower(?))>0)
      OR (${synopsisGate} AND EXISTS(SELECT 1 FROM content_synopses sy WHERE sy.content_id=c.id
        AND instr(lower(sy.text),lower(?))>0))
    )`);
    args.push(q.q, q.q, q.q, q.q, q.q, folded(q.q), folded(q.q), q.q, q.q);
  }
  for (const [value, column] of [
    [q.sourceId, "c.source_id"],
    [q.kind, "c.kind"],
    [q.language, "c.language"],
  ])
    if (value) {
      where.push(`${column}=?`);
      args.push(value);
    }
  if (q.after) {
    where.push("c.published_at>=?");
    args.push(
      new Date(
        q.after + (favorites ? "T00:00:00.000Z" : "T00:00:00-03:00"),
      ).toISOString(),
    );
  }
  if (q.before) {
    where.push("c.published_at<=?");
    args.push(
      new Date(
        q.before + (favorites ? "T23:59:59.999Z" : "T23:59:59.999-03:00"),
      ).toISOString(),
    );
  }
  if (q.topic) {
    where.push(
      "c.id IN (SELECT ct.content_id FROM content_taxonomies ct JOIN taxonomies t ON t.id=ct.taxonomy_id WHERE t.name=?)",
    );
    args.push(folded(q.topic));
  }
  if (q.classification) {
    where.push(
      "c.id IN (SELECT content_id FROM knowledge_annotations WHERE classification=?)",
    );
    args.push(q.classification);
  }
  const data = await rows<{ id: string }>(
    db,
    `SELECT c.id FROM contents c JOIN sources s ON s.id=c.source_id WHERE ${where.join(" AND ")} ORDER BY c.collected_at DESC,c.id LIMIT ? OFFSET ?`,
    ...args,
    q.limit + 1,
    q.offset,
  );
  return {
    items: await contents(
      db,
      data.slice(0, q.limit).map((d) => d.id),
    ),
    nextCursor: data.length > q.limit ? String(q.offset + q.limit) : null,
  };
}
app.get("/api/search", async (c) =>
  c.json(await search(c.env.DB, c.req.query(), false)),
);
app.get("/api/favorites", async (c) =>
  c.json(await search(c.env.DB, c.req.query(), true)),
);
app.get("/api/contents/:id", async (c) =>
  c.json(await content(c.env.DB, uuid(c.req.param("id")))),
);
app.get("/api/contents/:id/relevance", async (c) => {
  const item = await content(c.env.DB, uuid(c.req.param("id")));
  await eligible(c.env.DB, item.id);
  const p = await policy(c.env.DB);
  const result = (item.kind === "paper" ? rank : rankRadar)(
    [item],
    await prefs(c.env.DB),
    p,
  )[0];
  return c.json({
    eligible: !!result,
    explanation: result?.explanation ?? null,
    scope: "individual_preview",
    note: "A diversidade e a afinidade histórica da sequência completa estão na resposta do feed.",
  });
});
app.put("/api/contents/:id/favorite", async (c) => {
  const contentId = uuid(c.req.param("id"));
  await eligible(c.env.DB, contentId);
  await stmt(
    c.env.DB,
    "INSERT OR IGNORE INTO favorites VALUES (?,?,?)",
    OWNER,
    contentId,
    now(),
  ).run();
  return c.json(await content(c.env.DB, contentId));
});
app.delete("/api/contents/:id/favorite", async (c) => {
  const contentId = uuid(c.req.param("id"));
  await stmt(
    c.env.DB,
    "DELETE FROM favorites WHERE user_id=? AND content_id=?",
    OWNER,
    contentId,
  ).run();
  return c.body(null, 204);
});
app.post("/api/contents/:id/interactions", async (c) => {
  const contentId = uuid(c.req.param("id"));
  await content(c.env.DB, contentId);
  const input = await json(c, interactionSchema);
  await stmt(
    c.env.DB,
    "INSERT INTO interactions VALUES (?,?,?,?,?) ON CONFLICT(user_id,content_id,type) DO UPDATE SET active=excluded.active,updated_at=excluded.updated_at",
    OWNER,
    contentId,
    input.type,
    input.active ? 1 : 0,
    now(),
  ).run();
  return c.json(await content(c.env.DB, contentId));
});
app.put("/api/contents/:id/note", async (c) => {
  const contentId = uuid(c.req.param("id"));
  await content(c.env.DB, contentId);
  const input = await json(
    c,
    z.object({ text: z.string().max(5000) }).strict(),
  );
  await stmt(
    c.env.DB,
    "INSERT INTO notes VALUES (?,?,?,?) ON CONFLICT(user_id,content_id) DO UPDATE SET text=excluded.text,updated_at=excluded.updated_at",
    OWNER,
    contentId,
    input.text,
    now(),
  ).run();
  return c.json({ text: input.text });
});
app.get("/api/workshop/selection", async (c) => {
  const selected = await rows<{ content_id: string }>(
    c.env.DB,
    "SELECT content_id FROM workshop_selection WHERE user_id=? ORDER BY position,content_id",
    OWNER,
  );
  return c.json({
    items: await contents(
      c.env.DB,
      selected.map((s) => s.content_id),
    ),
  });
});
app.put("/api/workshop/selection", async (c) => {
  const { contentIds } = await json(c, selectionSchema);
  for (const contentId of contentIds) await eligible(c.env.DB, contentId);
  await c.env.DB.batch([
    stmt(c.env.DB, "DELETE FROM workshop_selection WHERE user_id=?", OWNER),
    ...contentIds.map((v, i) =>
      stmt(
        c.env.DB,
        "INSERT INTO workshop_selection VALUES (?,?,?,?)",
        OWNER,
        v,
        i,
        now(),
      ),
    ),
  ]);
  return c.json({ items: await contents(c.env.DB, contentIds) });
});
app.post("/api/research-packages/:id/studio-draft", async (c) =>
  c.json(
    await requestStudio(
      c.env,
      z.uuid().parse(c.req.param("id")),
      await json(c, integrationRequestSchema),
    ),
    202,
  ),
);
app.get("/api/integrations/overview", async (c) =>
  c.json(await integrationOverview(c.env)),
);
app.use("/api/editorial-autopilot/*", bodyLimit({ maxSize: 1024 }));
app.get("/api/editorial-autopilot/overview", async (c) =>
  c.json(await editorialOverview(c.env)),
);
app.get("/api/editorial-autopilot/eligibility", async (c) =>
  c.json(await editorialEligibility(c.env)),
);
app.post("/api/editorial-autopilot/reserve/refresh", async (c) => {
  await refreshEditorialReserve(c.env);
  return c.json(await editorialOverview(c.env));
});
app.put("/api/editorial-autopilot/settings", async (c) =>
  c.json(
    await setEditorialAutomation(
      c.env,
      (await json(c, z.strictObject({ enabled: z.boolean() }))).enabled,
    ),
  ),
);
app.post("/api/editorial-autopilot/runs", async (c) => {
  const queued = await queueEditorialRun(c.env);
  return c.json(await processRequestedEditorial(c.env, queued), 202);
});
app.post("/api/editorial-autopilot/homologations", async (c) => {
  const { id } = await json(
    c,
    z.strictObject({ id: z.string().regex(editorialId) }),
  );
  const queued = await queueEditorialHomologation(c.env, id);
  return c.json(await processRequestedEditorial(c.env, queued), 202);
});
app.post("/ops/editorial-homologation/:id", async (c) => {
  const run = await dispatchEditorialHomologation(
    c.env,
    c.req.param("id"),
    c.req.header("Authorization"),
  );
  return c.json(run, 202, { "Cache-Control": "no-store" });
});
app.post("/api/editorial-autopilot/runs/:id/retry", async (c) => {
  const id = c.req.param("id");
  if (!editorialId.test(id))
    throw new ApiFault(400, "invalid_run", "Execução inválida.");
  const queued = await retryEditorialRun(c.env, id);
  return c.json(await processRequestedEditorial(c.env, queued), 202);
});
app.post("/api/editorial-autopilot/runs/:id/regenerate", async (c) => {
  const id = c.req.param("id");
  if (!editorialId.test(id))
    throw new ApiFault(400, "invalid_run", "Execução inválida.");
  const queued = await regenerateEditorialRun(c.env, id);
  return c.json(await processRequestedEditorial(c.env, queued), 202);
});
app.get("/api/integrations/weekly", async (c) =>
  c.json(await weeklySummary(c.env)),
);
app.post("/api/integrations/reconcile", async (c) =>
  c.json(await reconcile(c.env)),
);
app.post("/api/integrations/tasks/:id/retry", async (c) =>
  c.json(await retryTask(c.env, z.uuid().parse(c.req.param("id")))),
);

app.post("/api/research-packages", async (c) =>
  c.json(
    await createPackage(c.env.DB, await json(c, researchInputSchema)),
    201,
  ),
);
app.get("/api/research-packages/:id", async (c) => {
  const r = must(
    await first<{ body_json: string }>(
      c.env.DB,
      "SELECT body_json FROM research_packages WHERE id=? AND user_id=?",
      uuid(c.req.param("id")),
      OWNER,
    ),
  );
  return c.json(JSON.parse(r.body_json) as ResearchPackage);
});
app.post("/api/research-packages/:id/prompt", async (c) =>
  c.json(await generatePrompt(c.env.DB, uuid(c.req.param("id")))),
);

app.get("/api/collections", async (c) => {
  const q = pageQuery.parse(c.req.query());
  const data = await rows<any>(
    c.env.DB,
    "SELECT id,name,created_at createdAt FROM collections WHERE user_id=? ORDER BY created_at DESC,id LIMIT ? OFFSET ?",
    OWNER,
    q.limit + 1,
    q.offset,
  );
  return c.json({
    items: data.slice(0, q.limit),
    nextCursor: data.length > q.limit ? String(q.offset + q.limit) : null,
  });
});
app.post("/api/collections", async (c) => {
  const input = await json(
      c,
      z.object({ name: z.string().trim().min(1).max(100) }).strict(),
    ),
    collectionId = id();
  await stmt(
    c.env.DB,
    "INSERT INTO collections VALUES (?,?,?,?)",
    collectionId,
    OWNER,
    input.name,
    now(),
  ).run();
  return c.json({ id: collectionId, name: input.name }, 201);
});
app.get("/api/collections/:id/items", async (c) => {
  const collectionId = uuid(c.req.param("id"));
  must(
    await first(
      c.env.DB,
      "SELECT id FROM collections WHERE id=? AND user_id=?",
      collectionId,
      OWNER,
    ),
  );
  const q = pageQuery.parse(c.req.query());
  const data = await rows<{ content_id: string }>(
    c.env.DB,
    "SELECT content_id FROM collection_items WHERE collection_id=? ORDER BY content_id LIMIT ? OFFSET ?",
    collectionId,
    q.limit + 1,
    q.offset,
  );
  return c.json({
    items: await contents(
      c.env.DB,
      data.slice(0, q.limit).map((d) => d.content_id),
    ),
    nextCursor: data.length > q.limit ? String(q.offset + q.limit) : null,
  });
});
app.put("/api/collections/:id/items/:contentId", async (c) => {
  const collectionId = uuid(c.req.param("id")),
    contentId = uuid(c.req.param("contentId"));
  must(
    await first(
      c.env.DB,
      "SELECT id FROM collections WHERE id=? AND user_id=?",
      collectionId,
      OWNER,
    ),
  );
  await eligible(c.env.DB, contentId);
  await stmt(
    c.env.DB,
    "INSERT OR IGNORE INTO collection_items VALUES (?,?)",
    collectionId,
    contentId,
  ).run();
  return c.body(null, 204);
});
app.delete("/api/collections/:id/items/:contentId", async (c) => {
  await stmt(
    c.env.DB,
    "DELETE FROM collection_items WHERE collection_id=? AND content_id=?",
    uuid(c.req.param("id")),
    uuid(c.req.param("contentId")),
  ).run();
  return c.body(null, 204);
});

app.get("/api/admin/synopses", async (c) => {
  const q = pageQuery.parse(c.req.query());
  return c.json({
    ...(await synopsisOverview(c.env.DB)),
    required: c.env.SYNOPSIS_REQUIRED === "true",
    enabled: c.env.SYNOPSIS_ENABLED === "true",
    items: await rows(
      c.env.DB,
      "SELECT sy.*,c.title,c.language,c.kind,c.editorial_status,s.name source_name,(SELECT SUM(provider_neurons) FROM synopsis_inferences WHERE content_id=c.id) provider_neurons FROM content_synopses sy JOIN contents c ON c.id=sy.content_id JOIN sources s ON s.id=c.source_id WHERE c.editorial_status='approved' ORDER BY CASE sy.status WHEN 'review' THEN 0 WHEN 'pending' THEN 1 WHEN 'blocked' THEN 2 ELSE 3 END,sy.updated_at,sy.content_id LIMIT ? OFFSET ?",
      q.limit,
      q.offset,
    ),
  });
});
app.post("/api/admin/synopses/process", async (c) =>
  c.json(await processSynopsis(c.env)),
);
app.put("/api/admin/synopses/:id/evidence", async (c) => {
  const contentId = uuid(c.req.param("id"));
  await content(c.env.DB, contentId);
  const input = await json(c, evidenceSchema);
  return c.json(await setSynopsisEvidence(c.env.DB, contentId, input));
});
app.post("/api/admin/synopses/:id/validate", async (c) =>
  c.json(
    await validateSynopsis(
      c.env.DB,
      uuid(c.req.param("id")),
      await json(c, synopsisReviewSchema),
    ),
  ),
);
app.post("/api/admin/synopses/:id/reject", async (c) => {
  const input = await json(
    c,
    z.object({ reason: z.string().trim().min(20).max(2000) }).strict(),
  );
  const contentId = uuid(c.req.param("id"));
  const row = must(
    await first<any>(
      c.env.DB,
      "SELECT * FROM content_synopses WHERE content_id=? AND status<>'processing'",
      contentId,
    ),
  );
  await c.env.DB.batch([
    stmt(
      c.env.DB,
      "UPDATE content_synopses SET status='blocked',block_code='editorial',lease_token=NULL,lease_until=NULL,validated_at=NULL,validation_json=NULL,validation_mode=NULL,validation_note=?,updated_at=? WHERE content_id=?",
      input.reason,
      now(),
      contentId,
    ),
    stmt(
      c.env.DB,
      "INSERT INTO synopsis_decisions VALUES (?,?,?,?,?,?,?)",
      id(),
      contentId,
      "rejected",
      input.reason,
      row.text,
      null,
      now(),
    ),
  ]);
  return c.json({ status: "blocked" });
});
app.get("/api/admin/overview", async (c) =>
  c.json({
    ingestEnabled: c.env.INGEST_ENABLED === "true",
    allowedHosts: (c.env.ALLOWED_FETCH_HOSTS ?? "").split(",").filter(Boolean),
    ...(await first<{
      sources: number;
      pending: number;
      approved: number;
      portuguese: number;
      international: number;
      unknownLanguage: number;
    }>(
      c.env.DB,
      "SELECT (SELECT COUNT(*) FROM sources) sources, (SELECT COUNT(*) FROM ingestion_candidates WHERE outcome='pending') pending, (SELECT COUNT(*) FROM contents WHERE editorial_status='approved') approved, (SELECT COUNT(*) FROM contents c JOIN sources s ON s.id=c.source_id WHERE c.editorial_status='approved' AND s.status='approved' AND c.language='pt') portuguese, (SELECT COUNT(*) FROM contents c JOIN sources s ON s.id=c.source_id WHERE c.editorial_status='approved' AND s.status='approved' AND c.language IS NOT NULL AND c.language<>'pt') international, (SELECT COUNT(*) FROM contents c JOIN sources s ON s.id=c.source_id WHERE c.editorial_status='approved' AND s.status='approved' AND c.language IS NULL) unknownLanguage",
    )),
  }),
);
app.get("/api/admin/decisions", async (c) => {
  const q = pageQuery.parse(c.req.query());
  const data = await rows(
    c.env.DB,
    "SELECT id,source_id targetId,'source' scope,status decision,reason,created_at createdAt FROM source_decisions UNION ALL SELECT id,COALESCE(content_id,candidate_id) targetId,'content' scope,decision,reason,created_at createdAt FROM editorial_decisions ORDER BY createdAt DESC,id LIMIT ? OFFSET ?",
    q.limit + 1,
    q.offset,
  );
  return c.json({
    items: data.slice(0, q.limit),
    nextCursor: data.length > q.limit ? String(q.offset + q.limit) : null,
  });
});
app.get("/api/admin/sources", async (c) => {
  const q = pageQuery.parse(c.req.query());
  const data = await rows<
    SourceRow & {
      last_run_json: string | null;
      last_success_at: string | null;
      last_reference_at: string | null;
      queued: number;
    }
  >(
    c.env.DB,
    `SELECT s.*, (SELECT MAX(c.collected_at) FROM contents c WHERE c.source_id=s.id) last_reference_at,
    (SELECT COUNT(*) FROM ingestion_queue q WHERE q.source_id=s.id) queued,
    (SELECT json_object('id',r.id,'sourceId',r.source_id,'startedAt',r.started_at,'finishedAt',r.finished_at,'status',r.status,'received',r.received,'accepted',r.accepted,'pending',r.pending,'rejected',r.rejected,'duplicates',r.duplicates,'queuedRemaining',r.queued_remaining,'error',r.error) FROM ingestion_runs r WHERE r.source_id=s.id ORDER BY r.started_at DESC,r.id DESC LIMIT 1) last_run_json FROM sources s ORDER BY created_at,id LIMIT ? OFFSET ?`,
    q.limit + 1,
    q.offset,
  );
  return c.json({
    items: data.slice(0, q.limit).map((r) => ({
      ...sourceView(r),
      lastSuccessAt: r.last_success_at,
      lastReferenceAt: r.last_reference_at,
      queued: r.queued,
      lastRun: r.last_run_json ? JSON.parse(r.last_run_json) : null,
    })),
    nextCursor: data.length > q.limit ? String(q.offset + q.limit) : null,
  });
});
app.post("/api/admin/sources", async (c) => {
  const input = await json(c, sourceInputSchema);
  try {
    validateFetchUrl(input.url, c.env, input.connector);
  } catch {
    throw new ApiFault(
      422,
      "invalid_source_url",
      "URL deve usar HTTPS e um host autorizado, sem credenciais.",
    );
  }
  if (await first(c.env.DB, "SELECT id FROM sources WHERE url=?", input.url))
    throw new ApiFault(409, "source_exists", "Fonte já cadastrada.");
  const sourceId = id();
  await stmt(
    c.env.DB,
    "INSERT INTO sources (id,name,connector,url,config_json,created_at) VALUES (?,?,?,?,?,?)",
    sourceId,
    input.name,
    input.connector,
    input.url,
    JSON.stringify(input),
    now(),
  ).run();
  return c.json(
    sourceView(
      must(
        await first<SourceRow>(
          c.env.DB,
          "SELECT * FROM sources WHERE id=?",
          sourceId,
        ),
      ),
    ),
    201,
  );
});
app.put("/api/admin/sources/:id", async (c) => {
  const sourceId = uuid(c.req.param("id"));
  must(await first(c.env.DB, "SELECT id FROM sources WHERE id=?", sourceId));
  const input = await json(c, sourceInputSchema);
  if (
    await first(
      c.env.DB,
      "SELECT id FROM sources WHERE id=? AND lease_until>?",
      sourceId,
      now(),
    )
  )
    throw new ApiFault(
      409,
      "source_busy",
      "Aguarde a coleta atual antes de alterar a configuração.",
    );
  try {
    validateFetchUrl(input.url, c.env, input.connector);
  } catch {
    throw new ApiFault(
      422,
      "invalid_source_url",
      "URL fora da política de coleta.",
    );
  }
  const other = await first(
    c.env.DB,
    "SELECT id FROM sources WHERE url=? AND id<>?",
    input.url,
    sourceId,
  );
  if (other) throw new ApiFault(409, "source_exists", "URL já cadastrada.");
  await c.env.DB.batch([
    stmt(
      c.env.DB,
      "UPDATE sources SET name=?,connector=?,url=?,config_json=?,status='pending',etag=NULL,last_modified=NULL WHERE id=?",
      input.name,
      input.connector,
      input.url,
      JSON.stringify(input),
      sourceId,
    ),
    stmt(c.env.DB, "DELETE FROM ingestion_queue WHERE source_id=?", sourceId),
    stmt(
      c.env.DB,
      "INSERT INTO source_decisions VALUES (?,?,'pending',?,?)",
      id(),
      sourceId,
      "Configuração alterada: exige nova aprovação.",
      now(),
    ),
  ]);
  return c.json(
    sourceView(
      must(
        await first<SourceRow>(
          c.env.DB,
          "SELECT * FROM sources WHERE id=?",
          sourceId,
        ),
      ),
    ),
  );
});
app.patch("/api/admin/sources/:id/status", async (c) => {
  const sourceId = uuid(c.req.param("id")),
    input = await json(c, sourceDecisionSchema);
  const source = sourceView(
    must(
      await first<SourceRow>(
        c.env.DB,
        "SELECT * FROM sources WHERE id=?",
        sourceId,
      ),
    ),
  );
  if (input.status === "approved" && !source.metadataAllowed)
    throw new ApiFault(
      422,
      "metadata_not_authorized",
      "Autorize metadados antes de aprovar a fonte.",
    );
  await c.env.DB.batch([
    stmt(
      c.env.DB,
      "UPDATE sources SET status=? WHERE id=?",
      input.status,
      sourceId,
    ),
    stmt(
      c.env.DB,
      "INSERT INTO source_decisions VALUES (?,?,?,?,?)",
      id(),
      sourceId,
      input.status,
      input.reason,
      now(),
    ),
  ]);
  return c.json({ ...source, status: input.status });
});
app.post("/api/admin/sources/:id/ingest", async (c) =>
  c.json(await ingestSource(c.env, uuid(c.req.param("id")))),
);
app.get("/api/admin/ingestion-runs", async (c) => {
  const q = pageQuery.parse(c.req.query());
  const data = await rows<any>(
    c.env.DB,
    "SELECT id,source_id sourceId,started_at startedAt,finished_at finishedAt,status,received,accepted,pending,rejected,duplicates,queued_remaining queuedRemaining,error FROM ingestion_runs ORDER BY started_at DESC,id LIMIT ? OFFSET ?",
    q.limit + 1,
    q.offset,
  );
  return c.json({
    items: data.slice(0, q.limit),
    nextCursor: data.length > q.limit ? String(q.offset + q.limit) : null,
  });
});
app.get("/api/admin/candidates", async (c) => {
  const activePolicy = await policy(c.env.DB);
  const q = pageQuery
    .extend({
      runId: z.string().uuid().optional(),
      outcome: z
        .enum(["approved", "pending", "rejected", "duplicate"])
        .optional(),
    })
    .parse(c.req.query());
  const data = await rows<any>(
    c.env.DB,
    "SELECT ic.*, s.config_json source_config, s.status source_status FROM ingestion_candidates ic JOIN sources s ON s.id=ic.source_id WHERE (? IS NULL OR run_id=?) AND (? IS NULL OR outcome=?) ORDER BY ic.created_at DESC,ic.id LIMIT ? OFFSET ?",
    q.runId ?? null,
    q.runId ?? null,
    q.outcome ?? null,
    q.outcome ?? null,
    q.limit + 1,
    q.offset,
  );
  return c.json({
    items: data.slice(0, q.limit).map((r) => ({
      id: r.id,
      runId: r.run_id,
      sourceId: r.source_id,
      contentId: r.content_id,
      outcome: r.outcome,
      reasons: JSON.parse(r.reasons_json),
      metadata: JSON.parse(r.payload_json),
      quality: evaluate(
        JSON.parse(r.payload_json),
        { ...JSON.parse(r.source_config), status: r.source_status },
        activePolicy,
      ),
      createdAt: r.created_at,
    })),
    nextCursor: data.length > q.limit ? String(q.offset + q.limit) : null,
  });
});
app.post("/api/admin/candidates/:id/review", async (c) => {
  const candidateId = uuid(c.req.param("id")),
    input = await json(c, reviewSchema),
    row = must(
      await first<any>(
        c.env.DB,
        "SELECT * FROM ingestion_candidates WHERE id=?",
        candidateId,
      ),
    );
  if (row.outcome === "duplicate")
    throw new ApiFault(
      409,
      "duplicate_review",
      "Revise o registro original da duplicata.",
    );
  const source = sourceView(
    must(
      await first<SourceRow>(
        c.env.DB,
        "SELECT * FROM sources WHERE id=?",
        row.source_id,
      ),
    ),
  );
  let contentId: string | null = row.content_id;
  let corrected = normalizeCandidate(
    candidateSchema.parse({
      ...JSON.parse(row.payload_json),
      ...input.correction,
    }),
  );
  if (!source.summaryAllowed) corrected.description = null;
  if (!source.imageAllowed) corrected.imageUrl = null;
  corrected.topics = [
    ...new Set([...corrected.topics, ...matchedTopics(corrected, source)]),
  ].slice(0, 30);
  if (input.decision === "approved") {
    const failures = prefilter(corrected, source);
    if (failures.length)
      throw new ApiFault(
        422,
        "prefilter_failed",
        "Corrija as restrições antes de aprovar.",
        failures,
      );
    const found = await duplicate(c.env.DB, corrected, source);
    if (found && found !== contentId)
      throw new ApiFault(
        409,
        "duplicate_content",
        "Correção conflita com outro conteúdo.",
      );
    const p = await policy(c.env.DB),
      quality = evaluate(corrected, source, p, Date.now(), input);
    contentId = await saveContent(
      c.env.DB,
      corrected,
      source,
      quality,
      "approved",
      contentId ?? undefined,
      "owner",
    );
  } else if (contentId)
    await stmt(
      c.env.DB,
      "UPDATE contents SET editorial_status='rejected' WHERE id=?",
      contentId,
    ).run();
  await c.env.DB.batch([
    stmt(
      c.env.DB,
      "UPDATE ingestion_candidates SET content_id=?,payload_json=?,outcome=?,reasons_json=? WHERE id=?",
      contentId,
      JSON.stringify(corrected),
      input.decision,
      JSON.stringify([input.reason]),
      candidateId,
    ),
    stmt(
      c.env.DB,
      "INSERT INTO editorial_decisions VALUES (?,?,?,?,?,?)",
      id(),
      candidateId,
      contentId,
      input.decision,
      input.reason,
      now(),
    ),
  ]);
  return c.json({ candidateId, contentId, decision: input.decision });
});
app.post("/api/admin/contents/:id/annotations", async (c) => {
  const contentId = uuid(c.req.param("id"));
  await content(c.env.DB, contentId);
  const a = await json(c, annotationSchema),
    annotationId = id();
  if (
    a.classification === "scientific_evidence" &&
    (!a.referenceUrl || !a.limitations)
  )
    throw new ApiFault(
      422,
      "evidence_context_required",
      "Evidência exige referência e limitações explícitas.",
    );
  await stmt(
    c.env.DB,
    "INSERT INTO knowledge_annotations VALUES (?,?,?,?,?,?,?)",
    annotationId,
    contentId,
    a.classification,
    a.statement,
    a.attribution,
    a.referenceUrl,
    a.limitations,
  ).run();
  return c.json({ id: annotationId, ...a }, 201);
});
app.get("/api/admin/policy", async (c) => c.json(await policy(c.env.DB)));
app.put("/api/admin/policy", async (c) => {
  const p = await json(c, policySchema);
  if (
    await first(
      c.env.DB,
      "SELECT version FROM quality_policies WHERE version=?",
      p.version,
    )
  )
    throw new ApiFault(
      409,
      "policy_version_exists",
      "Use uma nova versão para preservar o histórico.",
    );
  await c.env.DB.batch([
    stmt(c.env.DB, "UPDATE quality_policies SET active=0 WHERE active=1"),
    stmt(
      c.env.DB,
      "INSERT INTO quality_policies VALUES (?,?,1,?)",
      p.version,
      JSON.stringify(p),
      now(),
    ),
  ]);
  return c.json(p);
});
app.notFound(() => {
  throw new ApiFault(404, "not_found", "Rota não encontrada.");
});
app.onError((error, c) => {
  const fault =
    error instanceof ApiFault
      ? error
      : error instanceof ZodError
        ? new ApiFault(
            400,
            "invalid_input",
            "Dados inválidos.",
            error.issues.map((i) => ({ path: i.path, message: i.message })),
          )
        : new ApiFault(
            500,
            "internal_error",
            "Falha interna. Consulte o identificador da requisição.",
          );
  if (fault.status === 500)
    console.error(
      JSON.stringify({ requestId: c.get("requestId"), code: "internal_error" }),
    );
  return c.json(
    {
      error: {
        code: fault.code,
        message: fault.message,
        requestId: c.get("requestId"),
        ...(fault.details ? { details: fault.details } : {}),
      },
    },
    fault.status as any,
  );
});
export default {
  fetch: app.fetch,
  scheduled: async (
    _event: ScheduledController,
    env: Env,
    _ctx: ExecutionContext,
  ) => {
    const minute = new Date(_event.scheduledTime).getUTCMinutes();
    if (
      _event.cron === EDITORIAL_CRON &&
      minute === 0 &&
      new Date(_event.scheduledTime).getUTCHours() === 9
    )
      return refreshEditorialReserve(env, _event.scheduledTime);
    if (_event.cron === EDITORIAL_CRON && minute === 0)
      return scheduledEditorial(env, _event.scheduledTime);
    const sharedSchedule =
      _event.cron === INTEGRATION_AND_SEARCH_CRON ||
      _event.cron === EDITORIAL_CRON;
    // Share one Cron Trigger without combining both jobs in the same invocation.
    if (sharedSchedule && minute % 30 === 13) {
      const searchWasDue = await scheduledSearchConsole(env);
      if (!searchWasDue)
        await scheduleIntelligence(env, _event.scheduledTime);
      return;
    }
    if (_event.cron === INTEGRATION_CRON || sharedSchedule) {
      try {
        const result = await reconcile(env);
        if (!result.processed && env.ECOSYSTEM_HEALTH_ENABLED === "true")
          await ecosystemHealth(env, true);
        return result;
      } finally {
        await scheduledEditorial(env, _event.scheduledTime).catch(() =>
          console.error("editorial_queue_failed"),
        );
      }
    }
    // Separate invocation keeps the existing ingestion below D1 Free's query cap.
    if (_event.cron === "2-57/5 * * * *") return scheduledSynopses(env);
    return scheduledIngest(env);
  },
};
