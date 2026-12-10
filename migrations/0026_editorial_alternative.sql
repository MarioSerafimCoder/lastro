ALTER TABLE editorial_autopilot_runs ADD COLUMN alternative_requested INTEGER NOT NULL DEFAULT 0 CHECK(alternative_requested IN (0,1));

CREATE TABLE editorial_autopilot_rejections (
  run_id TEXT PRIMARY KEY REFERENCES editorial_autopilot_runs(id) ON DELETE CASCADE,
  rejected_at INTEGER NOT NULL,
  reason TEXT NOT NULL,
  diagnostics TEXT NOT NULL CHECK(json_valid(diagnostics)),
  brief_id TEXT,
  theme TEXT,
  sources_json TEXT,
  draft_json TEXT,
  audit_json TEXT NOT NULL CHECK(json_valid(audit_json))
);
