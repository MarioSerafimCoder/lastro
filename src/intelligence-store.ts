import type { Env } from "./env";
import { first, stmt } from "./db";
import { sha256 } from "./hash";
import type { IntelligenceEnvelope } from "../packages/contracts/intelligence";

export type IntelligenceJob = { id: string; source: string; query_id: string; filter_hash: string; payload_json: string; state: string; next_at: number; lease_until: number; lease_token: string | null; attempts: number };
const MAX_SNAPSHOT_BYTES = 262144;
const DAY = 86400000;

export async function intelligenceFilterHash(value: unknown) {
  return sha256(JSON.stringify(value));
}
export function utcDay(at = Date.now()) { return new Date(at).toISOString().slice(0, 10); }
export const windowStart = (at = Date.now()) => utcDay(Math.floor(at / DAY) * DAY);

export async function loadIntelligenceSnapshot<T>(env: Env, key: string): Promise<{ body: IntelligenceEnvelope<T>; fetchedAt: number; nextAt: number } | null> {
  if (!key.startsWith("intel:v1:") || key.length > 240) return null;
  const row = await first<{ body_json: string | null; fetched_at: number; next_at: number; error: string | null }>(env.DB, "SELECT body_json,fetched_at,next_at,error FROM analytics_cache WHERE id=?", key);
  if (!row?.body_json || row.error) return null;
  try {
    const body = JSON.parse(row.body_json) as IntelligenceEnvelope<T>;
    if (body.version !== "intelligence-1.0" || body.snapshotId !== key) return null;
    return { body, fetchedAt: row.fetched_at, nextAt: row.next_at };
  } catch { return null; }
}

export async function reserveIntelligenceQuota(env: Env, resource: "ga4_core" | "gsc" | "ga4_realtime" | "studio_catalogue", units = 1, at = Date.now()) {
  const validUnits = Number.isInteger(units) && units >= 1 && (
    resource === "ga4_core" ? units === 500 :
    resource === "gsc" ? units <= 5 : units === 1
  );
  if (!validUnits) return false;
  const row = await first<{ reserved: number }>(env.DB,
    `UPDATE intelligence_budget SET reserved=reserved+?
     WHERE resource=? AND window_start=? AND blocked=0 AND verified_until>=? AND reserved+?<=ceiling
     RETURNING reserved`, units, resource, windowStart(at), at, units);
  return row !== null;
}

/** Refreshes the GA4 attestation only from a complete provider quota response. */
export async function attestIntelligenceGa4Quota(env: Env, quota: unknown, at = Date.now()) {
  const value = quota && typeof quota === "object" ? quota as Record<string, any> : null;
  const required = ["tokensPerDay", "tokensPerHour", "tokensPerProjectPerHour"];
  const statuses = required.map((key) => value?.[key]);
  const valid = value !== null && statuses.every((item) => Number.isSafeInteger(item?.remaining) && item.remaining >= 1000) &&
    Number.isSafeInteger(value?.concurrentRequests?.remaining) && value.concurrentRequests.remaining >= 1 &&
    Number.isSafeInteger(value?.serverErrorsPerProjectPerHour?.remaining) && value.serverErrorsPerProjectPerHour.remaining >= 2;
  const result = await stmt(env.DB,
    `UPDATE intelligence_budget SET blocked=?,verified_until=?
     WHERE resource='ga4_core' AND window_start=? RETURNING resource`,
    valid ? 0 : 1, valid ? at + 60 * 60 * 1000 : at, windowStart(at)).first();
  return valid && result !== null;
}

export async function intelligenceQuotaAvailable(env: Env, resource: "ga4_core" | "gsc" | "ga4_realtime" | "studio_catalogue", units: number, at = Date.now()) {
  if (!Number.isInteger(units) || units < 1) return false;
  const row = await first<{ available: number }>(env.DB,
    `SELECT 1 AS available FROM intelligence_budget WHERE resource=? AND window_start=? AND blocked=0 AND verified_until>=? AND reserved+?<=ceiling LIMIT 1`,
    resource, windowStart(at), at, units);
  return row !== null;
}

export async function loadGa4Compatibility(env: Env, queryId: string, requestHash: string, at = Date.now()): Promise<boolean | null> {
  const row = await first<{ compatible: number }>(env.DB,
    "SELECT compatible FROM intelligence_ga4_compatibility WHERE query_id=? AND request_hash=? AND expires_at>=?",
    queryId, requestHash, at);
  return row ? row.compatible === 1 : null;
}
export async function saveGa4Compatibility(env: Env, queryId: string, requestHash: string, compatible: boolean, at = Date.now()) {
  return stmt(env.DB,
    `INSERT INTO intelligence_ga4_compatibility(query_id,request_hash,compatible,checked_at,expires_at) VALUES(?,?,?,?,?)
     ON CONFLICT(query_id,request_hash) DO UPDATE SET compatible=excluded.compatible,checked_at=excluded.checked_at,expires_at=excluded.expires_at`,
    queryId, requestHash, compatible ? 1 : 0, at, at + 24 * 60 * 60 * 1000).run();
}

