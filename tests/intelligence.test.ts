import test, { before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { readFile, readdir } from "node:fs/promises";
import { migrationStatements } from "./migration-statements";
import { app } from "../src/index";
import { runIntelligenceGa4 } from "../src/intelligence-sources";
import { intelligenceOverview, refreshIntelligence, scheduleIntelligence } from "../src/intelligence";
import { sha256 } from "../src/hash";
import { answerDialogueIntelligence } from "../src/jarvis-intelligence";
import { newDialogue } from "../packages/contracts/jarvis-machine";
import type { Env } from "../src/env";
let mf: Miniflare, env: Env;
const realFetch = globalThis.fetch;
before(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {fetch(){return new Response("test")}}', compatibilityDate: "2026-10-01", d1Databases: ["DB"] }));
  env = { DB: await mf.getD1Database("DB") as unknown as D1Database, ENVIRONMENT: "development", DEV_TOKEN: "test-token-".repeat(5), ALLOWED_ORIGIN: "https://lastro.marioserafim.com.br" };
  for (const file of (await readdir(new URL("../migrations/", import.meta.url))).filter((f) => f.endsWith(".sql")).sort())
    for (const sql of migrationStatements(await readFile(new URL("../migrations/" + file, import.meta.url), "utf8"))) await env.DB.prepare(sql).run();
});
after(async () => mf.dispose());
beforeEach(async () => {
  await env.DB.prepare("DELETE FROM intelligence_jobs").run();
  await env.DB.prepare("DELETE FROM intelligence_budget").run();
  await env.DB.prepare("DELETE FROM intelligence_pages").run();
  await env.DB.prepare("DELETE FROM intelligence_classifications").run();
  await env.DB.prepare("DELETE FROM intelligence_insight_decisions").run();
  await env.DB.prepare("DELETE FROM intelligence_ga4_compatibility").run();
  await env.DB.prepare("DELETE FROM analytics_cache WHERE id LIKE 'intel:v1:%'").run();
});
afterEach(() => { globalThis.fetch = realFetch; });
const auth = { Authorization: `Bearer ${"test-token-".repeat(5)}` };
async function seedSnapshot(source: "ga4" | "gsc", query: string, data: unknown, range = { start: "2026-11-01", end: "2026-11-28" }) {
  const filterHash = await sha256(JSON.stringify({ source, query, property: source === "ga4" ? "560757639" : "sc-domain:marioserafim.com.br", ...range, filters: { scope: "all" }, page: null, canonicalVersion: "canonical-1", queryVersion: "1" }));
  const snapshotId = `intel:v1:${source}:${query}:${filterHash}`;
  const zone = source === "ga4" ? "America/Rio_Branco" : "America/Los_Angeles";
  const now = Date.now();
  const body = { version: "intelligence-1.0", state: "available", filterHash, requested: { ...range, timeZone: zone }, effective: { ...range, timeZone: zone }, previous: null, fetchedAt: new Date(now).toISOString(), expiresAt: new Date(now + 86400000).toISOString(), stale: false, source, snapshotId, coverage: { complete: true, truncated: false, privacy: false, sampled: false, rowCount: null, returnedRows: 0, sourceTimeZone: zone, limitations: [] }, data, errorCode: null, retryAt: null };
  await env.DB.prepare("INSERT OR REPLACE INTO analytics_cache(id,body_json,fetched_at,next_at,lease_until,error) VALUES(?,?,?,?,0,NULL)").bind(snapshotId, JSON.stringify(body), now, now + 86400000).run();
}

test("overview is authenticated and distinguishes pending from zero", async () => {
  assert.equal((await app.request("http://127.0.0.1:8787/api/intelligence/overview", {}, env)).status, 401);
  const response = await app.request("http://127.0.0.1:8787/api/intelligence/overview?days=28", { headers: auth }, env);
  assert.equal(response.status, 200);
  const data = await response.json() as any;
  assert.equal(data.metrics.length, 6);
  assert.equal(data.metrics[0].value, null);
  assert.equal(data.metrics[0].state, "pending");
  assert.equal(data.realtime.state, "conditioned");
});

