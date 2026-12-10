WITH feeds(id,name,url,country,authority,license,policy) AS (
  VALUES
    ('8e30b6ee-ac72-4b28-9322-451c637fbf90','Global Voices — Ativismo digital',
      'https://globalvoices.org/-/topics/digital-activism/feed/','NL',80,
      'https://creativecommons.org/licenses/by/3.0/','https://globalvoices.org/about/global-voices-attribution-policy/'),
    ('88e87776-2039-4cf3-bf58-95144a052a12','Media@LSE — Cultura e tecnologia',
      'https://blogs.lse.ac.uk/medialse/feed/','GB',85,
      'https://creativecommons.org/licenses/by/4.0/','https://blogs.lse.ac.uk/republishing-policy/')
)
INSERT INTO sources(id,name,connector,url,status,config_json,created_at)
SELECT id,name,'rss',url,'pending',json_object(
  'name',name,'connector','rss','url',url,'country',country,'authority',authority,
  'topics',json_array('artificial intelligence','digital rights','digital activism','internet governance','copyright','media','digital culture','journalism','accessibility','technology'),
  'autoTopics',json_array('artificial intelligence','digital rights','copyright','digital culture','accessibility'),
  'languages',json_array('en'),'maxAgeDays',30,'intervalMinutes',1440,
  'metadataAllowed',json('true'),'summaryAllowed',json('false'),'synopsisAllowed',json('true'),
  'synopsisLicenseUrl',license,
  'synopsisRightsNote','Texto próprio com licença CC BY. Excluir material de terceiros e exceções, atribuir autor e fonte, sinalizar adaptações. Consultar ' || policy,
  'rightsNote','Captura apenas de trechos textuais próprios autorizados, com atribuição. Consultar ' || policy,
  'imageAllowed',json('false'),'autoApprove',json('true'),'radarCategory','creative_technology'
),strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM feeds WHERE true ON CONFLICT DO NOTHING;

INSERT INTO source_decisions(id,source_id,status,reason,created_at)
SELECT CASE s.id WHEN '8e30b6ee-ac72-4b28-9322-451c637fbf90' THEN '2a07bddc-6fda-44b0-a5d9-bff67aa8adec'
  ELSE 'fcb63324-9ef8-4802-8aff-88fd582727b2' END,
  s.id,'pending','RSS oficial e política de reutilização textual verificados. Aguardando aprovação de coleta.',
  strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM sources s WHERE s.status='pending'
  AND s.id IN ('8e30b6ee-ac72-4b28-9322-451c637fbf90','88e87776-2039-4cf3-bf58-95144a052a12')
ON CONFLICT(id) DO NOTHING;
