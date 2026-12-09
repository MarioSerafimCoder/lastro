CREATE TABLE intelligence_jobs (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, query_id TEXT NOT NULL, filter_hash TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
  state TEXT NOT NULL CHECK(state IN ('pending','running','done','blocked','failed')),
  next_at INTEGER NOT NULL, lease_until INTEGER NOT NULL DEFAULT 0, lease_token TEXT,
  attempts INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL,
  UNIQUE(source,query_id,filter_hash)
);
CREATE INDEX intelligence_jobs_due ON intelligence_jobs(state,next_at,lease_until);
CREATE TABLE intelligence_budget (
  resource TEXT NOT NULL, window_start TEXT NOT NULL,
  reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved>=0), ceiling INTEGER NOT NULL,
  verified_until INTEGER NOT NULL, blocked INTEGER NOT NULL DEFAULT 1 CHECK(blocked IN (0,1)),
  PRIMARY KEY(resource,window_start)
);
CREATE TABLE intelligence_pages (
  id TEXT PRIMARY KEY, page_key TEXT NOT NULL UNIQUE, content_id TEXT NOT NULL, scope TEXT NOT NULL,
  locale TEXT NOT NULL, status TEXT NOT NULL, source_revision TEXT NOT NULL,
  metadata_json TEXT NOT NULL CHECK(json_valid(metadata_json)), synced_at INTEGER NOT NULL
);
CREATE INDEX intelligence_pages_scope ON intelligence_pages(scope,status,id);
CREATE TABLE intelligence_classifications (
  page_id TEXT NOT NULL, revision INTEGER NOT NULL,
  cluster TEXT CHECK(cluster IN ('C1','C2','C3','C4') OR cluster IS NULL), topic_id TEXT,
  method TEXT NOT NULL, origin_version TEXT NOT NULL, reason TEXT NOT NULL,
  evidence_json TEXT NOT NULL CHECK(json_valid(evidence_json)), updated_at INTEGER NOT NULL,
  PRIMARY KEY(page_id,revision)
);
CREATE TABLE intelligence_insight_decisions (
  insight_id TEXT NOT NULL, revision INTEGER NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('accepted','dismissed')), reason TEXT NOT NULL,
  decided_at INTEGER NOT NULL, PRIMARY KEY(insight_id,revision)
);