test("refresh bloqueia sem atestação e não grava jobs nem chama Google ou Studio", async () => {
  let calls = 0; globalThis.fetch = async () => { calls++; throw new Error("unexpected upstream request"); };
  const response = await app.request("http://127.0.0.1:8787/api/intelligence/refresh", {
    method: "POST", headers: { ...auth, Origin: "http://127.0.0.1:8787", "Content-Type": "application/json" },
    body: JSON.stringify({ filters: { days: 28, scope: "all" }, section: "overview" }),
  }, env);
  assert.equal(response.status, 202);
  const blocked = await response.json() as any;
  assert.equal(blocked.state, "quota_blocked");
  assert.equal(blocked.jobs.length, 0);
  const scheduled = await scheduleIntelligence(env);
  assert.equal(scheduled.processed, false);
  assert.equal(calls, 0);
});

test("refresh computa uma reserva de compatibilidade por combinação de consulta", async () => {
  const now = Date.now(), day = new Date(now).toISOString().slice(0, 10), verifiedUntil = now + 60000;
  await env.DB.prepare("INSERT INTO intelligence_budget VALUES('ga4_core',?,0,1500,?,0),('gsc',?,0,2,?,0),('studio_catalogue',?,0,1,?,0)")
    .bind(day, verifiedUntil, day, verifiedUntil, day, verifiedUntil).run();
  const result = await (await app.request("http://127.0.0.1:8787/api/intelligence/refresh", {
    method: "POST", headers: { ...auth, Origin: "http://127.0.0.1:8787", "Content-Type": "application/json" },
    body: JSON.stringify({ filters: { days: 28, scope: "all" }, section: "overview" }),
  }, env)).json() as any;
  assert.equal(result.state, "pending");
  assert.equal(result.jobs.length, 5);
  const reserved = await env.DB.prepare("SELECT SUM(reserved) amount FROM intelligence_budget").first<{ amount: number }>();
  assert.equal(reserved?.amount, 0);
});

test("refresh blocks GA4 when compatibility and reports exceed its attested limit", async () => {
  const now = Date.now(), day = new Date(now).toISOString().slice(0, 10), verifiedUntil = now + 60000;
  await env.DB.prepare("INSERT INTO intelligence_budget VALUES('ga4_core',?,0,1499,?,0),('gsc',?,0,2,?,0),('studio_catalogue',?,0,1,?,0)")
    .bind(day, verifiedUntil, day, verifiedUntil, day, verifiedUntil).run();
  const result = await refreshIntelligence(env, { days: 28, scope: "all" }, "overview", now);
  assert.equal(result.state, "partial");
  assert.deepEqual(result.blockedSources, [{ source: "ga4", reason: "budget_unattested" }]);
  assert.deepEqual(result.jobs.map(({ source }) => source).sort(), ["gsc", "gsc", "studio"]);
  const jobs = await env.DB.prepare("SELECT COUNT(*) count FROM intelligence_jobs WHERE source='ga4'").first<{ count: number }>();
  assert.equal(jobs?.count, 0);
});

test("GA4 adapter reserves before OAuth and fails closed without current attestation", async () => {
  let calls = 0; globalThis.fetch = async () => { calls++; throw new Error("unexpected fetch"); };
  const result = await runIntelligenceGa4(env, "ga_overview", { start: "2026-11-01", end: "2026-11-28" });
  assert.equal(result.state, "quota_blocked");
  assert.equal(result.errorCode, "budget_unattested");
  assert.equal(calls, 0);
});

