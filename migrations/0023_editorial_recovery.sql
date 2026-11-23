ALTER TABLE editorial_autopilot_runs ADD COLUMN category TEXT;
ALTER TABLE editorial_autopilot_runs ADD COLUMN draft_original TEXT;
ALTER TABLE editorial_autopilot_runs ADD COLUMN draft_json TEXT;
ALTER TABLE editorial_autopilot_runs ADD COLUMN content_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE editorial_autopilot_runs ADD COLUMN completion_started INTEGER;
ALTER TABLE editorial_autopilot_runs ADD COLUMN verification_started INTEGER;
ALTER TABLE editorial_autopilot_runs ADD COLUMN verification_json TEXT;
ALTER TABLE editorial_autopilot_runs ADD COLUMN diagnostics TEXT;
ALTER TABLE editorial_autopilot_runs ADD COLUMN recovery_requested_at INTEGER;
ALTER TABLE editorial_autopilot_runs ADD COLUMN delivery_started INTEGER;

CREATE TABLE editorial_autopilot_recoveries (
  run_id TEXT PRIMARY KEY REFERENCES editorial_autopilot_runs(id) ON DELETE CASCADE,
  requested_at INTEGER NOT NULL,
  previous_status TEXT NOT NULL,
  previous_reason TEXT NOT NULL,
  previous_attempts INTEGER NOT NULL,
  previous_updated_at INTEGER NOT NULL,
  previous_model TEXT,
  previous_theme TEXT,
  previous_relevance TEXT,
  previous_sources TEXT,
  previous_characters INTEGER,
  previous_generation_usage TEXT,
  previous_completion_usage TEXT,
  previous_verification_usage TEXT,
  previous_verification_findings TEXT,
  previous_budget_day TEXT,
  previous_reserved_neurons INTEGER,
  previous_settlement_neurons INTEGER
);
