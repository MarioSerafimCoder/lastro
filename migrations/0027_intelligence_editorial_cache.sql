CREATE INDEX intelligence_studio_cache_recent
  ON analytics_cache(fetched_at DESC, id)
  WHERE id GLOB 'intel:v1:studio:studio_context:*' AND error IS NULL;