test("GA4 checks the exact compatible tuple before runReport and caches the answer", async () => {
  const now = Date.now();
  await env.DB.prepare("INSERT INTO intelligence_budget VALUES('ga4_core',?,0,1000,?,0)").bind(new Date(now).toISOString().slice(0, 10), now + 60000).run();
  const testEnv = { ...env, GOOGLE_OAUTH_CLIENT_ID: "fixture", GOOGLE_OAUTH_CLIENT_SECRET: "fixture", GA4_REFRESH_TOKEN: "fixture" } as Env;
  const requests: Array<{ url: string; body?: any }> = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input); let body: any;
    try { body = JSON.parse(String(init?.body)); } catch { body = undefined; }
    requests.push({ url, body });
    if (url.includes("oauth2.googleapis.com/token")) return Response.json({ access_token: "fixture-token" });
    if (url.endsWith(":checkCompatibility")) return Response.json({
      dimensionCompatibilities: body.dimensions.map((item: any) => ({ dimensionMetadata: { apiName: item.name }, compatibility: "COMPATIBLE" })),
      metricCompatibilities: body.metrics.map((item: any) => ({ metricMetadata: { apiName: item.name }, compatibility: "COMPATIBLE" })),
    });
    const dimensions = body.dimensions.map((item: any) => ({ name: item.name }));
    const metrics = body.metrics.map((item: any) => ({ name: item.name }));
    return Response.json({
      dimensionHeaders: dimensions, metricHeaders: metrics,
      rows: [{ dimensionValues: dimensions.map(() => ({ value: "" })), metricValues: metrics.map(() => ({ value: "1" })) }],
      propertyQuota: {
        tokensPerDay: { remaining: 1000 }, tokensPerHour: { remaining: 1000 },
        tokensPerProjectPerHour: { remaining: 1000 }, concurrentRequests: { remaining: 1 },
        serverErrorsPerProjectPerHour: { remaining: 2 },
      },
    });
  };
  const result = await runIntelligenceGa4(testEnv, "ga_overview", { start: "2026-11-01", end: "2026-11-28" });
  assert.equal(result.state, "available");
  assert.equal(requests.length, 3);
  assert.ok(requests[1].url.endsWith(":checkCompatibility"));
  assert.ok(requests[2].url.endsWith(":runReport"));
  assert.deepEqual(requests[1].body.metrics, requests[2].body.metrics);
  assert.deepEqual(requests[1].body.dimensionFilter, requests[2].body.dimensionFilter);
  const reserved = await env.DB.prepare("SELECT reserved FROM intelligence_budget WHERE resource='ga4_core'").first<{ reserved: number }>();
  assert.equal(reserved?.reserved, 1000);
});

test("GA4 compatibility unknown/incompatible fails closed before runReport", async () => {
  const now = Date.now();
  await env.DB.prepare("INSERT INTO intelligence_budget VALUES('ga4_core',?,0,1000,?,0)").bind(new Date(now).toISOString().slice(0, 10), now + 60000).run();
  const testEnv = { ...env, GOOGLE_OAUTH_CLIENT_ID: "fixture", GOOGLE_OAUTH_CLIENT_SECRET: "fixture", GA4_REFRESH_TOKEN: "fixture" } as Env;
  let reports = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("oauth2.googleapis.com/token")) return Response.json({ access_token: "fixture-token" });
    if (url.endsWith(":runReport")) { reports++; return Response.json({}); }
    const body = JSON.parse(String(init?.body));
    return Response.json({ dimensionCompatibilities: body.dimensions.map((item: any) => ({ dimensionMetadata: { apiName: item.name }, compatibility: "COMPATIBLE" })), metricCompatibilities: body.metrics.map((item: any, index: number) => ({ metricMetadata: { apiName: item.name }, compatibility: index === 0 ? "INCOMPATIBLE" : "COMPATIBLE" })) });
  };
  const result = await runIntelligenceGa4(testEnv, "ga_overview", { start: "2026-11-01", end: "2026-11-28" });
  assert.equal(result.state, "conditioned");
  assert.equal(result.errorCode, "ga4_incompatible");
  assert.equal(reports, 0);
  const cached = await env.DB.prepare("SELECT compatible FROM intelligence_ga4_compatibility WHERE query_id='ga_overview'").first<{ compatible: number }>();
  assert.equal(cached?.compatible, 0);
});

