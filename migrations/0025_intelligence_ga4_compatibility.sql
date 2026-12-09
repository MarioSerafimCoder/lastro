CREATE TABLE intelligence_ga4_compatibility (
  query_id TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  compatible INTEGER NOT NULL CHECK(compatible IN (0,1)),
  checked_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY(query_id,request_hash)
);
CREATE INDEX intelligence_ga4_compatibility_expiry ON intelligence_ga4_compatibility(expires_at);
