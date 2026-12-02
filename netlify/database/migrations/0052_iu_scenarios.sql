-- Kör en gång efter 0051. Individuell uppföljning från 2027: simulatorscenarier med egen
-- godkäntgräns, ett protokoll per scenario samt gemensamma områden till chef, nyheter och prov per år.
-- Omkörbar. Tidigare protokoll och utkast behålls oförändrade.
BEGIN;
CREATE TABLE IF NOT EXISTS iu_scenarios (
 id TEXT PRIMARY KEY,
 title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 180),
 description TEXT NOT NULL DEFAULT '',
 passing_score INTEGER NOT NULL DEFAULT 0 CHECK (passing_score BETWEEN 0 AND 100000),
 position INTEGER NOT NULL,
 created_at BIGINT NOT NULL,
 updated_at BIGINT NOT NULL,
 updated_by TEXT NOT NULL,
 deleted_at BIGINT
);
INSERT INTO iu_scenarios(id,title,passing_score,position,created_at,updated_at,updated_by) VALUES
 ('scenario-1','Scenario 1',40,1,0,0,'initial'),
 ('scenario-2','Scenario 2',40,2,0,0,'initial')
ON CONFLICT DO NOTHING;
ALTER TABLE iu_simulator_groups ADD COLUMN IF NOT EXISTS scenario_id TEXT REFERENCES iu_scenarios(id);
UPDATE iu_simulator_groups SET scenario_id='scenario-1' WHERE scenario_id IS NULL;
CREATE INDEX IF NOT EXISTS iu_simulator_groups_scenario ON iu_simulator_groups(scenario_id,position) WHERE deleted_at IS NULL;

-- Ett protokoll per scenario: kind 'scenario:<id>' bredvid tidigare 'op' och 'simulator'.
ALTER TABLE personnel_followups DROP CONSTRAINT IF EXISTS personnel_followups_kind_check;
ALTER TABLE personnel_followups ADD CONSTRAINT personnel_followups_kind_check CHECK (kind IN ('op','simulator') OR kind ~ '^scenario:[A-Za-z0-9_-]{1,80}$');
ALTER TABLE personnel_followup_drafts DROP CONSTRAINT IF EXISTS personnel_followup_drafts_kind_check;
ALTER TABLE personnel_followup_drafts ADD CONSTRAINT personnel_followup_drafts_kind_check CHECK (kind IN ('op','simulator') OR kind ~ '^scenario:[A-Za-z0-9_-]{1,80}$');
-- Gemensam del (områden till chef, nyheter och prov) som den såg ut när protokollet sparades.
ALTER TABLE personnel_followups ADD COLUMN IF NOT EXISTS annual_snapshot JSONB;

CREATE TABLE IF NOT EXISTS personnel_annual_reviews (
 personnel_id TEXT NOT NULL REFERENCES personnel(id) ON DELETE CASCADE,
 year TEXT NOT NULL CHECK (year ~ '^[0-9]{4}$'),
 data JSONB NOT NULL DEFAULT '{}'::jsonb,
 revision INTEGER NOT NULL DEFAULT 0,
 updated_at BIGINT NOT NULL,
 updated_by TEXT NOT NULL,
 PRIMARY KEY (personnel_id,year)
);

-- Områden till chef bedöms gemensamt för alla scenarier.
INSERT INTO iu_operational_categories(id,title,position,updated_at,updated_by) VALUES('op-category-chef','Områden till chef',2,0,'initial') ON CONFLICT DO NOTHING;
COMMIT;