test("Realtime stays conditioned and classification uses revision CAS", async () => {
  await env.DB.prepare("INSERT INTO intelligence_pages VALUES(?,?,?,?,?,?,?,?,?)").bind("blog:test", "unresolved:blog:test", "blog:test", "unresolved", "pt", "published", "r1", "{}", Date.now()).run();
  const request = () => app.request("http://127.0.0.1:8787/api/intelligence/articles/blog:test/classification", {
    method: "PUT", headers: { ...auth, Origin: "http://127.0.0.1:8787", "Content-Type": "application/json" },
    body: JSON.stringify({ expectedRevision: 0, cluster: "C1", topicId: "topic-1", originVersion: "studio-1", reason: "Revisão humana", evidenceIds: [] }),
  }, env);
  assert.equal((await request()).status, 200);
  assert.equal((await request()).status, 409);
  const realtime = await app.request("http://127.0.0.1:8787/api/intelligence/realtime", { method: "POST", headers: { ...auth, Origin: "http://127.0.0.1:8787", "Content-Type": "application/json" }, body: JSON.stringify({ device: "mobile" }) }, env);
  assert.equal(realtime.status, 200);
  assert.equal((await realtime.json() as any).state, "conditioned");
});

test("busca lê os mesmos snapshots por consulta-página e preserva CTR sem divisor zero", async () => {
  const rows = [{ keys: ["design editorial", "https://marioserafim.com.br/blog/design"], clicks: 4, impressions: 20, ctr: 0.2, position: 6.5 }];
  await seedSnapshot("gsc", "gsc_pages", { aggregation: "byPage", rows: [{ keys: ["https://marioserafim.com.br/blog/design"], clicks: 4, impressions: 20, ctr: 0.2, position: 6.5 }] });
  await seedSnapshot("gsc", "gsc_queries", { aggregation: "byPage", rows: [{ keys: ["design editorial"], clicks: 4, impressions: 20, ctr: 0.2, position: 6.5 }] });
  await seedSnapshot("gsc", "gsc_query_page", { aggregation: "byPage", rows });
  const response = await app.request("http://127.0.0.1:8787/api/intelligence/search?start=2026-11-01&end=2026-11-28", { headers: auth }, env);
  assert.equal(response.status, 200);
  const data = await response.json() as any;
  assert.equal(data.state, "available");
  assert.equal(data.items[0].page, "https://marioserafim.com.br/blog/design");
  assert.equal(data.items[0].ctr, 0.2);
});

test("conversões contam dias distintos e não transformam eventos em leads ou vendas", async () => {
  await seedSnapshot("ga4", "ga_events", { dimensionHeaders: [{ name: "eventName" }], metricHeaders: [{ name: "eventCount" }], rows: [{ dimensionValues: [{ value: "contact_click" }], metricValues: [{ value: "5" }] }] });
  await seedSnapshot("ga4", "ga_event_daily", { dimensionHeaders: [{ name: "date" }, { name: "eventName" }], metricHeaders: [{ name: "eventCount" }], rows: [
    { dimensionValues: [{ value: "20261102" }, { value: "contact_click" }], metricValues: [{ value: "2" }] },
    { dimensionValues: [{ value: "20261103" }, { value: "contact_click" }], metricValues: [{ value: "3" }] },
  ] });
  const response = await app.request("http://127.0.0.1:8787/api/intelligence/conversions?start=2026-11-01&end=2026-11-28", { headers: auth }, env);
  assert.equal(response.status, 200);
  const data = await response.json() as any;
  const event = data.events.find((item: any) => item.name === "contact_click");
  assert.equal(event.value, 5);
  assert.equal(event.observedDays, 2);
  assert.equal(event.reason, "observed_event_not_unique_people");
});

test("overview compara snapshots compatíveis e não aciona regras fora de suas janelas", async () => {
  const current = { start: "2026-11-01", end: "2026-11-28" };
  const previous = { start: "2026-10-04", end: "2026-10-31" };
  const ga = (sessions: string) => ({ dimensionHeaders: [], metricHeaders: [{ name: "sessions" }], rows: [{ dimensionValues: [], metricValues: [{ value: sessions }] }] });
  const gsc = (impressions: number) => ({ aggregation: "byPage", rows: [{ keys: [], clicks: 20, impressions, ctr: impressions ? 20 / impressions : 0, position: 5 }] });
  await seedSnapshot("ga4", "ga_overview", ga("70"), current);
  await seedSnapshot("ga4", "ga_overview", ga("50"), previous);
  await seedSnapshot("gsc", "gsc_total", gsc(200), current);
  await seedSnapshot("gsc", "gsc_total", gsc(100), previous);
  const direct = await intelligenceOverview(env, { start: current.start, end: current.end });
  assert.equal(direct.comparisons[0].relativeChange, 0.4);
  const response = await app.request("http://127.0.0.1:8787/api/intelligence/overview?start=2026-11-01&end=2026-11-28", { headers: auth }, env);
  assert.equal(response.status, 200);
  const data = await response.json() as any;
  assert.equal(data.comparisons[0].absoluteChange, 20);
  assert.equal(data.comparisons[0].relativeChange, 0.4);
  assert.equal(data.comparisons[1].absoluteChange, 100);
  assert.equal(data.insights.length, 0);
});

