import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { readFile } from "node:fs/promises";
import { migrationStatements } from "./migration-statements";
import { reserveIntelligenceQuota, enqueueIntelligenceJob, claimIntelligenceJob, publishIntelligenceSnapshot } from "../src/intelligence-store";
import type { Env } from "../src/env";
let mf: Miniflare, env: Env;
before(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {fetch(){return new Response("test")}}', compatibilityDate: "2026-10-01", d1Databases: ["DB"] }));
  env = { DB: await mf.getD1Database("DB") as unknown as D1Database, ENVIRONMENT: "development" };
  await env.DB.prepare("CREATE TABLE analytics_cache(id TEXT PRIMARY KEY,body_json TEXT,fetched_at INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL DEFAULT 0,lease_until INTEGER NOT NULL DEFAULT 0,error TEXT)").run();
  const sql = await readFile(new URL("../migrations/0024_intelligence.sql", import.meta.url), "utf8");
  for (const statement of migrationStatements(sql)) await env.DB.prepare(statement).run();
});
after(async () => mf.dispose());

test("reserva ausente ou desatualizada falha fechada; concorrência respeita teto", async () => {
  const now = Date.now();
  assert.equal(await reserveIntelligenceQuota(env, "ga4_core", 500, now), false);
  await env.DB.prepare("INSERT INTO intelligence_budget VALUES('ga4_core',?,0,500,?,0)").bind(new Date(now).toISOString().slice(0,10), now + 60000).run();
  const outcomes = await Promise.all([reserveIntelligenceQuota(env, "ga4_core", 500, now), reserveIntelligenceQuota(env, "ga4_core", 500, now)]);
  assert.equal(outcomes.filter(Boolean).length, 1);
  assert.equal(await reserveIntelligenceQuota(env, "gsc", 1, now), false);
});

test("lease expirado pode ser retomado e token antigo não publica snapshot", async () => {
  const now = Date.now();
  const queued = await enqueueIntelligenceJob(env, "ga4", "ga_overview", "f".repeat(64), { range: { start: "2026-11-01", end: "2026-11-28" }, query: "ga_overview" }, now);
  const first = await claimIntelligenceJob(env, now);
  assert.equal(first?.id, queued.id);
  const second = await claimIntelligenceJob(env, now + 91000);
  assert.ok(second?.lease_token);
  const envelope = { version: "intelligence-1.0", state: "available", filterHash: "f".repeat(64), requested: { start: "2026-11-01", end: "2026-11-28", timeZone: "America/Rio_Branco" }, effective: null, previous: null, fetchedAt: new Date(now).toISOString(), expiresAt: new Date(now + 1000).toISOString(), stale: false, source: "ga4", snapshotId: "intel:v1:ga4:ga_overview:test", coverage: { complete: true, truncated: false, privacy: false, sampled: false, rowCount: 0, returnedRows: 0, sourceTimeZone: "America/Rio_Branco", limitations: [] }, data: null, errorCode: null, retryAt: null } as const;
  assert.equal(await publishIntelligenceSnapshot(env, first!, "intel:v1:ga4:ga_overview:test", envelope as any, 3600, now + 91000), false);
  assert.equal(await publishIntelligenceSnapshot(env, second!, "intel:v1:ga4:ga_overview:test", envelope as any, 3600, now + 91000), true);
});

test("falha no checkpoint reverte a gravação do snapshot", async () => {
  const now = Date.now();
  const key = "intel:v1:ga4:ga_overview:rollback";
  const queued = await enqueueIntelligenceJob(env, "ga4", "ga_overview", "a".repeat(64), {}, now);
  const lease = await claimIntelligenceJob(env, now);
  assert.equal(lease?.id, queued.id);
  await env.DB.prepare(`CREATE TRIGGER reject_checkpoint BEFORE UPDATE OF state ON intelligence_jobs
    WHEN NEW.state='done' BEGIN SELECT RAISE(ABORT,'checkpoint_failed'); END`).run();
  try {
    const envelope = { version: "intelligence-1.0", state: "available", source: "ga4" } as Parameters<typeof publishIntelligenceSnapshot>[3];
    await assert.rejects(publishIntelligenceSnapshot(env, lease!, key, envelope, 3600, now), /checkpoint_failed/);
    assert.equal(await env.DB.prepare("SELECT id FROM analytics_cache WHERE id=?").bind(key).first(), null);
  } finally {
    await env.DB.prepare("DROP TRIGGER reject_checkpoint").run();
  }
});
