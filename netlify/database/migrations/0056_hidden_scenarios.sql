-- Kör efter 0055. Scenarier kan döljas under Bedömningsunderlag › Simulator IU, så att de inte
-- visas i listan när man gör en bedömning. Omkörbar.
BEGIN;
ALTER TABLE hidden_moments DROP CONSTRAINT IF EXISTS hidden_moments_area_check;
ALTER TABLE hidden_moments ADD CONSTRAINT hidden_moments_area_check CHECK(area IN ('student','iu-op','iu-simulator','iu-scenario','kp','exam'));
INSERT INTO tc_schema_versions(id,applied_at) VALUES('0056_hidden_scenarios',(extract(epoch FROM now())*1000)::bigint) ON CONFLICT (id) DO NOTHING;
COMMIT;