test("catálogo projetado permite revisão humana de cluster com controle de revisão", async () => {
  const now = Date.now(), article = { id: "blog:fixture", contentId: "blog:fixture", slug: "fixture", title: "Artigo de fixture", category: "processo", status: "published", publishedAt: "2026-01-01", updatedAt: null, locale: "pt", canonicalUrl: null, canonicalVerified: false, pageKey: null, cluster: "C2", briefId: null, keywordIds: [], sourceRevision: "revision-1" };
  const projection = { version: "studio-intelligence-1.0", contentHash: "fixture-hash", knowledgeVersion: "studio-test", articles: [article], strategy: { knowledgeVersion: "studio-test", clusters: [{ id: "C1" }, { id: "C2" }, { id: "C3" }, { id: "C4" }], briefs: [], keywords: [], keywordCorpusComplete: false }, coverage: { complete: true, truncated: false, totalKnown: 1 }, nextCursor: null };
  const body = { version: "intelligence-1.0", data: projection };
  await env.DB.prepare("INSERT INTO analytics_cache(id,body_json,fetched_at,next_at,lease_until,error) VALUES(?,?,?,?,0,NULL)").bind("intel:v1:studio:studio_context:fixture", JSON.stringify(body), now, now + 60000).run();
  const response = await app.request("http://127.0.0.1:8787/api/intelligence/articles/blog:fixture/classification", {
    method: "PUT", headers: { ...auth, Origin: "http://127.0.0.1:8787", "Content-Type": "application/json" },
    body: JSON.stringify({ expectedRevision: 0, cluster: "C4", topicId: null, originVersion: "revision-1", reason: "Revisão humana", evidenceIds: [] }),
  }, env);
  assert.equal(response.status, 200);
  assert.equal((await response.json() as any).revision, 1);
  const content = await (await app.request("http://127.0.0.1:8787/api/intelligence/content", { headers: auth }, env)).json() as any;
  assert.equal(content.items[0].classification.cluster, "C4");
  assert.equal(content.items[0].classification.revision, 1);
  assert.equal(content.items[0].metrics, null);
  assert.equal(content.items[0].metricsState, "conditioned");
});

test("decisão de insight usa CAS de revisão e retorna o registro salvo", async () => {
  const request = (expectedRevision: number, action: "accepted" | "dismissed") => app.request("http://127.0.0.1:8787/api/intelligence/insights/R01:test/decision", {
    method: "POST", headers: { ...auth, Origin: "http://127.0.0.1:8787", "Content-Type": "application/json" },
    body: JSON.stringify({ expectedRevision, action, reason: "" }),
  }, env);
  const first = await request(0, "accepted");
  assert.equal(first.status, 200);
  assert.equal((await first.json() as any).revision, 1);
  assert.equal((await request(0, "dismissed")).status, 409);
  const second = await request(1, "dismissed");
  assert.equal(second.status, 200);
  assert.equal((await second.json() as any).revision, 2);
});

test("Jarvis interpreta o snapshot compartilhado sem chamar IA nem fornecedores", async () => {
  let calls = 0; globalThis.fetch = async () => { calls++; throw new Error("unexpected upstream request"); };
  const actor = newDialogue("test");
  actor.send({ type: "MESSAGE", text: "visão geral da Inteligência", area: "for-you", clock: Date.parse("2026-11-04T12:00:00Z"), tone: "discreto" });
  const answer = await answerDialogueIntelligence(env, actor.getSnapshot().context);
  assert.equal(answer.ai.enabled, false);
  assert.equal(answer.incomplete, true);
  assert.match(answer.text, /franquia gratuita/);
  assert.equal(calls, 0);
  actor.stop();
});
