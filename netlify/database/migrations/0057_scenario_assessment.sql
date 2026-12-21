-- Kör efter 0056. Varje scenario bedöms antingen med poäng per delmoment ('score') eller
-- med en samlad bedömning per moment, Utan anmärkning, Anmärkning finns eller
-- Komplettering krävs, med delmomenten som checklista ('level'). Omkörbar.
BEGIN;
ALTER TABLE iu_scenarios ADD COLUMN IF NOT EXISTS assessment TEXT NOT NULL DEFAULT 'score';
ALTER TABLE iu_scenarios DROP CONSTRAINT IF EXISTS iu_scenarios_assessment_check;
ALTER TABLE iu_scenarios ADD CONSTRAINT iu_scenarios_assessment_check CHECK (assessment IN ('score','level'));
INSERT INTO tc_schema_versions(id,applied_at) VALUES('0057_scenario_assessment',(extract(epoch FROM now())*1000)::bigint) ON CONFLICT (id) DO NOTHING;
COMMIT;
