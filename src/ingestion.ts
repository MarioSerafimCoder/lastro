import {
  candidateSchema,
  type Candidate,
  type Quality,
  type Policy,
  type Source,
  type IngestionRun,
} from "../packages/contracts/index";
import { collect, UpstreamError, type Fetcher } from "./connectors";
import { cycleKey, nextCycle, retryAt } from "./schedule";
import {
  first,
  rows,
  stmt,
  id,
  now,
  policy,
  sourceView,
  type SourceRow,
} from "./db";
import { ApiFault, must } from "./errors";
import type { Env } from "./env";
import { canonicalUrl, normalizeCandidate, folded } from "./normalize";
import { captureStatement, processingAllowed } from "./synopsis-evidence";
import { refreshFeedSummaries } from "./feed-summary-refresh";
import { classifyRadar } from "./ranking";
import { expireRadar, retentionDue } from "./radar-retention";
import {
  automaticReviewReasons,
  evaluate,
  prefilter,
  matchedTopics,
} from "./quality";

export function identifierKey(
  i: Candidate["identifiers"][number],
  s: Source,
): string {
  return i.scheme === "source_guid" ? `${s.id}:${i.value}` : i.value;
}
export async function duplicate(
  db: D1Database,
  c: Candidate,
  s: Source,
): Promise<string | null> {
  let url = "";
  try {
    url = canonicalUrl(c.url);
  } catch {
    /* invalid candidates still audited */
  }
  const found = await first<{ id: string }>(
    db,
    `SELECT id FROM contents WHERE canonical_url=? UNION SELECT content_id id FROM content_identifiers WHERE (scheme,value) IN (SELECT json_extract(value,'$.scheme'),json_extract(value,'$.value') FROM json_each(?)) LIMIT 1`,
    url,
    JSON.stringify(
      c.identifiers.map((i) => ({ ...i, value: identifierKey(i, s) })),
    ),
  );
  return found?.id ?? null;
}
export async function saveContent(
  db: D1Database,
  c: Candidate,
  s: Source,
  q: Quality,
  status: "approved" | "pending",
  existingId?: string,
  reviewer: "owner" | "heuristic" = "heuristic",
  observedAt = Date.now(),
  firstSeenAt?: string,
): Promise<string> {
  const contentId = existingId ?? id(),
    at = new Date(observedAt).toISOString(),
    publicationId = c.publication ? `pub:${folded(c.publication)}` : null;
  const statements: D1PreparedStatement[] = [];
  if (publicationId)
    statements.push(
      stmt(
        db,
        "INSERT OR IGNORE INTO publications VALUES (?,?)",
        publicationId,
        c.publication,
      ),
    );
  statements.push(
    stmt(
      db,
      `INSERT INTO contents (id,source_id,publication_id,canonical_url,title,metadata_json,published_at,collected_at,kind,language,editorial_status,quality_score,quality_json,first_seen_at,approved_at,radar_category)
 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET publication_id=excluded.publication_id, canonical_url=excluded.canonical_url,title=excluded.title,metadata_json=excluded.metadata_json,published_at=excluded.published_at,kind=excluded.kind,language=excluded.language,editorial_status=excluded.editorial_status,quality_score=excluded.quality_score,quality_json=excluded.quality_json,approved_at=COALESCE(contents.approved_at,excluded.approved_at),radar_category=excluded.radar_category`,
      contentId,
      s.id,
      publicationId,
      canonicalUrl(c.url),
      c.title,
      JSON.stringify(c),
      c.publishedAt,
      at,
      c.kind,
      c.language,
      status,
      q.score,
      JSON.stringify(q),
      firstSeenAt ?? at,
      status === "approved" ? at : null,
      c.kind === "paper" ? null : classifyRadar(c, s),
    ),
  );
  if (existingId)
    statements.push(
      stmt(db, "DELETE FROM content_authors WHERE content_id=?", contentId),
      stmt(db, "DELETE FROM content_taxonomies WHERE content_id=?", contentId),
      stmt(db, "DELETE FROM content_identifiers WHERE content_id=?", contentId),
    );
  statements.push(
    stmt(
      db,
      `INSERT INTO content_synopses(content_id,metadata_json,updated_at) VALUES (?,?,?)
      ON CONFLICT(content_id) DO UPDATE SET metadata_json=excluded.metadata_json,status='pending',text=NULL,evidence_json=NULL,evidence_key=NULL,observed_evidence_key=NULL,attempts=0,technical_retries=0,retry_at=NULL,inference_started=0,validated_at=NULL,validation_json=NULL,validation_mode=NULL,lease_token=NULL,block_code='metadata_changed',updated_at=excluded.updated_at,validation_note='Metadados alterados: exige nova revisão'
      WHERE content_synopses.metadata_json<>excluded.metadata_json`,
      contentId,
      JSON.stringify(c),
      at,
    ),
  );
  statements.push(
    stmt(
      db,
      "INSERT INTO content_identifiers SELECT ?,json_extract(value,'$.scheme'),json_extract(value,'$.value') FROM json_each(?)",
      contentId,
      JSON.stringify(
        c.identifiers.map((i) => ({ ...i, value: identifierKey(i, s) })),
      ),
    ),
  );
  const authors = c.authors.map((a, pos) => {
    // Never merge same-name authors without a persistent identifier.
    const identity = a.orcid ?? a.openalex ?? `${contentId}:${pos}`,
      authorId = `author:${identity}`;
    return {
      id: authorId,
      identity,
      name: a.name,
      pos,
      identifiers: [
        { scheme: "orcid", value: a.orcid },
        { scheme: "openalex", value: a.openalex },
      ].filter((i) => i.value !== null),
    };
  });
  const authorJson = JSON.stringify(authors);
  statements.push(
    stmt(
      db,
      "INSERT OR IGNORE INTO authors SELECT json_extract(value,'$.id'),json_extract(value,'$.name'),json_extract(value,'$.identity') FROM json_each(?)",
      authorJson,
    ),
  );
  if (authors.some((a) => a.identifiers.length))
    statements.push(
      stmt(
        db,
        "INSERT OR IGNORE INTO author_identifiers SELECT json_extract(a.value,'$.id'),json_extract(i.value,'$.scheme'),json_extract(i.value,'$.value') FROM json_each(?) a,json_each(a.value,'$.identifiers') i",
        authorJson,
      ),
    );
  statements.push(
    stmt(
      db,
      "INSERT OR IGNORE INTO content_authors SELECT ?,json_extract(value,'$.id'),json_extract(value,'$.pos') FROM json_each(?)",
      contentId,
      authorJson,
    ),
  );
  const topics = JSON.stringify([
    ...new Set([...c.topics, ...matchedTopics(c, s)].map(folded)),
  ]);
  statements.push(
    stmt(
      db,
      "INSERT OR IGNORE INTO taxonomies SELECT 'topic:'||value,'topic',value FROM json_each(?)",
      topics,
    ),
  );
  statements.push(
    stmt(
      db,
      "INSERT OR IGNORE INTO content_taxonomies SELECT ?,'topic:'||value FROM json_each(?)",
      contentId,
      topics,
    ),
  );
  statements.push(
    stmt(
      db,
      "INSERT INTO quality_evaluations VALUES (?,?,?,?,?,?)",
      id(),
      contentId,
      q.version,
      JSON.stringify(q),
      reviewer,
      at,
    ),
  );
  await db.batch(statements);
  return contentId;
}
export async function processCandidate(
  db: D1Database,
  raw: Candidate,
  s: Source,
  runId: string,
  at = Date.now(),
  activePolicy?: Policy,
  firstSeenAt?: string,
  recordDiscovery = true,
): Promise<{ outcome: string; contentId: string | null; candidateId: string }> {
  let c = normalizeCandidate(raw);
  if (!s.summaryAllowed) c = { ...c, description: null };
  if (!s.imageAllowed) c = { ...c, imageUrl: null };
  c.topics = [...new Set([...c.topics, ...matchedTopics(c, s)])].slice(0, 30);
  const p = activePolicy ?? (await policy(db)),
    reasons = prefilter(c, s, at);
  let contentId: string | null = null,
    outcome = "rejected",
    autoApproved = false;
  // A later withdrawal must remove the existing reference from the index.
  if (s.status === "approved" && (c.retracted || c.access === "unavailable")) {
    contentId = await duplicate(db, c, s);
    if (contentId) {
      const change = {
        ...(c.retracted ? { retracted: true } : {}),
        ...(c.access === "unavailable"
          ? { access: "unavailable", accessNote: c.accessNote }
          : {}),
      };
      await stmt(
        db,
        "UPDATE contents SET editorial_status='rejected',metadata_json=json_patch(metadata_json,?) WHERE id=?",
        JSON.stringify(change),
        contentId,
      ).run();
    }
  }
  if (!reasons.length) {
    contentId = await duplicate(db, c, s);
    const existing = contentId
      ? await first<{
          editorial_status: string;
          source_id: string;
          expired_at: string | null;
        }>(
          db,
          "SELECT editorial_status,source_id,expired_at FROM contents WHERE id=?",
          contentId,
        )
      : null;
    if (existing?.expired_at) {
      outcome = "expired";
      reasons.push("expired_reference");
    } else if (
      !contentId ||
      (existing?.editorial_status === "pending" && existing.source_id === s.id)
    ) {
      const q = evaluate(c, s, p, at);
      const similar = await first<{ id: string }>(
        db,
        "SELECT id FROM contents WHERE source_id=? AND lower(trim(title))=lower(trim(?)) AND id<>? LIMIT 1",
        s.id,
        c.title,
        contentId ?? "",
      );
      const reviewReasons = automaticReviewReasons(c, s, p, q, at, !!similar);
      const approved = reviewReasons.length === 0;
      if (similar) reasons.push(`possible_title_duplicate:${similar.id}`);
      if (!approved) reasons.push(...reviewReasons);
      outcome = approved ? "approved" : contentId ? "duplicate" : "pending";
      try {
        if (!contentId || approved) {
          contentId = await saveContent(
            db,
            c,
            s,
            q,
            approved ? "approved" : "pending",
            contentId ?? undefined,
            "heuristic",
            at,
            firstSeenAt,
          );
          autoApproved = approved;
        }
      } catch (e) {
        const concurrent = await duplicate(db, c, s);
        if (!concurrent) throw e;
        contentId = concurrent;
        outcome = "duplicate";
        reasons.push("concurrent_duplicate");
        autoApproved = false;
      }
    } else {
      outcome = "duplicate";
      reasons.push("duplicate_identifier");
    }
  }
  const candidateId = id();
  const recordedAt = new Date(at).toISOString();
  const statements = [
    stmt(
      db,
      "INSERT INTO ingestion_candidates VALUES (?,?,?,?,?,?,?,?)",
      candidateId,
      runId,
      s.id,
      contentId,
      JSON.stringify(c),
      outcome,
      JSON.stringify(reasons),
      recordedAt,
    ),
  ];
  if (s.connector === "rss" && recordDiscovery) {
    try {
      statements.push(
        stmt(
          db,
          "INSERT OR IGNORE INTO radar_seen VALUES (?,?,?)",
          s.id,
          canonicalUrl(c.url),
          firstSeenAt ?? recordedAt,
        ),
      );
    } catch {
      /* Invalid URLs are audited, never dedup keys. */
    }
  }
  if (autoApproved)
    statements.push(
      stmt(
        db,
        "INSERT INTO editorial_decisions VALUES (?,?,?,?,?,?)",
        id(),
        candidateId,
        contentId,
        "approved",
        `Aprovação automática: fonte autorizada, política ${p.version}, metadados e qualidade verificados.`,
        recordedAt,
      ),
    );
  if (statements.length === 1) await statements[0].run();
  else await db.batch(statements);
  return { outcome, contentId, candidateId };
}
export async function ingestSource(
  env: Env,
  sourceId: string,
  fetcher?: Fetcher,
  clock = Date.now(),
): Promise<IngestionRun> {
  const row = must(
      await first<SourceRow>(
        env.DB,
        "SELECT * FROM sources WHERE id=?",
        sourceId,
      ),
    ),
    source = sourceView(row);
  if (
    source.connector === "rss" &&
    !["BR", "US"].includes(source.country ?? "") &&
    !(processingAllowed(source) && source.synopsisLicenseUrl)
  )
    throw new ApiFault(
      409,
      "source_country_excluded",
      "Fonte fora do recorte editorial.",
    );
  if (source.status !== "approved")
    throw new ApiFault(
      409,
      "source_not_approved",
      "A fonte precisa estar aprovada.",
    );
  if (!source.metadataAllowed)
    throw new ApiFault(
      409,
      "metadata_not_authorized",
      "Coleta não autorizada.",
    );
  const at = new Date(clock).toISOString(),
    leaseToken = id();
  const locked = await first<{ has_queue: number }>(
    env.DB,
    `UPDATE sources SET lease_until=?,lease_token=?,last_processed_at=? WHERE id=? AND status='approved' AND (retry_at IS NULL OR retry_at<=?) AND (lease_until IS NULL OR lease_until<?) AND (EXISTS(SELECT 1 FROM ingestion_queue WHERE source_id=sources.id) OR ((next_fetch_at IS NULL OR next_fetch_at<=?) AND (connector='rss' OR last_cycle_key IS NULL OR last_cycle_key<>?)))
    RETURNING EXISTS(SELECT 1 FROM ingestion_queue WHERE source_id=sources.id) has_queue`,
    new Date(clock + 300000).toISOString(),
    leaseToken,
    at,
    sourceId,
    at,
    at,
    at,
    cycleKey(source, clock),
  );
  if (!locked)
    throw new ApiFault(
      409,
      "source_busy_or_not_due",
      "Fonte em coleta ou aguardando intervalo mínimo.",
    );
  const run: IngestionRun = {
    id: id(),
    sourceId,
    status: "running",
    received: 0,
    accepted: 0,
    pending: 0,
    rejected: 0,
    duplicates: 0,
    queuedRemaining: 0,
    error: null,
  };
  let retryAfter = 0;
  let newReferences: number | null = null;
  let discoveryOnly = false;
  try {
    await stmt(
      env.DB,
      "UPDATE ingestion_runs SET status='failed',error='interrupted_run',finished_at=? WHERE source_id=? AND status='running'",
      at,
      sourceId,
    ).run();
    await stmt(
      env.DB,
      "INSERT INTO ingestion_runs (id,source_id,started_at,status,cycle_key) VALUES (?,?,?,?,?)",
      run.id,
      sourceId,
      at,
      "running",
      row.last_cycle_key,
    ).run();
    if (!locked.has_queue) {
      await env.DB.batch([
        stmt(
          env.DB,
          "UPDATE sources SET last_attempt_at=? WHERE id=?",
          at,
          sourceId,
        ),
        stmt(
          env.DB,
          "UPDATE ingestion_runs SET discovery=1,cycle_key=? WHERE id=?",
          cycleKey(source, clock),
          run.id,
        ),
      ]);
      const [fingerprintedAt, fingerprint] = (row.rss_fingerprint ?? "").split(":");
      const fingerprintAge = clock - Number(fingerprintedAt);
      const collected = await collect(source, env, row, fetcher, undefined, false, {
        sourceKey: JSON.stringify(["rss-v1", row.name, row.url, row.config_json]),
        previous: fingerprint && fingerprintAge >= 0 && fingerprintAge < 7 * 86400000 ? fingerprint : null,
      });
      const storeFingerprint = !collected.notModified && collected.rssFingerprint !== undefined;
      run.received = collected.items.length;
      // Leave a full RSS discovery's queue for subsequent invocations. Parsing
      // and classifying a burst in the same invocation share the CPU budget.
      discoveryOnly = source.connector === "rss" && run.received >= 8;
      const hasItems = collected.items.length > 0;
      const canonicalUrls = collected.items.map((candidate) => {
        try { return canonicalUrl(candidate.url); } catch { return null; }
      });
      const refresh = source.connector === "rss" && source.summaryAllowed && hasItems
        ? refreshFeedSummaries(env.DB, source, collected.items, canonicalUrls)
        : null;
      const discovered = await env.DB.batch([
        ...(collected.captures?.length
          ? [captureStatement(env.DB, source, collected.captures, at)]
          : []),
        ...(hasItems
          ? [
              stmt(
                env.DB,
                `INSERT OR IGNORE INTO ingestion_queue (source_id,payload_json,canonical_url,first_seen_at)
          SELECT ?,json_extract(value,'$.candidate'),json_extract(value,'$.canonicalUrl'),? FROM json_each(?) item
          WHERE ?='openalex' OR NOT EXISTS(SELECT 1 FROM radar_seen r WHERE r.source_id=? AND r.canonical_url=json_extract(item.value,'$.canonicalUrl'))
          OR EXISTS(SELECT 1 FROM contents c WHERE c.source_id=? AND c.canonical_url=json_extract(item.value,'$.canonicalUrl') AND c.editorial_status='pending' AND c.expired_at IS NULL)`,
                sourceId,
                at,
                JSON.stringify(collected.items.map((candidate, index) => ({
                  candidate, canonicalUrl: canonicalUrls[index],
                }))),
                source.connector,
                sourceId,
                sourceId,
              ),
              stmt(
                env.DB,
                `INSERT OR IGNORE INTO radar_seen SELECT source_id,canonical_url,first_seen_at FROM ingestion_queue WHERE source_id=? AND canonical_url IS NOT NULL`,
                sourceId,
              ),
            ]
          : []),
        stmt(
          env.DB,
          "UPDATE sources SET etag=?,last_modified=?,last_cycle_key=?,last_success_at=?,next_fetch_at=?,rss_fingerprint=CASE WHEN ?=1 THEN rss_fingerprint ELSE ? END WHERE id=? AND lease_token=?",
          collected.etag,
          collected.lastModified,
          cycleKey(source, clock),
          at,
          nextCycle(source, clock),
          Number(!storeFingerprint),
          collected.rssFingerprint ? `${clock}:${collected.rssFingerprint}` : null,
          sourceId,
          leaseToken,
        ),
        ...(refresh ? [refresh] : []),
      ]);
      newReferences = hasItems
        ? (discovered[collected.captures?.length ? 2 : 1].meta.changes ?? 0)
        : 0;
      if (collected.notModified) run.status = "not_modified";
    }
    const queued = discoveryOnly
      ? []
      : await rows<{
          id: number;
          payload_json: string;
          existing_pending: number;
          first_seen_at: string | null;
        }>(
          env.DB,
          `SELECT iq.id,iq.payload_json,iq.first_seen_at,EXISTS(SELECT 1 FROM contents c WHERE c.source_id=iq.source_id AND c.editorial_status='pending' AND (
        iq.canonical_url IS NULL OR c.canonical_url=iq.canonical_url OR EXISTS(SELECT 1 FROM content_identifiers ci JOIN json_each(iq.payload_json,'$.identifiers') j
        ON ci.scheme=json_extract(j.value,'$.scheme') AND ci.value=CASE WHEN json_extract(j.value,'$.scheme')='source_guid' THEN iq.source_id||':'||json_extract(j.value,'$.value') ELSE json_extract(j.value,'$.value') END
        WHERE ci.content_id=c.id))) existing_pending FROM ingestion_queue iq WHERE iq.source_id=? ORDER BY iq.id LIMIT ?`,
          sourceId,
          env.INGEST_BATCH_SIZE === "1" ? 1 : 2,
        );
    const activePolicy = queued.length ? await policy(env.DB) : null;
    // Updating an existing reference requires extra relation writes. Limit that
    // invocation to one item without an additional D1 round trip.
    const batch =
      source.autoApprove && queued.some((item) => item.existing_pending)
        ? queued.slice(0, 1)
        : queued;
    for (const queuedItem of batch) {
      const current = await first<{ status: string }>(
        env.DB,
        "SELECT status FROM sources WHERE id=?",
        sourceId,
      );
      if (current?.status !== "approved") {
        run.status = "partial";
        run.error = "source_approval_revoked";
        break;
      }
      const result = await processCandidate(
        env.DB,
        JSON.parse(queuedItem.payload_json),
        source,
        run.id,
        clock,
        activePolicy ?? undefined,
        queuedItem.first_seen_at ?? at,
        false,
      );
      if (result.outcome === "approved") run.accepted++;
      else if (result.outcome === "pending") run.pending++;
      else if (result.outcome === "duplicate") run.duplicates++;
      else run.rejected++;
      await stmt(
        env.DB,
        "DELETE FROM ingestion_queue WHERE id=?",
        queuedItem.id,
      ).run();
    }
    run.queuedRemaining = (await first<{ count: number }>(
      env.DB,
      "SELECT COUNT(*) count FROM ingestion_queue WHERE source_id=?",
      sourceId,
    ))!.count;
    if (run.status === "running")
      run.status = run.queuedRemaining ? "partial" : "completed";
  } catch (e) {
    if (e instanceof UpstreamError) retryAfter = e.retryAt;
    run.status = "failed";
    run.error =
      e instanceof Error &&
      /^(upstream_\d+|invalid_[a-z_]+|unsupported_feed|response_too_large|network_or_parse_error|fetch_host_not_allowed|credential_in_source_url)$/.test(
        e.message,
      )
        ? e.message
        : "ingestion_failed";
  } finally {
    if (run.status === "failed")
      run.queuedRemaining = (await first<{ count: number }>(
        env.DB,
        "SELECT COUNT(*) count FROM ingestion_queue WHERE source_id=?",
        sourceId,
      ))!.count;
    await env.DB.batch([
      stmt(
        env.DB,
        "UPDATE ingestion_runs SET status=?,finished_at=?,accepted=?,pending=?,rejected=?,duplicates=?,queued_remaining=?,error=?,received=?,new_references=? WHERE id=?",
        run.status,
        new Date(clock).toISOString(),
        run.accepted,
        run.pending,
        run.rejected,
        run.duplicates,
        run.queuedRemaining,
        run.error,
        run.received,
        newReferences,
        run.id,
      ),
      stmt(
        env.DB,
        "UPDATE sources SET lease_until=NULL,lease_token=NULL,retry_at=?,consecutive_failures=? WHERE id=? AND lease_token=?",
        run.status === "failed"
          ? retryAt(row.consecutive_failures, clock, retryAfter)
          : null,
        run.status === "failed" ? row.consecutive_failures + 1 : 0,
        sourceId,
        leaseToken,
      ),
    ]);
  }
  return run;
}
export async function scheduledIngest(
  env: Env,
  fetcher?: Fetcher,
  clock = Date.now(),
): Promise<void> {
  if (env.INGEST_ENABLED !== "true") return;
  const startedAt = new Date(clock).toISOString();
  await stmt(
    env.DB,
    "INSERT INTO radar_scheduler(id,last_started_at,last_status) VALUES (1,?,'running') ON CONFLICT(id) DO UPDATE SET last_started_at=excluded.last_started_at,last_status='running',last_error=NULL",
    startedAt,
  ).run();
  try {
    if (
      env.RADAR_RETENTION_ENABLED === "true" &&
      (await retentionDue(env.DB, clock))
    ) {
      await expireRadar(env.DB, clock);
      await stmt(
        env.DB,
        "UPDATE radar_scheduler SET last_finished_at=?,last_status='retention' WHERE id=1",
        startedAt,
      ).run();
      return;
    }
    let lastStatus = "idle",
      lastError: string | null = null;
    // Two of every three five-minute slots favor the backlog. The other slot
    // favors discovery so a large queue cannot prevent new feeds from running.
    const queueTurn = Math.floor(clock / (5 * 60000)) % 3 !== 0;
    const due = await rows<{ id: string }>(
      env.DB,
      `SELECT id FROM sources WHERE status='approved' AND json_extract(config_json,'$.metadataAllowed')=1
       AND (connector='openalex' OR json_extract(config_json,'$.country') IN ('BR','US')
         OR (json_extract(config_json,'$.synopsisAllowed')=1
           AND length(trim(json_extract(config_json,'$.synopsisRightsNote')))>=20
           AND json_extract(config_json,'$.synopsisLicenseUrl') IS NOT NULL))
       AND (retry_at IS NULL OR retry_at<=?) AND (lease_until IS NULL OR lease_until<?)
       AND (EXISTS(SELECT 1 FROM ingestion_queue WHERE source_id=sources.id)
         OR ((next_fetch_at IS NULL OR next_fetch_at<=?) AND (connector='rss'
           OR last_cycle_key IS NULL OR last_cycle_key<>CASE WHEN connector='openalex' THEN ? ELSE ? END)))
       ORDER BY CASE WHEN EXISTS(SELECT 1 FROM ingestion_queue WHERE source_id=sources.id) THEN ? ELSE ? END,
         COALESCE(last_processed_at,'') ASC,id LIMIT 1`,
      new Date(clock).toISOString(),
      new Date(clock).toISOString(),
      new Date(clock).toISOString(),
      cycleKey({ connector: "openalex" }, clock),
      cycleKey({ connector: "rss" }, clock),
      queueTurn ? 0 : 1,
      queueTurn ? 1 : 0,
    );
    for (const s of due) {
      try {
        const result = await ingestSource(env, s.id, fetcher, clock);
        lastStatus = result.status;
        lastError = result.error;
      } catch (e) {
        if (!(e instanceof ApiFault && e.status === 409))
          console.error("scheduled_ingestion_failed");
        lastStatus =
          e instanceof ApiFault && e.status === 409 ? "busy" : "failed";
        lastError =
          lastStatus === "failed" ? "scheduled_ingestion_failed" : null;
      }
    }
    if (!due.length)
      await env.DB.batch([
        stmt(env.DB, "DELETE FROM feed_snapshots WHERE expires_at<?", now()),
        stmt(
          env.DB,
          "DELETE FROM request_budgets WHERE expires_at<?",
          Math.floor(Date.now() / 1000),
        ),
      ]);
    await stmt(
      env.DB,
      "UPDATE radar_scheduler SET last_finished_at=?,last_status=?,last_error=? WHERE id=1",
      startedAt,
      lastStatus,
      lastError,
    ).run();
  } catch {
    await stmt(
      env.DB,
      "UPDATE radar_scheduler SET last_finished_at=?,last_status='failed',last_error='scheduled_ingestion_failed' WHERE id=1",
      startedAt,
    ).run();
    console.error("scheduled_ingestion_failed");
  }
}