export async function enqueueIntelligenceJob(env: Env, source: "ga4" | "gsc" | "studio", queryId: string, filterHash: string, payload: unknown, at = Date.now()) {
  if (queryId.length > 80 || filterHash.length > 128) throw new Error("invalid_intelligence_job");
  const json = JSON.stringify(payload);
  if (new TextEncoder().encode(json).byteLength > 4096) throw new Error("intelligence_job_too_large");
  const id = `${source}:${queryId}:${filterHash}`;
  await stmt(env.DB,
    `INSERT INTO intelligence_jobs(id,source,query_id,filter_hash,payload_json,state,next_at,lease_until,attempts,updated_at)
     VALUES(?,?,?,?,?,'pending',?,0,0,?)
     ON CONFLICT(source,query_id,filter_hash) DO UPDATE SET
       payload_json=excluded.payload_json,
       state=CASE WHEN intelligence_jobs.state IN ('running','blocked') THEN intelligence_jobs.state ELSE 'pending' END,
       next_at=MIN(intelligence_jobs.next_at,excluded.next_at),updated_at=excluded.updated_at`,
    id, source, queryId, filterHash, json, at, at).run();
  return { id, state: "pending" as const };
}

export async function claimIntelligenceJob(env: Env, at = Date.now()): Promise<IntelligenceJob | null> {
  const token = crypto.randomUUID();
  return first<IntelligenceJob>(env.DB,
    `UPDATE intelligence_jobs SET state='running',lease_token=?,lease_until=?,attempts=attempts+1,updated_at=?
     WHERE id=(SELECT id FROM intelligence_jobs WHERE state IN ('pending','running') AND next_at<=? AND lease_until<=? ORDER BY next_at,updated_at LIMIT 1)
       AND state IN ('pending','running') AND lease_until<=? RETURNING *`, token, at + 90000, at, at, at, at);
}

export async function publishIntelligenceSnapshot<T>(env: Env, lease: IntelligenceJob, key: string, envelope: IntelligenceEnvelope<T>, ttlSeconds: number, at = Date.now()) {
  if (!key.startsWith("intel:v1:") || key.length > 240 || ttlSeconds < 60 || ttlSeconds > 86400) return false;
  const body = JSON.stringify({ ...envelope, snapshotId: key });
  if (new TextEncoder().encode(body).byteLength > MAX_SNAPSHOT_BYTES) throw new Error("intelligence_snapshot_too_large");
  const expires = at + ttlSeconds * 1000;
  const result = await stmt(env.DB,
    `INSERT INTO analytics_cache(id,body_json,fetched_at,next_at,lease_until,error)
     SELECT ?,?,?,?,0,NULL WHERE EXISTS(
       SELECT 1 FROM intelligence_jobs WHERE id=? AND state='running' AND lease_token=? AND lease_until>=?
     )
     ON CONFLICT(id) DO UPDATE SET body_json=excluded.body_json,fetched_at=excluded.fetched_at,next_at=excluded.next_at,lease_until=0,error=NULL
     WHERE EXISTS(SELECT 1 FROM intelligence_jobs WHERE id=? AND state='running' AND lease_token=? AND lease_until>=?)`,
    key, body, at, expires, lease.id, lease.lease_token, at, lease.id, lease.lease_token, at).run();
  if (!result.meta.changes) return false;
  const done = await stmt(env.DB,
    "UPDATE intelligence_jobs SET state='done',lease_token=NULL,lease_until=0,updated_at=? WHERE id=? AND state='running' AND lease_token=? AND lease_until>=?",
    at, lease.id, lease.lease_token, at).run();
  return done.meta.changes === 1;
}

export async function blockIntelligenceJob(env: Env, lease: IntelligenceJob, reason: string, at = Date.now()) {
  const safe = /^[a-z0-9_]{1,48}$/.test(reason) ? reason : "blocked";
  return stmt(env.DB,
    "UPDATE intelligence_jobs SET state='blocked',payload_json=?,lease_token=NULL,lease_until=0,updated_at=? WHERE id=? AND state='running' AND lease_token=? AND lease_until>=?",
    JSON.stringify({ blockedReason: safe }), at, lease.id, lease.lease_token, at).run();
}

export async function intelligenceJobCounts(env: Env) {
  const rows = await env.DB.prepare("SELECT state,COUNT(*) count FROM intelligence_jobs GROUP BY state").all<{ state: string; count: number }>();
  return Object.fromEntries(rows.results.map((row) => [row.state, row.count]));
}

export async function deleteExpiredIntelligenceSnapshots(env: Env, at = Date.now()) {
  return stmt(env.DB,
    "DELETE FROM analytics_cache WHERE id LIKE 'intel:v1:%' AND fetched_at<? AND id IN (SELECT id FROM analytics_cache WHERE id LIKE 'intel:v1:%' ORDER BY fetched_at ASC LIMIT 20)",
    at - 180 * DAY).run();
}
